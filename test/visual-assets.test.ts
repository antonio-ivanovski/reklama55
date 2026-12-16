import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { filterIconFor } from '#/components/FilterIcon'
import {
  CATEGORY_ICON_SLUGS,
  CATEGORY_PRIMARY_SLUGS,
  getCategoryIllustrationSlug,
} from '#/lib/category-visuals'
import { SUBJECT_ICON_SLUGS } from '#/lib/subject-icons'

const ROOT = join(import.meta.dir, '..')
const CATEGORY_DIR = join(ROOT, 'public', 'illustrations', 'categories')
const SUBJECT_DIR = join(ROOT, 'public', 'illustrations', 'subjects')
const BODY_DIR = join(ROOT, 'public', 'illustrations', 'body-types')

const ALLOWED_COLORS = new Set([
  '#101417',
  '#FFFFFF',
  '#FFD43B',
  '#B9D8FF',
  '#BFEAD5',
  '#FF5A2A',
  '#FFC9AE',
  '#D8CCFF',
])

const FORBIDDEN_MARKUP = [
  '<!DOCTYPE',
  '<text',
  '<tspan',
  '<image',
  '<lineargradient',
  '<radialgradient',
  '<filter',
  '<mask',
  '<pattern',
  '<style',
  '<foreignobject',
  'url(',
]

function validateSvg(filePath: string, viewBox: string): void {
  const raw = readFileSync(filePath, 'utf8')
  const lower = raw.toLowerCase()
  expect(raw.length).toBeLessThanOrEqual(4096)
  expect(raw).toContain(`viewBox="${viewBox}"`)
  for (const forbidden of FORBIDDEN_MARKUP) {
    expect(lower.includes(forbidden)).toBe(false)
  }
  const colors = [...raw.matchAll(/(?:fill|stroke)="([^"]+)"/g)].map((match) => match[1] ?? '')
  for (const color of colors) {
    if (color === 'none') continue
    expect(ALLOWED_COLORS.has(color.toUpperCase())).toBe(true)
  }
  expect(/<(path|rect|circle|ellipse|line|polyline|polygon)\b/.test(raw)).toBe(true)
}

function svgNames(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith('.svg'))
    .map((name) => name.slice(0, -4))
    .toSorted()
}

