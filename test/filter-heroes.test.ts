import { describe, expect, test } from 'bun:test'

import {
  carBodyVariant,
  colorSwatchHex,
  fuelSubjectIcon,
  fuelVisualKey,
  heroFiltersFor,
  heroOptionIcon,
  HERO_CATEGORY_IDS,
  type HeroVisual,
} from '#/lib/filter-heroes'
import type { FilterControl, FilterOption, FilterSchema, SelectFilterControl } from '#/lib/filters'

function option(value: string, label: string, labelEn?: string): FilterOption {
  return { value, label, ...(labelEn ? { labelEn } : {}) }
}

function select(
  key: string,
  label: string,
  options: FilterOption[],
  labelEn?: string,
): SelectFilterControl {
  return {
    kind: 'select',
    key,
    propertyId: Number(key.slice(1)),
    label,
    ...(labelEn ? { labelEn } : {}),
    multiple: false,
    options,
    display: options.length <= 8 ? 'chips' : 'combobox',
    group: 'primary',
  }
}

function schema(categoryId: number, controls: FilterControl[]): FilterSchema {
  return { categoryId, controls }
}

function carSchema(): FilterSchema {
  return schema(24, [
    select('f31', 'Марка', [option('84', 'BMW'), option('85', 'Audi')], 'Brand'),
    select(
      'f35',
      'Гориво',
      [
        option('257', 'Бензин', 'Petrol'),
        option('258', 'Дизел', 'Diesel'),
        option('259', 'Електричен автомобил', 'Electric car'),
        option('260', 'Хибрид (бензин / електро)', 'Hybrid (petrol / electric)'),
        option('261', 'Бензин / плин', 'Petrol / LPG'),
      ],
      'Fuel',
    ),
    select(
      'f38',
      'Каросерија',
      [
        option('301', 'Мали градски', 'City car'),
        option('302', 'Хеџбек', 'Hatchback'),
        option('311', 'Седани', 'Sedan'),
        option('312', 'Каравани', 'Estate'),
        option('313', 'Моноволумен', 'MPV'),
        option('314', 'Теренци - SUV', 'SUV'),
        option('315', 'Кабриолети', 'Convertible'),
        option('316', 'Купеа', 'Coupe'),
        option('317', 'Останато', 'Other'),
      ],
      'Body type',
    ),
  ])
}

