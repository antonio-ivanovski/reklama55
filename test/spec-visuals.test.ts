import { describe, expect, test } from 'bun:test'

import type { AdSpec } from '#/lib/domain'
import { presentImmediateSpecs, presentSpecs } from '#/lib/spec-presentation'
import {
  buildSpecTokens,
  buildSpecView,
  conditionGlyphFor,
  homeTypeGlyphFor,
  landTypeGlyphFor,
  materialSwatchHex,
  parseCountValue,
  parseFloorLevel,
  parseInchesValue,
  parseStorageValue,
  parseYearValue,
  specFamilyFor,
  specVisualFor,
} from '#/lib/spec-visuals'

function spec(id: number, label: string, value: string): AdSpec {
  return { propertyId: id, label, value }
}

describe('specFamilyFor', () => {
  test('classifies live taxonomy categories by manifest slug', () => {
    expect(specFamilyFor(24, 'Автомобили')).toBe('cars')
    expect(specFamilyFor(23, 'Мотоцикли')).toBe('motorcycles')
    expect(specFamilyFor(159, 'Станови')).toBe('property-apartment')
    expect(specFamilyFor(158, 'Куќи')).toBe('property-house')
    expect(specFamilyFor(173, 'Земјиште')).toBe('property-land')
    expect(specFamilyFor(559, 'Мобилни телефони')).toBe('phones')
    expect(specFamilyFor(582, 'Лаптопи')).toBe('computers')
    expect(specFamilyFor(638, 'Телевизори')).toBe('tv')
    expect(specFamilyFor(640, 'Фото и видео')).toBe('cameras')
    expect(specFamilyFor(397, 'Женска облека')).toBe('fashion')
    expect(specFamilyFor(1300, 'Посакувам работа')).toBe('jobs')
    expect(specFamilyFor(1301, 'Се бара вработување')).toBe('jobs')
    expect(specFamilyFor(776, 'Часовници')).toBe('watches')
    expect(specFamilyFor(1032, 'Хоби и миленици')).toBe('pets')
    expect(specFamilyFor(1235, 'Храна и готвење')).toBe('food')
    expect(specFamilyFor(1255, 'Услуги')).toBe('services')
    expect(specFamilyFor(1207, 'Бизнис и алати')).toBe('business-tools')
  })

  test('falls back with keyword rules and generic for unknown categories', () => {
    expect(specFamilyFor(999999, 'Непозната категорија')).toBe('generic')
    expect(specFamilyFor(999998, 'Куќи и вили')).toBe('property-house')
    expect(specFamilyFor(999997, 'Лаптопи')).toBe('computers')
    expect(specFamilyFor(999996, 'Останато')).toBe('generic')
  })
})

