import { describe, expect, test } from 'bun:test'

import type { Category, Taxonomy } from '#/lib/domain'
import { getSearchSuggestions, type SearchSuggestion } from '#/lib/search-suggestions'

const categories: Category[] = [
  { id: 0, parentId: null, title: 'Сите категории', rank: 0, level: 0, hasChildren: true },
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChildren: true },
  { id: 159, parentId: 157, title: 'Станови', rank: 1, level: 2, hasChildren: false },
  { id: 558, parentId: null, title: 'Мобилни телефони', rank: 3, level: 1, hasChildren: true },
  { id: 559, parentId: 558, title: 'Мобилни телефони', rank: 1, level: 2, hasChildren: false },
]

const taxonomy: Taxonomy = {
  categories,
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 2, parentId: null, name: 'Битола', latitude: null, longitude: null, hasChildren: false },
    { id: 100, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
    { id: 101, parentId: 1, name: 'Карпош', latitude: null, longitude: null, hasChildren: false },
  ],
}

function suggestionKey(suggestion: SearchSuggestion): string {
  if (suggestion.type === 'category') return `category-${suggestion.id}`
  if (suggestion.type === 'brand') return `brand-${suggestion.slug}`
  return `city-${suggestion.id}`
}

describe('getSearchSuggestions', () => {
  test('returns no suggestions for empty or whitespace queries', () => {
    expect(getSearchSuggestions('', taxonomy, 'mk')).toEqual([])
    expect(getSearchSuggestions('   ', taxonomy, 'mk')).toEqual([])
  })

  test('suggests curated brands with their category filter state', () => {
    const results = getSearchSuggestions('bmw', taxonomy, 'mk')
    const brand = results.find(
      (suggestion) => suggestion.type === 'brand' && suggestion.slug === 'bmw',
    )
    expect(brand).toMatchObject({
      type: 'brand',
      slug: 'bmw',
      name: 'BMW',
      brandLabel: 'BMW',
      categoryId: 24,
      search: { cat: 24, f31: '84' },
    })
  })

  test('matches brand aliases and product lines', () => {
    const iphone = getSearchSuggestions('iphone', taxonomy, 'en').find(
      (suggestion) => suggestion.type === 'brand' && suggestion.slug === 'apple-iphone',
    )
    expect(iphone).toMatchObject({
      type: 'brand',
      name: 'Apple iPhone',
      brandLabel: 'Apple ( iPhone)',
      search: { cat: 559, f39: '1817' },
    })

    const macbook = getSearchSuggestions('macbook', taxonomy, 'en').find(
      (suggestion) => suggestion.type === 'brand' && suggestion.slug === 'apple-macbook',
    )
    expect(macbook?.search).toEqual({ cat: 582, f172: '3079' })
  })

  test('matches categories via transliteration and excludes the root id 0', () => {
    for (const query of ['avtomobili', 'avto']) {
      const results = getSearchSuggestions(query, taxonomy, 'mk')
      const category = results.find(
        (suggestion) => suggestion.type === 'category' && suggestion.id === 24,
      )
      expect(category).toMatchObject({
        type: 'category',
        id: 24,
        label: 'Автомобили',
        search: { cat: 24 },
      })
      if (category?.type === 'category') {
        expect(category.icon).toBe('car')
        expect(category.tone).toBe('lilac')
        expect(category.path).toContain('Автомобили')
      }
    }

    const broad = getSearchSuggestions('a', taxonomy, 'mk')
    expect(broad.some((suggestion) => suggestion.type === 'category' && suggestion.id === 0)).toBe(
      false,
    )
  })

  test('uses English labels for curated categories in the English locale', () => {
    const results = getSearchSuggestions('vehicles', taxonomy, 'en')
    const category = results.find(
      (suggestion) => suggestion.type === 'category' && suggestion.id === 1,
    )
    expect(category).toMatchObject({ type: 'category', id: 1, label: 'Vehicles' })

    const cars = getSearchSuggestions('cars', taxonomy, 'en')
    expect(cars.some((suggestion) => suggestion.type === 'category' && suggestion.id === 24)).toBe(
      true,
    )
  })

  test('matches cities by transliterated and Cyrillic names, preferring roots', () => {
    const skopje = getSearchSuggestions('skopje', taxonomy, 'mk')
    expect(skopje[0]).toMatchObject({
      type: 'city',
      id: 1,
      name: 'Скопје',
      search: { city: 1 },
    })
    const cyrillic = getSearchSuggestions('Скопје', taxonomy, 'mk')
    expect(cyrillic.some((suggestion) => suggestion.type === 'city' && suggestion.id === 1)).toBe(
      true,
    )

    const bitola = getSearchSuggestions('bitola', taxonomy, 'en')
    expect(bitola.find((suggestion) => suggestion.type === 'city' && suggestion.id === 2)).toEqual({
      type: 'city',
      id: 2,
      name: 'Битола',
      search: { city: 2 },
    })
  })

  test('caps total suggestions, respects limit, and never duplicates entries', () => {
    const results = getSearchSuggestions('a', taxonomy, 'mk')
    expect(results.length).toBeLessThanOrEqual(9)
    const keys = results.map(suggestionKey)
    expect(new Set(keys).size).toBe(keys.length)

    const limited = getSearchSuggestions('a', taxonomy, 'mk', { limit: 3 })
    expect(limited.length).toBeLessThanOrEqual(3)

    const samsung = getSearchSuggestions('samsung', taxonomy, 'en')
    const brands = samsung.filter((suggestion) => suggestion.type === 'brand')
    expect(brands.length).toBeGreaterThan(0)
    expect(brands.length).toBeLessThanOrEqual(3)
  })

  test('returns nothing for punctuation-only queries that fold to empty', () => {
    expect(getSearchSuggestions("'", taxonomy, 'mk')).toEqual([])
    expect(getSearchSuggestions('’', taxonomy, 'en')).toEqual([])
    expect(getSearchSuggestions('`', taxonomy, 'mk')).toEqual([])
  })

  test('prefers categories, then brands, then cities', () => {
    const results = getSearchSuggestions('bmw', taxonomy, 'mk')
    const typeOrder = results.map((suggestion) => suggestion.type)
    const filtered = typeOrder.filter((type, index) => index === 0 || type !== typeOrder[index - 1])
    expect(filtered).toEqual(
      [...filtered].toSorted((a, b) => {
        const rank = { category: 0, brand: 1, city: 2 } as const
        return rank[a] - rank[b]
      }),
    )
  })
})