describe('heroFiltersFor', () => {
  test('returns configured car heroes in order with resolved visuals', () => {
    const heroes = heroFiltersFor(24, carSchema())
    expect(heroes.map((hero) => [hero.key, hero.visual])).toEqual([
      ['f38', 'body'],
      ['f31', 'brand'],
      ['f35', 'fuel'],
    ])
    expect(heroes[0]?.label).toBe('Каросерија')
    expect(heroes[0]?.labelEn).toBe('Body type')
    expect(heroes[0]?.options[0]).toEqual({
      value: '301',
      label: 'Мали градски',
      labelEn: 'City car',
      visual: 'body',
      visualKey: 'city',
    })
    expect(heroes[0]?.options.map((item) => item.visualKey)).toEqual([
      'city',
      'hatchback',
      'sedan',
      'estate',
      'minivan',
      'suv',
      'convertible',
      'coupe',
      'other',
    ])

    expect(heroes[1]?.label).toBe('Марка')
    expect(heroes[1]?.options[0]).toEqual({ value: '84', label: 'BMW', visual: 'brand' })
    expect(heroes[1]?.options[0] && 'labelEn' in heroes[1].options[0]).toBe(false)

    expect(heroes[2]?.labelEn).toBe('Fuel')
    expect(heroes[2]?.options.map((item) => item.visualKey)).toEqual([
      'petrol',
      'diesel',
      'electric',
      'hybrid',
      'lpg',
    ])
  })

  test('returns nothing for a mismatched or empty schema', () => {
    expect(heroFiltersFor(24, schema(24, []))).toEqual([])
    expect(heroFiltersFor(23, carSchema())).toEqual([])
    expect(heroFiltersFor(null, carSchema())).toEqual([])
    expect(heroFiltersFor(undefined, carSchema())).toEqual([])
    expect(heroFiltersFor(999, carSchema())).toEqual([])
  })

  test('skips missing, non-select or optionless controls gracefully', () => {
    const partial = schema(24, [
      { kind: 'unknown', key: 'f31', propertyId: 31, label: 'Марка', group: 'more' },
      select('f35', 'Гориво', [option('257', 'Бензин', 'Petrol')], 'Fuel'),
      select('f38', 'Каросерија', [], 'Body type'),
    ])
    const heroes = heroFiltersFor(24, partial)
    expect(heroes.map((hero) => hero.key)).toEqual(['f35'])
    expect(heroes[0]?.visual).toBe('fuel')
  })

  test('supports brand, chips and swatch hero configurations across categories', () => {
    expect(HERO_CATEGORY_IDS).toHaveLength(18)

    const cases: Array<{
      categoryId: number
      controls: FilterControl[]
      expected: Array<[string, HeroVisual]>
    }> = [
      {
        categoryId: 23,
        controls: [
          select('f131', 'Марка', [option('1', 'Yamaha')], 'Brand'),
          select('f133', 'Тип', [option('2', 'Спорт')], 'Type'),
        ],
        expected: [
          ['f133', 'chips'],
          ['f131', 'brand'],
        ],
      },
      {
        categoryId: 397,
        controls: [
          select('f139', 'Тип', [option('1', 'Фустан')], 'Type'),
          select(
            'f141',
            'Боја',
            [option('1', 'Црвена', 'Red'), option('2', 'Бела', 'White')],
            'Color',
          ),
        ],
        expected: [
          ['f139', 'chips'],
          ['f141', 'swatches'],
        ],
      },
      {
        categoryId: 582,
        controls: [
          select('f172', 'Бренд', [option('1', 'Lenovo')], 'Brand'),
          select('f10011', 'Состојба', [option('2', 'Нов')], 'Condition'),
        ],
        expected: [
          ['f172', 'brand'],
          ['f10011', 'chips'],
        ],
      },
      {
        categoryId: 1300,
        controls: [select('f116', 'Тип', [option('1', 'Апартман')], 'Type')],
        expected: [['f116', 'chips']],
      },
    ]

    for (const testCase of cases) {
      const heroes = heroFiltersFor(
        testCase.categoryId,
        schema(testCase.categoryId, testCase.controls),
      )
      expect(heroes.map((hero) => [hero.key, hero.visual])).toEqual(testCase.expected)
    }

    const swatchHero = heroFiltersFor(
      397,
      schema(397, [
        select('f141', 'Боја', [option('1', 'Црвена', 'Red'), option('2', 'Мистерија')], 'Color'),
      ]),
    )[0]
    expect(swatchHero?.options[0]?.visualKey).toBe('#dc2626')
    expect(swatchHero?.options[1]?.visualKey).toBeUndefined()
  })
})

