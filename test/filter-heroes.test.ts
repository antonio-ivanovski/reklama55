import { describe, expect, test } from 'bun:test'

import { carBodyVariant, colorSwatchHex, fuelSubjectIcon, fuelVisualKey } from '#/lib/filter-heroes'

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
