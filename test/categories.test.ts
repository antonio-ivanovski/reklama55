import { describe, expect, test } from 'bun:test'

import {
  buildCategoryIndex,
  categoryBreadcrumb,
  categoryChildren,
  searchCategoryIndex,
  topLevelCategories,
} from '#/lib/categories'
import type { Category, Taxonomy } from '#/lib/domain'
import {
  resolveCategoryIdFromBreadcrumb,
  resolveCategoryPathFromBreadcrumb,
} from '#/server/services/taxonomy.server'

function category(
  id: number,
  parentId: number | null,
  title: string,
  rank: number,
  level: number,
  hasChildren = false,
): Category {
  return { id, parentId, title, rank, level, hasChildren }
}

const categories: Category[] = [
  category(9001, null, 'Возила', 2, 1, true),
  category(9002, null, 'Недвижности', 1, 1, false),
  category(9010, 9001, 'Автомобили', 2, 2, true),
  category(9011, 9001, 'Мотоцикли', 1, 2),
  category(9012, 9010, 'Електрични автомобили', 1, 3),
  category(9013, 9010, 'Гуми', 2, 4),
]

const taxonomy: Taxonomy = { categories, cities: [] }

describe('category hierarchy helpers', () => {
  test('builds breadcrumb paths and looks up children', () => {
    expect(categoryBreadcrumb(categories, 9012).map((entry) => entry.id)).toEqual([
      9001, 9010, 9012,
    ])
    expect(categoryBreadcrumb(categories, 9001).map((entry) => entry.id)).toEqual([9001])
    expect(categoryBreadcrumb(categories, null)).toEqual([])
    expect(categoryBreadcrumb(categories, 999999)).toEqual([])

    expect(categoryChildren(categories, 9001).map((entry) => entry.id)).toEqual([9011, 9010])
    expect(categoryChildren(categories, 9012)).toEqual([])
    expect(topLevelCategories(taxonomy).map((entry) => entry.id)).toEqual([9002, 9001])
  })

  test('resolves category breadcrumb text to an ordered taxonomy path', () => {
    const path = resolveCategoryPathFromBreadcrumb(
      categories,
      'Возила / Автомобили / Електрични автомобили',
    )
    expect(path.map((entry) => entry.id)).toEqual([9001, 9010, 9012])
    expect(
      resolveCategoryPathFromBreadcrumb(categories, 'Возила / Непостоечка').map(
        (entry) => entry.id,
      ),
    ).toEqual([9001])
    expect(resolveCategoryPathFromBreadcrumb(categories, null)).toEqual([])
    expect(resolveCategoryIdFromBreadcrumb(categories, 'Возила / Автомобили')).toBe(9010)
  })

  test('category index finds children and matches Latin transliteration', () => {
    const index = buildCategoryIndex(categories, 'mk')
    const child = index.find((entry) => entry.id === 9012)
    expect(child?.path).toBe('Возила › Автомобили › Електрични автомобили')
    expect(child?.level).toBe(3)

    const byTransliteration = searchCategoryIndex(index, 'elektrichni')
    expect(byTransliteration.length).toBeGreaterThan(0)
    expect(byTransliteration[0]?.id).toBe(9012)

    const byParent = searchCategoryIndex(index, 'avtomobili')
    expect(byParent[0]?.id).toBe(9010)
    expect(byParent.some((entry) => entry.id === 9012)).toBe(true)
  })

  test('category index matches English terms in the Macedonian locale', () => {
    const index = buildCategoryIndex(categories, 'mk')
    expect(searchCategoryIndex(index, 'cars')[0]?.id).toBe(9010)
    expect(searchCategoryIndex(index, 'tyres').some((entry) => entry.id === 9013)).toBe(true)
    expect(searchCategoryIndex(index, 'tires').some((entry) => entry.id === 9013)).toBe(true)
  })
})