describe('parse helpers', () => {
  test('parse years, counts, floors, storage and inches', () => {
    expect(parseYearValue('2015')).toBe(2015)
    expect(parseYearValue('Регистрирана 2026')).toBe(2026)
    expect(parseYearValue('no year')).toBeNull()

    expect(parseCountValue('3 соби')).toBe(3)
    expect(parseCountValue('2')).toBe(2)
    expect(parseCountValue('0')).toBeNull()
    expect(parseCountValue('unlimited')).toBeNull()

    expect(parseFloorLevel('Подрум')).toBe(0)
    expect(parseFloorLevel('Приземје')).toBe(1)
    expect(parseFloorLevel('1. спрат')).toBe(2)
    expect(parseFloorLevel('2. спрат')).toBe(3)
    expect(parseFloorLevel('3. спрат')).toBe(4)
    expect(parseFloorLevel('Поткровје')).toBe(4)
    expect(parseFloorLevel('непознато')).toBeNull()

    expect(parseStorageValue('128 GB')).toBe(128)
    expect(parseStorageValue('1 TB')).toBe(1024)
    expect(parseStorageValue('меморија')).toBeNull()

    expect(parseInchesValue('6.1 инчи')).toBe(6.1)
    expect(parseInchesValue('55"')).toBe(55)
    expect(parseInchesValue('55')).toBe(55)
    expect(parseInchesValue('голем')).toBeNull()
  })

  test('resolve condition, home type, land type and material swatches', () => {
    expect(conditionGlyphFor('Реновиран')).toBe('condition-renovated')
    expect(conditionGlyphFor('Ново')).toBe('condition-new')
    expect(conditionGlyphFor('Стара')).toBe('condition-old')
    expect(conditionGlyphFor('Во изградба')).toBe('condition-building')
    expect(conditionGlyphFor('Добра')).toBe('condition')

    expect(homeTypeGlyphFor('Вила')).toBe('home-villa')
    expect(homeTypeGlyphFor('Дво-семејна')).toBe('home-duplex')
    expect(homeTypeGlyphFor('Зграда')).toBe('building')

    expect(landTypeGlyphFor('Градежно')).toBe('land-construction')
    expect(landTypeGlyphFor('Земјоделско')).toBe('land-agricultural')
    expect(landTypeGlyphFor('Останато')).toBe('land-other')

    expect(materialSwatchHex('Злато')).toBe('#d4af37')
    expect(materialSwatchHex('Steel')).toBe('#94a3b8')
    expect(materialSwatchHex('нешто друго')).toBeNull()
  })
})

