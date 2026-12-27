import { describe, expect, test } from 'bun:test'

import { buildAdRelatedLinks } from '#/lib/ad-related'
import type { AdSpec, Category } from '#/lib/domain'

function makePath(ids: readonly number[]): Category[] {
  return ids.map((id, index) => ({
    id,
    parentId: index === 0 ? null : (ids[index - 1] ?? null),
    title: `Category ${id}`,
    rank: 0,
    level: index + 1,
    hasChildren: index < ids.length - 1,
  }))
}

function specs(entries: ReadonlyArray<readonly [string, string]>): AdSpec[] {
  return entries.map(([label, value], index) => ({ propertyId: index + 1, label, value }))
}

describe('buildAdRelatedLinks', () => {
  test('links curated category hub, brand hub, matching guide and guide index', () => {
    const links = buildAdRelatedLinks(
      'mk',
      {
        categoryId: 24,
        categoryName: 'Автомобили',
        categoryText: 'Моторни возила › Автомобили',
        specs: specs([
          ['Марка', 'BMW'],
          ['Модел', '118'],
        ]),
      },
      makePath([1, 24]),
    )
    expect(links.map((link) => link.kind)).toEqual(['category', 'brand', 'guide', 'guides'])
    expect(links[0]).toMatchObject({
      href: '/mk/c/vozila',
      label: 'Моторни возила',
      categoryId: 1,
    })
    expect(links[1]).toMatchObject({ href: '/mk/b/bmw', label: 'BMW', brandName: 'BMW' })
    expect(links[2]).toMatchObject({
      href: '/mk/prices/bmw-118',
      label: 'Цени за BMW 118 по години',
    })
    expect(links[3]).toMatchObject({
      href: '/mk/prices',
      label: 'Цени за автомобили по модел и години',
    })
  })

  test('falls back to a category search without a curated hub and localizes in English', () => {
    const links = buildAdRelatedLinks('en', {
      categoryId: 24,
      categoryName: 'Cars',
      categoryText: 'Vehicles › Cars',
      specs: specs([
        ['Brand', 'Toyota'],
        ['Model', 'Corolla'],
      ]),
    })
    expect(links[0]).toMatchObject({
      href: '/en/browse/avtomobili',
      label: 'Cars',
    })
    expect(links[1]).toMatchObject({
      href: '/en/b/toyota',
      label: 'Toyota',
      brandName: 'Toyota',
    })
    expect(links[2]).toMatchObject({
      href: '/en/prices/toyota-corolla',
      label: 'Toyota Corolla prices by year',
    })
    expect(links[3]?.href).toBe('/en/prices')
  })

  test('never infers identity from the title or placeholder specs', () => {
    const links = buildAdRelatedLinks(
      'en',
      {
        categoryId: 24,
        categoryName: 'Cars',
        categoryText: 'Vehicles › Cars',
        specs: [
          { propertyId: 31, label: 'Brand', value: 'Other' },
          { propertyId: 32, label: 'Model', value: 'Unknown' },
        ],
      },
      makePath([1, 24]),
    )
    expect(links.some((link) => link.kind === 'brand')).toBe(false)
    expect(links.some((link) => link.kind === 'guide')).toBe(false)
    expect(links.map((link) => link.kind)).toEqual(['category', 'guides'])
  })

  test('disambiguates multi-category brand hubs using the category context', () => {
    const phones = buildAdRelatedLinks(
      'en',
      {
        categoryId: 559,
        categoryName: 'Mobile phones',
        categoryText: 'Phones › Mobile phones',
        specs: specs([['Brand', 'Samsung']]),
      },
      makePath([558, 559]),
    )
    expect(phones.find((link) => link.kind === 'brand')?.href).toBe('/en/b/samsung-phones')
    expect(phones.find((link) => link.kind === 'category')).toMatchObject({
      href: '/en/c/telefoni',
      label: 'Phones',
    })
    expect(phones.some((link) => link.kind === 'guides')).toBe(false)

    const tablets = buildAdRelatedLinks(
      'en',
      {
        categoryId: 583,
        categoryName: 'Tablets',
        categoryText: 'Computers › Tablets',
        specs: specs([['Brand', 'Samsung']]),
      },
      makePath([580, 583]),
    )
    expect(tablets.find((link) => link.kind === 'brand')?.href).toBe('/en/b/samsung-tablets')
    expect(tablets.find((link) => link.kind === 'category')).toMatchObject({
      href: '/en/c/kompjuteri',
      label: 'Computers',
    })
  })

  test('uses verified model aliases and ignores a guide when the model does not match', () => {
    const matched = buildAdRelatedLinks(
      'en',
      {
        categoryId: 24,
        categoryName: 'Cars',
        categoryText: 'Vehicles › Cars',
        specs: specs([
          ['Make', 'VW Volkswagen'],
          ['Model', 'Golf 7'],
        ]),
      },
      makePath([1, 24]),
    )
    expect(matched.find((link) => link.kind === 'guide')?.href).toBe('/en/prices/vw-golf')

    const unmatched = buildAdRelatedLinks(
      'en',
      {
        categoryId: 24,
        categoryName: 'Cars',
        categoryText: 'Vehicles › Cars',
        specs: specs([
          ['Make', 'BMW'],
          ['Model', '320'],
        ]),
      },
      makePath([1, 24]),
    )
    expect(unmatched.find((link) => link.kind === 'brand')?.href).toBe('/en/b/bmw')
    expect(unmatched.some((link) => link.kind === 'guide')).toBe(false)
    expect(unmatched.find((link) => link.kind === 'guides')?.href).toBe('/en/prices')
  })
})
