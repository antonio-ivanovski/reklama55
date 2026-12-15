import { describe, expect, test } from 'bun:test'

import type { AdSpec } from '#/lib/domain'
import {
  colorSwatch,
  presentAdSpecs,
  presentImmediateSpecs,
  presentSpecs,
} from '#/lib/spec-presentation'

describe('presentImmediateSpecs', () => {
  test('classifies car and apartment subtitle specs', () => {
    const pills = presentImmediateSpecs(
      ['2015', '200,000 km', '62 kW (83 Hp)', '78 m²', '3 соби', 'Парцела: 2000 m²'],
      'mk',
    )
    expect(pills.map((pill) => ({ key: pill.key, label: pill.label, text: pill.text }))).toEqual([
      { key: 'year-immediate-0', label: 'Година', text: '2015' },
      { key: 'mileage-immediate-1', label: 'Километри', text: '200,000 km' },
      { key: 'power-immediate-2', label: 'Моќност', text: '62 kW (83 Hp)' },
      { key: 'area-immediate-3', label: 'Детали', text: '78 m²' },
      { key: 'rooms-immediate-4', label: 'Соби', text: '3 соби' },
      { key: 'plot-immediate-5', label: 'Парцела', text: '2000 m²' },
    ])
    expect(pills.map((pill) => pill.icon)).toEqual([
      'calendar',
      'gauge',
      'zap',
      'ruler',
      'door',
      'ruler',
    ])
    expect(pills.every((pill) => !pill.fallback)).toBe(true)
    expect(pills[3]?.labeled).toBe(false)
    expect(pills[4]?.labeled).toBe(false)
    expect(pills[5]?.labeled).toBe(true)
  })

  test('localizes immediate fuel and transmission values in English', () => {
    const pills = presentImmediateSpecs(['Бензин', 'Автоматски'], 'en')
    expect(
      pills.map((pill) => ({ label: pill.label, text: pill.text, fallback: pill.fallback })),
    ).toEqual([
      { label: 'Fuel', text: 'Petrol', fallback: false },
      { label: 'Transmission', text: 'Automatic', fallback: false },
    ])
  })
})

describe('presentSpecs', () => {
  test('localizes known enriched specs and booleans in English', () => {
    const pills = presentSpecs(
      [
        { propertyId: 1, label: 'Гориво', value: 'Бензин' },
        { propertyId: 2, label: 'Гориво', value: 'Да' },
      ],
      'en',
    )
    expect(pills[0]).toMatchObject({
      label: 'Fuel',
      text: 'Petrol',
      labeled: false,
      icon: 'fuel',
      tone: 'peach',
      fallback: false,
    })
    expect(pills[1]).toMatchObject({
      label: 'Fuel',
      text: 'Yes',
      labeled: false,
      boolean: true,
      fallback: false,
    })

    const mkPills = presentSpecs([{ propertyId: 2, label: 'Гориво', value: 'Не' }], 'mk')
    expect(mkPills[0]).toMatchObject({ label: 'Гориво', text: 'Не', boolean: true })
  })

  test('uses a generic labeled fallback for unknown enriched specs in English', () => {
    const [pill] = presentSpecs(
      [{ propertyId: 999, label: 'Мистерија', value: 'Непозната вредност' }],
      'en',
    )
    expect(pill).toMatchObject({
      label: 'Мистерија',
      text: 'Непозната вредност',
      labeled: true,
      icon: 'tag',
      tone: 'neutral',
      fallback: true,
    })
  })

  test('adds color swatches for Macedonian and English color names', () => {
    expect(colorSwatch('Црна')).toBe('#101417')
    expect(colorSwatch('Black')).toBe('#101417')
    expect(colorSwatch('непозната боја')).toBeUndefined()

    const [mkPill] = presentSpecs([{ propertyId: 3, label: 'Боја', value: 'Црна' }], 'mk')
    expect(mkPill).toMatchObject({
      label: 'Боја',
      text: 'Црна',
      icon: 'palette',
      swatch: '#101417',
    })

    const [enPill] = presentSpecs([{ propertyId: 3, label: 'Боја', value: 'Црна' }], 'en')
    expect(enPill).toMatchObject({
      label: 'Color',
      text: 'Black',
      swatch: '#101417',
      fallback: false,
    })
  })
})

describe('presentAdSpecs', () => {
  test('prefers enriched specs and falls back to immediate subtitle specs', () => {
    const enrichmentSpecs: AdSpec[] = [{ propertyId: 1, label: 'Гориво', value: 'Бензин' }]
    const enriched = presentAdSpecs(
      { specs: ['2015'] },
      { descriptionExcerpt: null, specs: enrichmentSpecs },
      'mk',
    )
    expect(enriched.map((pill) => pill.text)).toEqual(['Бензин'])

    const immediate = presentAdSpecs(
      { specs: ['2015'] },
      { descriptionExcerpt: null, specs: [] },
      'mk',
    )
    expect(immediate.map((pill) => pill.text)).toEqual(['2015'])
  })
})
