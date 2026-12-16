import { describe, expect, test } from 'bun:test'

import {
  resolveCategory as sharedCategory,
  resolveCity as sharedCity,
} from '#/features/agent/tools/shared'
import {
  DEFAULT_TAXONOMY_CANDIDATE_LIMIT,
  MAX_TAXONOMY_CANDIDATE_LIMIT,
  findCategoryCandidates,
  findCityCandidates,
  resolveCategory,
  resolveCategoryResult,
  resolveCity,
  resolveCityResult,
} from '#/lib/agent/taxonomy'
import type { Category, City, Taxonomy } from '#/lib/domain'

function cat(id: number, parentId: number | null, title: string, level = 1): Category {
  return { id, parentId, title, rank: id, level, hasChildren: false }
}
function city(id: number, parentId: number | null, name: string): City {
  return { id, parentId, name, latitude: null, longitude: null, hasChildren: false }
}

const taxonomy: Taxonomy = {
  categories: [
    cat(1, null, 'Моторни возила'),
    cat(24, 1, 'Автомобили', 2),
    cat(157, null, 'Недвижности'),
    cat(159, 157, 'Станови', 2),
    cat(558, null, 'Мобилни телефони'),
    cat(559, 558, 'Мобилни телефони', 2),
  ],
  cities: [
    city(1, null, 'Скопје'),
    city(4, null, 'Тетово'),
    city(3, null, 'Охрид'),
    city(300, 3, 'Охрид'),
    city(267, 1, 'Центар'),
    city(400, 1, 'Центар'),
  ],
}
const duplicateRoots: Taxonomy = {
  categories: [],
  cities: [city(10, null, 'Дебар'), city(11, null, 'Дебар'), city(12, 10, 'Дебар')],
}
const invalidIds: Array<string | number> = [
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  '',
  '0',
  '1.5',
  '01',
  '999999',
  'Atlantis',
]

describe('category resolution', () => {
  test('resolves ids, slugs, bilingual/transliterated names and aliases', () => {
    expect(resolveCategory(24, taxonomy)?.id).toBe(24)
    expect(resolveCategory(' 24 ', taxonomy)?.id).toBe(24)
    for (const input of ['vozila', 'Vehicles', 'Моторни возила', 'Motorni vozila']) {
      expect(resolveCategory(input, taxonomy)?.id).toBe(1)
    }
    expect(resolveCategoryResult('vozila', taxonomy)).toMatchObject({
      status: 'resolved',
      match: 'slug',
    })
    expect(resolveCategory('Avtomobili', taxonomy)?.id).toBe(24)
    expect(resolveCategoryResult('cars', taxonomy)).toMatchObject({
      status: 'resolved',
      match: 'alias',
    })
    expect(resolveCategory('Мобилни телефони', taxonomy)).toBeNull()
  })

  test('reports duplicate-title ambiguity and rejects invalid ids', () => {
    const ambiguity = resolveCategoryResult('Mobilni telefoni', taxonomy)
    expect(
      ambiguity.status === 'ambiguous' ? ambiguity.candidates.map((item) => item.id) : [],
    ).toEqual([558, 559])
    for (const input of invalidIds) {
      expect(resolveCategory(input, taxonomy)).toBeNull()
      expect(resolveCategoryResult(input, taxonomy)).toEqual({ status: 'not_found' })
    }
  })
})

describe('city resolution', () => {
  test('resolves bilingual names, prefers roots, and reports ambiguity', () => {
    expect(resolveCity('Скопје', taxonomy)?.id).toBe(1)
    expect(resolveCity('Skopje', taxonomy)?.id).toBe(1)
    expect(resolveCity('Tetovo', taxonomy)?.id).toBe(4)
    expect(resolveCity(267, taxonomy)?.id).toBe(267)
    expect(resolveCity('Ohrid', taxonomy)?.id).toBe(3)
    expect(resolveCity(300, taxonomy)?.id).toBe(300)
    const debar = resolveCityResult('Debar', duplicateRoots)
    expect(debar.status === 'ambiguous' ? debar.candidates.map((item) => item.id) : []).toEqual([
      10, 11,
    ])
    const centar = resolveCityResult('Centar', taxonomy)
    expect(centar.status === 'ambiguous' ? centar.candidates.map((item) => item.id) : []).toEqual([
      267, 400,
    ])
    for (const input of invalidIds) {
      expect(resolveCity(input, taxonomy)).toBeNull()
      expect(resolveCityResult(input, taxonomy)).toEqual({ status: 'not_found' })
    }
  })
})

describe('discovery candidates and wrappers', () => {
  test('ranks candidates, keeps fuzzy suggestions non-resolving and bounds limits', () => {
    expect(findCategoryCandidates('Avtomobili', taxonomy)[0]).toMatchObject({
      value: { id: 24 },
      match: 'exact',
    })
    expect(findCategoryCandidates('car', taxonomy).some((item) => item.value.id === 24)).toBe(true)
    expect(findCategoryCandidates('Avto', taxonomy)[0]?.value.id).toBe(24)
    expect(resolveCategoryResult('Avto', taxonomy)).toEqual({ status: 'not_found' })
    expect(findCategoryCandidates('Мобилни телефони', taxonomy).slice(0, 2)).toMatchObject([
      { value: { id: 558 } },
      { value: { id: 559 } },
    ])
    expect(findCategoryCandidates(24, taxonomy)).toMatchObject([{ value: { id: 24 } }])
    expect(findCategoryCandidates('a', taxonomy, { limit: 0 })).toEqual([])
    expect(findCategoryCandidates('a', taxonomy, { limit: 100 }).length).toBeLessThanOrEqual(
      MAX_TAXONOMY_CANDIDATE_LIMIT,
    )
    expect(findCategoryCandidates('a', taxonomy, { limit: Number.NaN }).length).toBeLessThanOrEqual(
      DEFAULT_TAXONOMY_CANDIDATE_LIMIT,
    )
  })

  test('ranks and dedupes city candidates, and delegates shared wrappers', () => {
    expect(findCityCandidates('skop', taxonomy)[0]?.value.id).toBe(1)
    expect(findCityCandidates('Ohrid', taxonomy).map((item) => item.value.id)).toEqual([3])
    expect(findCityCandidates('Центар', taxonomy).map((item) => item.value.id)).toEqual([267, 400])
    expect(findCityCandidates('Дебар', duplicateRoots).map((item) => item.value.id)).toEqual([
      10, 11,
    ])
    expect(findCityCandidates('a', taxonomy, { limit: 1 })).toHaveLength(1)
    expect(sharedCategory('cars', taxonomy)?.id).toBe(24)
    expect(sharedCategory('Мобилни телефони', taxonomy)).toBeNull()
    expect(sharedCity('Skopje', taxonomy)?.id).toBe(1)
    expect(sharedCity('Ohrid', taxonomy)?.id).toBe(3)
  })
})