describe('carBodyVariant', () => {
  test('maps Macedonian labels including mixed Latin/Cyrillic upstream spelling', () => {
    expect(carBodyVariant('Мали градски')).toBe('city')
    expect(carBodyVariant('Maли градски')).toBe('city')
    expect(carBodyVariant('Хеџбек')).toBe('hatchback')
    expect(carBodyVariant('Седани')).toBe('sedan')
    expect(carBodyVariant('Каравани')).toBe('estate')
    expect(carBodyVariant('Моноволумен')).toBe('minivan')
    expect(carBodyVariant('Теренци - SUV')).toBe('suv')
    expect(carBodyVariant('Кабриолети')).toBe('convertible')
    expect(carBodyVariant('Купеа')).toBe('coupe')
    expect(carBodyVariant('Останато')).toBe('other')
    expect(carBodyVariant('Пикап')).toBe('other')
  })

  test('maps English overlay labels case-insensitively and falls back to other', () => {
    expect(carBodyVariant('City car')).toBe('city')
    expect(carBodyVariant('HATCHBACK')).toBe('hatchback')
    expect(carBodyVariant('Sedan')).toBe('sedan')
    expect(carBodyVariant('Estate')).toBe('estate')
    expect(carBodyVariant('MPV')).toBe('minivan')
    expect(carBodyVariant('suv')).toBe('suv')
    expect(carBodyVariant('Convertible')).toBe('convertible')
    expect(carBodyVariant('Coupe')).toBe('coupe')
    expect(carBodyVariant('Other')).toBe('other')
    expect(carBodyVariant('Непознато')).toBe('other')
  })
})

