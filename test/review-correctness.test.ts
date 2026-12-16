import { describe, expect, test } from 'bun:test'

import type { Category } from '#/lib/domain'
import { decodeEntities, stripHtml, toPlainLine } from '#/lib/text'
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
  category(1, null, 'Моторни возила', 1, 1, true),
  category(24, 1, 'Автомобили', 1, 2, true),
  category(240, 24, 'Патнички автомобили', 1, 3),
  category(241, 1, 'Мотоцикли', 2, 2),
  category(157, null, 'Недвижности', 2, 1, true),
  category(159, 157, 'Станови', 1, 2),
  category(158, 157, 'Куќи / Вили', 2, 2, true),
  category(500, 158, 'Викендици', 1, 3),
]

describe('decodeEntities', () => {
  test('leaves out-of-range numeric entities unchanged', () => {
    expect(decodeEntities('a &#99999999; b')).toBe('a &#99999999; b')
    expect(decodeEntities('&#x110000;')).toBe('&#x110000;')
    expect(decodeEntities('&#xFFFFFFFF;')).toBe('&#xFFFFFFFF;')
    expect(decodeEntities('&#999999999999999999999999999;')).toBe('&#999999999999999999999999999;')
    expect(() => stripHtml('<b>&#99999999;</b>')).not.toThrow()
    expect(toPlainLine('<b>&#99999999;</b>')).toBe('&#99999999;')
  })

  test('leaves surrogate and null code points unchanged', () => {
    expect(decodeEntities('&#0;')).toBe('&#0;')
    expect(decodeEntities('&#55296;')).toBe('&#55296;')
    expect(decodeEntities('&#57343;')).toBe('&#57343;')
    expect(decodeEntities('&#xD800;')).toBe('&#xD800;')
    expect(decodeEntities('&#xDFFF;')).toBe('&#xDFFF;')
  })

  test('decodes valid named and numeric entities', () => {
    expect(decodeEntities('&amp; &lt; &quot; &apos; &nbsp;')).toBe('& < " \'  ')
    expect(decodeEntities('&#65; &#x41; &#8364; &#x20AC; &#x1F600;')).toBe('A A € € 😀')
    expect(decodeEntities('A &unknown; &#xZZ; &#;')).toBe('A &unknown; &#xZZ; &#;')
  })
})

describe('resolveCategoryPathFromBreadcrumb', () => {
  test('matches category titles that contain slashes', () => {
    const path = resolveCategoryPathFromBreadcrumb(categories, 'Недвижности / Куќи / Вили')
    expect(path.map((entry) => entry.id)).toEqual([157, 158])
    expect(resolveCategoryIdFromBreadcrumb(categories, 'Недвижности / Куќи / Вили')).toBe(158)
    expect(
      resolveCategoryPathFromBreadcrumb(categories, 'Недвижности / Куќи / Вили / Викендици').map(
        (entry) => entry.id,
      ),
    ).toEqual([157, 158, 500])
  })

  test('handles slash spacing, whitespace and case variations', () => {
    expect(resolveCategoryIdFromBreadcrumb(categories, 'Недвижности/Куќи/Вили')).toBe(158)
    expect(resolveCategoryIdFromBreadcrumb(categories, '  недвижности / куќи / вили  ')).toBe(158)
    expect(resolveCategoryIdFromBreadcrumb(categories, 'Недвижности / Станови')).toBe(159)
  })

  test('resolves standard multi-level and partial breadcrumbs', () => {
    expect(
      resolveCategoryPathFromBreadcrumb(
        categories,
        'Моторни возила / Автомобили / Патнички автомобили',
      ).map((entry) => entry.id),
    ).toEqual([1, 24, 240])
    expect(resolveCategoryIdFromBreadcrumb(categories, 'Моторни возила / Автомобили')).toBe(24)
    expect(
      resolveCategoryPathFromBreadcrumb(categories, 'Моторни возила / Непостоечка').map(
        (entry) => entry.id,
      ),
    ).toEqual([1])
    expect(resolveCategoryPathFromBreadcrumb(categories, 'Непозната / Куќи')).toEqual([])
    expect(resolveCategoryIdFromBreadcrumb(categories, null)).toBeNull()
  })
})