describe('buildSpecView', () => {
  test('builds car identity line and value-aware tokens in car priority order', () => {
    const pills = presentSpecs(
      [
        spec(1, 'Марка', 'VW Volkswagen'),
        spec(2, 'Модел', 'Golf 7'),
        spec(3, 'Година', '2015'),
        spec(4, 'Гориво', 'Дизел'),
        spec(5, 'Менувач', 'Автоматски'),
        spec(6, 'Каросерија', 'Караван'),
        spec(7, 'Боја', 'Црна'),
        spec(8, 'Сила на мотор', '110 kW / 150 ks'),
        spec(9, 'Километри', '138000'),
        spec(10, 'Регистрација', 'Регистрирана до 04.2026'),
        spec(11, 'Број на врати', '5'),
        spec(12, 'Емисија', 'Еуро 6'),
        spec(13, 'Погон', '4x4'),
      ],
      'mk',
    )
    const view = buildSpecView(pills, { categoryId: 24, categoryName: 'Автомобили', locale: 'mk' })

    expect(view.identity).toEqual({
      kind: 'brand',
      logoName: 'VW Volkswagen',
      text: 'VW Volkswagen Golf 7',
    })
    expect(view.tokens.map((token) => token.descriptor)).toEqual([
      'body',
      'year',
      'mileage',
      'fuel',
      'transmission',
      'power',
      'registration',
      'color',
      'doors',
      'drivetrain',
      'emission',
    ])
    expect(view.fullTokens.map((token) => token.descriptor)).toEqual([
      'brand',
      'model',
      'year',
      'mileage',
      'body',
      'fuel',
      'transmission',
      'power',
      'emission',
      'registration',
      'color',
      'doors',
      'drivetrain',
    ])
    const [body, year, mileage, fuel, transmission, , registration, color, , drivetrain] =
      view.tokens
    expect(body?.visual).toEqual({ kind: 'body', variant: 'estate' })
    expect(year?.visual).toEqual({ kind: 'glyph', slug: 'year' })
    expect(year?.frame).toBe('year')
    expect(mileage?.visual).toEqual({ kind: 'glyph', slug: 'mileage' })
    expect(mileage?.frame).toBe('odometer')
    expect(fuel?.visual).toEqual({ kind: 'glyph', slug: 'fuel-diesel' })
    expect(transmission?.visual).toEqual({ kind: 'glyph', slug: 'gearbox-auto' })
    expect(registration?.visual).toEqual({ kind: 'glyph', slug: 'registration' })
    expect(registration?.frame).toBe('registration')
    expect(color?.visual).toEqual({ kind: 'swatch', hex: '#101417' })
    expect(drivetrain?.visual).toEqual({ kind: 'glyph', slug: 'drivetrain' })
  })

  test('maps manual and semi-automatic gearboxes distinctly', () => {
    const pills = presentSpecs(
      [
        spec(1, 'Менувач', 'Рачен'),
        spec(2, 'Менувач', 'Полуавтоматски'),
        spec(3, 'Менувач', 'Непознат'),
      ],
      'mk',
    )
    const tokens = buildSpecTokens(pills, 24, 'Автомобили')
    expect(tokens.map((token) => token.visual)).toEqual([
      { kind: 'glyph', slug: 'gearbox-manual' },
      { kind: 'glyph', slug: 'transmission' },
      { kind: 'glyph', slug: 'transmission' },
    ])
  })

  test('builds apartment identity from type, rooms and area with visual tiles', () => {
    const pills = presentSpecs(
      [
        spec(1, 'Тип на стан', 'Стан'),
        spec(2, 'Соби', '3'),
        spec(3, 'Квадратура', '78'),
        spec(4, 'Спрат', '3. спрат'),
        spec(5, 'Греење', 'Парно'),
        spec(6, 'Состојба', 'Реновиран'),
        spec(7, 'Лифт', 'Да'),
        spec(8, 'Балкон', 'Да'),
        spec(9, 'Паркинг', 'Да'),
        spec(10, 'Опрема', 'Наместен'),
      ],
      'mk',
    )
    const view = buildSpecView(pills, {
      categoryId: 159,
      categoryName: 'Станови',
      locale: 'mk',
    })

    expect(view.identity).toEqual({
      kind: 'glyph',
      slug: 'building',
      text: 'Стан · 3 соби · 78 m²',
    })
    expect(view.tokens.map((token) => token.descriptor)).toEqual([
      'floor',
      'heating',
      'condition',
      'parking',
      'furnishing',
      'lift',
      'balcony',
    ])
    expect(view.tokens[0]?.visual).toEqual({ kind: 'floor', level: 4, label: '3. спрат' })
    expect(view.tokens[2]?.visual).toEqual({ kind: 'glyph', slug: 'condition-renovated' })
    expect(view.tokens[2]?.frame).toBe('stamp')
  })

  test('builds phone identity and storage/screen frames', () => {
    const pills = presentSpecs(
      [
        spec(1, 'Бренд', 'Apple (iPhone)'),
        spec(2, 'Модел', 'iPhone 13'),
        spec(3, 'Меморија', '128 GB'),
        spec(4, 'РАМ Меморија', '4 GB'),
        spec(5, 'Големина на екран', '6.1 инчи'),
        spec(6, 'Боја', 'Црна'),
        spec(7, 'Батерија', '3200 mAh'),
      ],
      'mk',
    )
    const view = buildSpecView(pills, {
      categoryId: 559,
      categoryName: 'Мобилни телефони',
      locale: 'mk',
    })

    expect(view.identity).toEqual({
      kind: 'brand',
      logoName: 'Apple',
      text: 'Apple iPhone 13',
    })
    expect(view.tokens.map((token) => token.descriptor)).toEqual([
      'hardDrive',
      'memory',
      'screen',
      'color',
      'battery',
    ])
    expect(view.tokens[0]?.frame).toBe('storage')
    expect(view.tokens[0]?.visual).toEqual({ kind: 'glyph', slug: 'hard-drive' })
    expect(view.tokens[2]?.frame).toBe('diagonal')
    expect(view.tokens[3]?.visual).toEqual({ kind: 'swatch', hex: '#101417' })
    expect(view.tokens[3]?.visual).toEqual({ kind: 'swatch', hex: '#101417' })
    expect(view.tokens[4]?.visual).toEqual({ kind: 'glyph', slug: 'battery' })
  })

  test('renders rooms, seats and bathrooms as truthful tallies', () => {
    const pills = presentSpecs(
      [spec(1, 'Соби', '3'), spec(2, 'Бањи', '2'), spec(3, 'Седишта', '5')],
      'mk',
    )
    const tokens = buildSpecTokens(pills, 159, 'Станови')
    const visualFor = (descriptor: string) =>
      tokens.find((token) => token.descriptor === descriptor)?.visual
    expect(visualFor('rooms')).toEqual({ kind: 'tally', count: 3, max: 5, shape: 'block' })
    expect(visualFor('bathrooms')).toEqual({ kind: 'tally', count: 2, max: 4, shape: 'block' })
    expect(visualFor('seats')).toEqual({ kind: 'tally', count: 5, max: 6, shape: 'dot' })
  })

  test('builds land identity and keeps jobs identity-free with priority order', () => {
    const land = presentSpecs(
      [
        spec(1, 'Тип на земјиште', 'Градежно'),
        spec(2, 'Парцела', '500 m²'),
        spec(3, 'Ориентација', 'Југ'),
      ],
      'mk',
    )
    const landView = buildSpecView(land, {
      categoryId: 173,
      categoryName: 'Земјиште',
      locale: 'mk',
    })
    expect(landView.identity).toEqual({
      kind: 'glyph',
      slug: 'land-construction',
      text: 'Градежно · 500 m²',
    })
    expect(landView.tokens.map((token) => token.descriptor)).toEqual(['orientation'])

    const jobs = presentSpecs(
      [
        spec(1, 'Работа од далечина', 'Да'),
        spec(2, 'Искуство', '2 години'),
        spec(3, 'Плата', '50000'),
        spec(4, 'Тип на вработување', 'Со полно работно време'),
      ],
      'mk',
    )
    const jobsView = buildSpecView(jobs, { categoryId: 1300, locale: 'mk' })
    expect(jobsView.identity).toBeNull()
    expect(jobsView.tokens.map((token) => token.descriptor)).toEqual([
      'salary',
      'employment',
      'experience',
      'remote',
    ])
    expect(jobsView.tokens[0]?.visual).toEqual({ kind: 'glyph', slug: 'price' })
    expect(jobsView.tokens[3]?.visual).toEqual({ kind: 'glyph', slug: 'remote' })
  })

  test('builds fashion identity with brand, type and size and keeps unknown fallback honest', () => {
    const fashion = presentSpecs(
      [
        spec(1, 'Бренд', 'Nike'),
        spec(2, 'Тип на облека', 'Патики'),
        spec(3, 'Големина', '42'),
        spec(4, 'Боја', 'Бела'),
      ],
      'mk',
    )
    const fashionView = buildSpecView(fashion, {
      categoryId: 397,
      categoryName: 'Женска облека',
      locale: 'mk',
    })
    expect(fashionView.identity).toEqual({
      kind: 'brand',
      logoName: 'Nike',
      text: 'Nike · Патики · 42',
    })
    expect(fashionView.tokens.map((token) => token.descriptor)).toEqual(['color'])

    const unknown = presentSpecs([spec(1, 'Мистерија', 'Долг опис')], 'en')
    const unknownView = buildSpecView(unknown, { categoryId: 999999, locale: 'en' })
    expect(unknownView.identity).toBeNull()
    expect(unknownView.tokens[0]).toMatchObject({
      descriptor: 'generic',
      label: 'Мистерија',
      text: 'Долг опис',
      visual: { kind: 'glyph', slug: 'tag' },
      frame: 'plain',
    })
  })

  test('keeps immediate subtitle specs without fabricating identity', () => {
    const pills = presentImmediateSpecs(
      ['2020', '200,000 km', '62 kW (83 Hp)', '78 m²', '3 соби', 'Парцела: 2000 m²'],
      'mk',
    )
    const view = buildSpecView(pills, { categoryId: 24, categoryName: 'Автомобили', locale: 'mk' })
    expect(view.identity).toBeNull()
    expect(view.tokens.map((token) => token.descriptor)).toEqual([
      'year',
      'mileage',
      'power',
      'area',
      'rooms',
      'plot',
    ])
  })

  test('specVisualFor resolves a single pill with category family', () => {
    const [fuel] = presentSpecs([spec(1, 'Гориво', 'Електричен')], 'mk')
    expect(fuel).toBeTruthy()
    if (!fuel) return
    expect(specVisualFor(fuel, 24, 'Автомобили')).toEqual({
      visual: { kind: 'glyph', slug: 'fuel-electric' },
      frame: 'plain',
    })
  })
})