describe('colorSwatchHex', () => {
  test('maps common Macedonian and English paint colors', () => {
    const mk: Array<[string, string]> = [
      ['Бела', '#f8fafc'],
      ['Сива', '#9ca3af'],
      ['Кафеава', '#8b5e3c'],
      ['Црна', '#111827'],
      ['Црвена', '#dc2626'],
      ['Жолта', '#facc15'],
      ['Зелена', '#16a34a'],
      ['Сина', '#2563eb'],
    ]
    for (const [label, hex] of mk) expect(colorSwatchHex(label)).toBe(hex)

    const en: Array<[string, string]> = [
      ['White', '#f8fafc'],
      ['Grey', '#9ca3af'],
      ['Gray', '#9ca3af'],
      ['Brown', '#8b5e3c'],
      ['Black', '#111827'],
      ['Red', '#dc2626'],
      ['Yellow', '#facc15'],
      ['Green', '#16a34a'],
      ['Blue', '#2563eb'],
    ]
    for (const [label, hex] of en) expect(colorSwatchHex(label)).toBe(hex)

    for (const label of ['Портокалова', 'Виолетова', 'Розева', 'Сребрена', 'Златна', 'Orange']) {
      expect(colorSwatchHex(label)).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(colorSwatchHex('Непозната')).toBeNull()
    expect(colorSwatchHex('')).toBeNull()
  })
})

describe('fuelVisualKey', () => {
  test('classifies Macedonian and English fuel labels', () => {
    expect(fuelVisualKey('Бензин')).toBe('petrol')
    expect(fuelVisualKey('Petrol')).toBe('petrol')
    expect(fuelVisualKey('Дизел')).toBe('diesel')
    expect(fuelVisualKey('Diesel')).toBe('diesel')
    expect(fuelVisualKey('Електричен автомобил')).toBe('electric')
    expect(fuelVisualKey('Electric car')).toBe('electric')
    expect(fuelVisualKey('Хибрид (бензин / електро)')).toBe('hybrid')
    expect(fuelVisualKey('Хибрид (дизел / електро)')).toBe('hybrid')
    expect(fuelVisualKey('Бензин / плин')).toBe('lpg')
    expect(fuelVisualKey('Petrol / LPG')).toBe('lpg')
    expect(fuelVisualKey('Непознато')).toBe('other')
  })

  test('maps fuel labels to custom subject glyphs', () => {
    expect(fuelSubjectIcon('Бензин')).toBe('fuel')
    expect(fuelSubjectIcon('Дизел')).toBe('fuel-diesel')
    expect(fuelSubjectIcon('Електричен автомобил')).toBe('fuel-electric')
    expect(fuelSubjectIcon('Хибрид (бензин / електро)')).toBe('fuel-hybrid')
    expect(fuelSubjectIcon('Бензин / плин')).toBe('fuel-lpg')
    expect(fuelSubjectIcon('Непознато')).toBe('fuel-other')
  })
})

describe('heroOptionIcon', () => {
  test('maps motorcycle type labels to distinct subject glyphs', () => {
    expect(heroOptionIcon(23, 'f133', 'Скутер')).toBe('moto-scooter')
    expect(heroOptionIcon(23, 'f133', 'Чопер / Chopper')).toBe('moto-chopper')
    expect(heroOptionIcon(23, 'f133', 'ATV/со четири тркала')).toBe('moto-atv')
    expect(heroOptionIcon(23, 'f133', 'Теренски / Offroad')).toBe('moto-offroad')
    expect(heroOptionIcon(23, 'f133', 'Туринг')).toBe('moto-touring')
    expect(heroOptionIcon(23, 'f133', 'Спортски')).toBe('moto-sport')
    expect(heroOptionIcon(23, 'f133', 'Крос / Ендуро')).toBe('moto-enduro')
    expect(heroOptionIcon(23, 'f133', 'Останато')).toBe('moto-other')
  })

  test('maps home and apartment types, conditions, land types and bike types', () => {
    expect(heroOptionIcon(158, 'f10017', 'Една семејна куќа - Самостојна')).toBe('home-single')
    expect(heroOptionIcon(158, 'f10017', 'Двo-семејна куќа')).toBe('home-duplex')
    expect(heroOptionIcon(158, 'f10017', 'Мулти семејна куќа')).toBe('home-multifamily')
    expect(heroOptionIcon(158, 'f10017', 'Дуплекс - Лепена куќа')).toBe('home-townhouse')
    expect(heroOptionIcon(158, 'f10017', 'Половина куќа')).toBe('home-half')
    expect(heroOptionIcon(158, 'f10017', 'Вила')).toBe('home-villa')
    expect(heroOptionIcon(158, 'f10017', 'Останато')).toBe('home-other')

    expect(heroOptionIcon(158, 'f10018', 'Нова')).toBe('condition')
    expect(heroOptionIcon(158, 'f10018', 'Стара')).toBe('condition-old')
    expect(heroOptionIcon(158, 'f10018', 'Реновирана')).toBe('condition-renovated')
    expect(heroOptionIcon(158, 'f10018', 'Во градба')).toBe('condition-building')
    expect(heroOptionIcon(159, 'f10030', 'Нов')).toBe('condition')
    expect(heroOptionIcon(159, 'f10030', 'Стар')).toBe('condition-old')

    expect(heroOptionIcon(159, 'f10029', 'Во Зграда')).toBe('building')
    expect(heroOptionIcon(159, 'f10029', 'Во куќа')).toBe('house-type')

    expect(heroOptionIcon(173, 'f88', 'Градежно')).toBe('land-construction')
    expect(heroOptionIcon(173, 'f88', 'Земјоделско')).toBe('land-agricultural')
    expect(heroOptionIcon(173, 'f88', 'Останато')).toBe('land-other')

    expect(heroOptionIcon(1033, 'f10043', 'Механички')).toBe('bike-mechanical')
    expect(heroOptionIcon(1033, 'f10043', 'Електричен')).toBe('bike-electric')

    expect(heroOptionIcon(559, 'f10007', '128 GB')).toBeUndefined()
    expect(heroOptionIcon(397, 'f139', 'Фустани')).toBeUndefined()
  })

  test('attaches custom icons to mapped hero options', () => {
    const fuel = heroFiltersFor(
      24,
      schema(24, [
        select('f35', 'Гориво', [
          option('257', 'Бензин'),
          option('258', 'Дизел'),
          option('259', 'Електричен автомобил'),
        ]),
      ]),
    )[0]
    expect(fuel?.options.map((item) => item.icon)).toEqual(['fuel', 'fuel-diesel', 'fuel-electric'])

    const conditions = heroFiltersFor(
      158,
      schema(158, [select('f10018', 'Состојба', [option('1', 'Нова'), option('2', 'Стара')])]),
    )[0]
    expect(conditions?.options.map((item) => item.icon)).toEqual(['condition', 'condition-old'])
  })
})
