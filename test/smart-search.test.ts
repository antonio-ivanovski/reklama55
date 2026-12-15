import { describe, expect, test } from 'bun:test'

import type { Taxonomy } from '#/lib/domain'
import type { SearchUrlState } from '#/lib/search-params'
import {
  applySmartQuery,
  cleanSearchState,
  parseSmartQuery,
  transliterateToLatin,
} from '#/lib/smart-search'

const taxonomy: Taxonomy = {
  categories: [],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 270, parentId: 1, name: 'Аеродром', latitude: null, longitude: null, hasChildren: false },
    { id: 267, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
    { id: 285, parentId: null, name: 'Битола', latitude: null, longitude: null, hasChildren: true },
    { id: 8, parentId: null, name: 'Охрид', latitude: null, longitude: null, hasChildren: true },
  ],
}

describe('smart search parser', () => {
  test('parses price, brand and keeps product keywords (MK)', () => {
    expect(parseSmartQuery('bmw pod 10000 evra avtomatik', taxonomy)).toEqual({
      q: 'bmw avtomatik',
      categoryId: null,
      cityId: null,
      priceFrom: null,
      priceTo: 10000,
    })
  })

  test('parses car alias, price and English phrasing', () => {
    expect(parseSmartQuery('cars under €10,000 automatic', taxonomy)).toEqual({
      q: 'automatic',
      categoryId: 24,
      cityId: null,
      priceFrom: null,
      priceTo: 10000,
    })
  })

  test('parses category, city and rent keyword', () => {
    expect(parseSmartQuery('stan pod kirija vo aerodrom', taxonomy)).toEqual({
      q: 'kirija',
      categoryId: 157,
      cityId: 270,
      priceFrom: null,
      priceTo: null,
    })
  })

  test('prefers the deepest matching city', () => {
    const parsed = parseSmartQuery('apartman vo skopje aerodrom', taxonomy)
    expect(parsed.categoryId).toBe(157)
    expect(parsed.cityId).toBe(270)
    expect(parsed.q).toBe('')
  })

  test('does not treat years as a price bound', () => {
    expect(parseSmartQuery('audi a4 od 2015 do 2020', taxonomy)).toEqual({
      q: 'audi a4 2015 2020',
      categoryId: null,
      cityId: null,
      priceFrom: null,
      priceTo: null,
    })
  })

  test('parses price ranges and converts MKD to EUR', () => {
    expect(parseSmartQuery('bmw 5000 do 8000 evra', taxonomy).priceFrom).toBe(5000)
    expect(parseSmartQuery('bmw 5000 do 8000 evra', taxonomy).priceTo).toBe(8000)
    expect(parseSmartQuery('laptop do 30000 denari', taxonomy)).toMatchObject({
      q: '',
      categoryId: 580,
      priceTo: 488,
    })
    expect(parseSmartQuery('iphone od 300 do 500 evra', taxonomy)).toMatchObject({
      q: 'iphone',
      priceFrom: 300,
      priceTo: 500,
    })
  })

  test('leaves unrelated numbers alone', () => {
    expect(parseSmartQuery('samsung 55 inca', taxonomy)).toEqual({
      q: 'samsung 55 inca',
      categoryId: null,
      cityId: null,
      priceFrom: null,
      priceTo: null,
    })
  })

  test('explicit structured criteria win over parsed ones', () => {
    const input: SearchUrlState = { q: 'kola do 5000 evra', city: 1, sort: 'price_asc' }
    const merged = applySmartQuery(input, taxonomy)
    expect(merged).toEqual({
      cat: 24,
      city: 1,
      priceTo: 5000,
      sort: 'price_asc',
    })
    const explicitInput: SearchUrlState = { q: 'kola do 5000 evra', cat: 1, priceTo: 9000 }
    const explicit = applySmartQuery(explicitInput, taxonomy)
    expect(explicit.cat).toBe(1)
    expect(explicit.priceTo).toBe(9000)
    expect(cleanSearchState(explicit)).toEqual({ cat: 1, priceTo: 9000 })
  })

  test('transliterates Macedonian Cyrillic', () => {
    expect(transliterateToLatin('Скопје')).toBe('skopje')
    expect(transliterateToLatin('Ѓорче Петров')).toBe('gjorche petrov')
  })
})