describe('custom visual asset system', () => {
  test('maps the full taxonomy to unique level-1/2 glyphs with same-family fallbacks', () => {
    expect(Object.keys(CATEGORY_ICON_SLUGS)).toHaveLength(1440)
    expect(CATEGORY_PRIMARY_SLUGS).toHaveLength(382)
    expect(new Set(CATEGORY_PRIMARY_SLUGS).size).toBe(382)
    expect(new Set(Object.values(CATEGORY_ICON_SLUGS))).toEqual(new Set(CATEGORY_PRIMARY_SLUGS))

    expect(getCategoryIllustrationSlug(1)).toBe('vehicles')
    expect(getCategoryIllustrationSlug(24)).toBe('cars')
    expect(getCategoryIllustrationSlug(558)).toBe('phones')
    expect(getCategoryIllustrationSlug(559)).toBe('mobile-phones')
    expect(getCategoryIllustrationSlug(167)).toBe('shop-premises')
    expect(getCategoryIllustrationSlug(1254)).toBe('shops')
    expect(getCategoryIllustrationSlug(1222)).toBe('industrial-machines')
    expect(getCategoryIllustrationSlug(1223)).toBe('professional-tools')
    // Level 3 semantic override: "Книги / Упатства" under a sport uses the books glyph.
    expect(getCategoryIllustrationSlug(1085)).toBe('books')
    // Unknown ids stay in the custom family via keyword rules or the Other glyph.
    expect(getCategoryIllustrationSlug(999999, 'Cars')).toBe('cars')
    expect(getCategoryIllustrationSlug(999999, 'Непозната')).toBe('other')
    expect(getCategoryIllustrationSlug(null, '')).toBe('other')
  })

  test('ships exactly one valid SVG for every primary category slug', () => {
    const expected = CATEGORY_PRIMARY_SLUGS.toSorted()
    expect(svgNames(CATEGORY_DIR)).toEqual(expected)
    for (const slug of expected) {
      const file = join(CATEGORY_DIR, `${slug}.svg`)
      expect(existsSync(file)).toBe(true)
      validateSvg(file, '0 0 64 64')
    }
  })

  test('ships exactly one valid SVG for every subject glyph', () => {
    expect(SUBJECT_ICON_SLUGS).toHaveLength(99)
    expect(new Set(SUBJECT_ICON_SLUGS).size).toBe(99)
    expect(svgNames(SUBJECT_DIR)).toEqual([...SUBJECT_ICON_SLUGS].toSorted())
    for (const slug of SUBJECT_ICON_SLUGS) {
      const file = join(SUBJECT_DIR, `${slug}.svg`)
      expect(existsSync(file)).toBe(true)
      validateSvg(file, '0 0 64 64')
    }
  })

  test('ships all nine body-type illustrations as valid ink+tone SVGs', () => {
    const variants = [
      'city',
      'hatchback',
      'sedan',
      'estate',
      'minivan',
      'suv',
      'convertible',
      'coupe',
      'other',
    ]
    expect(svgNames(BODY_DIR)).toEqual([...variants].toSorted())
    for (const variant of variants) {
      validateSvg(join(BODY_DIR, `${variant}.svg`), '0 0 96 56')
    }
  })

  test('maps filter controls to intentional custom subject glyphs', () => {
    expect(filterIconFor({ label: 'Каросерија', key: 'f38' }).slug).toBe('body')
    expect(filterIconFor({ label: 'Гориво', key: 'f35' }).slug).toBe('fuel')
    expect(filterIconFor({ label: 'Марка', key: 'f31' }).slug).toBe('brand')
    expect(filterIconFor({ label: 'Модел', key: 'f32' }).slug).toBe('model')
    expect(filterIconFor({ label: 'Модел на процесор', key: 'f10012' }).slug).toBe('cpu')
    expect(filterIconFor({ label: 'Производител', key: 'f172' }).slug).toBe('brand')
    expect(filterIconFor({ label: 'Големина на екран', key: 'f10011' }).slug).toBe('screen')
    expect(filterIconFor({ label: 'Големина', key: 'f185' }).slug).toBe('screen')
    expect(filterIconFor({ label: 'Резолуција', key: 'f181' }).slug).toBe('resolution')
    expect(filterIconFor({ label: 'Тип на Хард диск', key: 'f10013' }).slug).toBe('hard-drive')
    expect(filterIconFor({ label: 'РАМ Меморија', key: 'f178' }).slug).toBe('memory')
    expect(filterIconFor({ label: 'Тип на облека', key: 'f139' }).slug).toBe('tag')
    expect(filterIconFor({ label: 'Вид на велосипедот', key: 'f10043' }).slug).toBe('tag')
    expect(filterIconFor({ label: 'Категорија', key: 'f116' }).slug).toBe('tag')
    expect(filterIconFor({ label: 'Тип на домот', key: 'f10017' }).slug).toBe('house-type')
    expect(filterIconFor({ label: 'Тип на станот', key: 'f10029' }).slug).toBe('house-type')
    expect(filterIconFor({ label: 'Тип на земјиште', key: 'f88' }).slug).toBe('plot')
    expect(filterIconFor({ label: 'Тип на земјиште', key: 'f88' }).tone).toBe('mint')
    expect(filterIconFor({ label: 'Квадратура', key: 'f42' }).slug).toBe('area')
    expect(filterIconFor({ label: 'Број на спратови', key: 'f43' }).slug).toBe('floor')
    expect(filterIconFor({ label: 'Опрема', key: 'f10028' }).slug).toBe('furnishing')
    expect(filterIconFor({ label: 'Состојба', key: 'f10018' }).slug).toBe('condition')
    expect(filterIconFor({ label: 'Возачка дозвола', key: 'f119' }).slug).toBe('license')
    expect(filterIconFor({ label: 'Познавање на јазици', key: 'f120' }).slug).toBe('languages')
    expect(filterIconFor({ label: 'Образование', key: 'f118' }).slug).toBe('education')
    expect(filterIconFor({ label: 'Компјутерски вештини', key: 'f121' }).slug).toBe('laptop')
    expect(filterIconFor({ label: 'Пол', key: 'f117' }).slug).toBe('person')
    expect(filterIconFor({ label: 'Клучен збор', kind: 'core' }).slug).toBe('search')
    expect(filterIconFor({ label: 'Локација', kind: 'core' }).slug).toBe('map-pin')
    expect(filterIconFor({ label: 'Цена (€)', kind: 'core' }).slug).toBe('price')
    expect(filterIconFor({ label: 'Непознато', kind: 'range' }).slug).toBe('range')
    expect(filterIconFor({ label: 'Непознато', kind: 'unknown' }).slug).toBe('unknown')
    expect(filterIconFor({ label: 'Нешто сосема ново' }).slug).toBe('unknown')
  })
})