describe('full spec priority', () => {
  const locales = ['mk', 'en'] as const

  test('orders cars by identity and key facts with both registration fields and stable unknowns', () => {
    const specs = [
      spec(1, 'Боја', 'Црна'),
      spec(2, 'Регистрирана до', '08.2026'),
      spec(3, 'Непознато второ', 'Вредност 2'),
      spec(4, 'Емисија', 'Еуро 6'),
      spec(5, 'Сила на мотор', '110 kW'),
      spec(6, 'Модел', 'Golf 7'),
      spec(7, 'Каросерија', 'Караван'),
      spec(8, 'Гориво', 'Дизел'),
      spec(9, 'Менувач', 'Автоматски'),
      spec(10, 'Мотор', '2.0 TDI'),
      spec(11, 'Регистрација', 'Регистрирана'),
      spec(12, 'Бренд', 'VW Volkswagen'),
      spec(13, 'Година', '2015'),
      spec(14, 'Километри', '138000'),
      spec(15, 'Непознато прво', 'Вредност 1'),
    ] as const
    const expected = [
      'brand',
      'model',
      'year',
      'mileage',
      'body',
      'fuel',
      'transmission',
      'power',
      'engine',
      'emission',
      'registration',
      'registration',
      'color',
      'generic',
      'generic',
    ]
    for (const locale of locales) {
      const tokens = buildSpecTokens(presentSpecs([...specs], locale), 24, 'Автомобили')
      expect(tokens.map((token) => token.descriptor)).toEqual(expected)
      expect(tokens.slice(-2).map((token) => token.text)).toEqual(['Вредност 2', 'Вредност 1'])
    }
  })

  test('aligns land documentation, appliance capacity/energy and clothing type/size before model', () => {
    const land = buildSpecTokens(
      presentSpecs(
        [
          spec(1, 'Документ', 'Имотен лист'),
          spec(2, 'Ориентација', 'Југ'),
          spec(3, 'Тип на земјиште', 'Градежно'),
        ],
        'mk',
      ),
      173,
      'Земјиште',
    )
    expect(land.map((token) => token.descriptor)).toEqual(['landType', 'document', 'orientation'])

    const home = buildSpecTokens(
      presentSpecs(
        [
          spec(1, 'Енергетска класа', 'A++'),
          spec(2, 'Капацитет', '300 l'),
          spec(3, 'Тип', 'Фрижидер'),
          spec(4, 'Модел', 'X1'),
          spec(5, 'Бренд', 'Bosch'),
        ],
        'mk',
      ),
      189,
      'Дом и градина',
    )
    expect(home.map((token) => token.descriptor)).toEqual([
      'brand',
      'model',
      'type',
      'volume',
      'energyClass',
    ])

    const fashion = buildSpecTokens(
      presentSpecs(
        [
          spec(1, 'Боја', 'Црна'),
          spec(2, 'Материјал', 'Памук'),
          spec(3, 'Состојба', 'Нова'),
          spec(4, 'Модел', 'Air'),
          spec(5, 'Големина', '42'),
          spec(6, 'Тип на облека', 'Патики'),
          spec(7, 'Бренд', 'Nike'),
        ],
        'mk',
      ),
      397,
      'Женска облека',
    )
    expect(fashion.map((token) => token.descriptor)).toEqual([
      'brand',
      'type',
      'size',
      'model',
      'condition',
      'material',
      'color',
    ])
  })

  test('orders apartments, houses, phones, computers and fashion by their full profiles', () => {
    const cases: Array<{
      categoryId: number
      categoryName: string
      specs: AdSpec[]
      expected: string[]
    }> = [
      {
        categoryId: 159,
        categoryName: 'Станови',
        specs: [
          spec(1, 'Паркинг', 'Да'),
          spec(2, 'Непознато', 'X'),
          spec(3, 'Греење', 'Парно'),
          spec(4, 'Соби', '3'),
          spec(5, 'Состојба', 'Реновиран'),
          spec(6, 'Квадратура', '78'),
          spec(7, 'Тип на стан', 'Стан'),
          spec(8, 'Спрат', '3. спрат'),
        ],
        expected: [
          'houseType',
          'area',
          'rooms',
          'floor',
          'condition',
          'heating',
          'parking',
          'generic',
        ],
      },
      {
        categoryId: 158,
        categoryName: 'Куќи',
        specs: [
          spec(1, 'Греење', 'Парно'),
          spec(2, 'Тип на дом', 'Куќа'),
          spec(3, 'Соби', '4'),
          spec(4, 'Непознато', 'Y'),
          spec(5, 'Состојба', 'Нова'),
          spec(6, 'Парцела', '500 m²'),
          spec(7, 'Површина', '180 m²'),
        ],
        expected: ['houseType', 'area', 'plot', 'rooms', 'condition', 'heating', 'generic'],
      },
      {
        categoryId: 559,
        categoryName: 'Мобилни телефони',
        specs: [
          spec(1, 'Батерија', '3200 mAh'),
          spec(2, 'Бренд', 'Apple'),
          spec(3, 'Големина на екран', '6.1 инчи'),
          spec(4, 'Меморија', '128 GB'),
          spec(5, 'Модел', 'iPhone 13'),
          spec(6, 'РАМ Меморија', '4 GB'),
          spec(7, 'Состојба', 'Половен'),
          spec(8, 'Непознато', 'Z'),
        ],
        expected: [
          'brand',
          'model',
          'hardDrive',
          'memory',
          'condition',
          'battery',
          'screen',
          'generic',
        ],
      },
      {
        categoryId: 582,
        categoryName: 'Лаптопи',
        specs: [
          spec(1, 'Екран', '15.6 инчи'),
          spec(2, 'Меморија', '512 GB SSD'),
          spec(3, 'Процесор', 'Intel i7'),
          spec(4, 'Графичка', 'RTX 3060'),
          spec(5, 'Бренд', 'Lenovo'),
          spec(6, 'РАМ Меморија', '16 GB'),
          spec(7, 'Модел', 'Legion 5'),
          spec(8, 'Непознато', 'W'),
        ],
        expected: ['brand', 'model', 'cpu', 'gpu', 'memory', 'hardDrive', 'screen', 'generic'],
      },
      {
        categoryId: 397,
        categoryName: 'Женска облека',
        specs: [
          spec(1, 'Боја', 'Црна'),
          spec(2, 'Материјал', 'Памук'),
          spec(3, 'Состојба', 'Нова'),
          spec(4, 'Големина', 'L'),
          spec(5, 'Тип на облека', 'Маица'),
          spec(6, 'Бренд', 'Nike'),
          spec(7, 'Непознато', 'V'),
        ],
        expected: ['brand', 'type', 'size', 'condition', 'material', 'color', 'generic'],
      },
    ]
    for (const locale of locales) {
      for (const entry of cases) {
        const tokens = buildSpecTokens(
          presentSpecs(entry.specs, locale),
          entry.categoryId,
          entry.categoryName,
        )
        expect(tokens.map((token) => token.descriptor)).toEqual(entry.expected)
      }
    }
  })
})
