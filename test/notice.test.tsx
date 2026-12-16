import { describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'

import { NoticePage } from '#/features/notice/NoticePage'
import { t } from '#/lib/i18n'

describe('launch positioning copy', () => {
  test('promoted notes attribute labels to Reklama5 and disclaim selling promotion', () => {
    const mk = t('mk', 'search.promotedNote')
    expect(mk).toContain('Reklama5')
    expect(mk).toContain('не продава промоција')
    expect(mk.toLowerCase()).not.toContain('платено место')

    const en = t('en', 'search.promotedNote')
    expect(en).toContain('Reklama5')
    expect(en).toContain('does not sell promotion')
    expect(en.toLowerCase()).not.toContain('paid placement')
  })

  test('footer copy covers independence, non-commercial limits, trademarks and license scope', () => {
    const mk = t('mk', 'footer.data')
    expect(mk).toContain('Независен, некомерцијален експеримент')
    expect(mk).toContain('не е поврзан, спонзориран или одобрен од Reklama5')
    expect(mk).toContain('благодарност до тимот на Reklama5')
    expect(mk).toContain('реклами, претплати, надоместоци, платени места')
    expect(mk).toContain('продажба на податоци или планови за монетизација')
    expect(mk).toContain('заштитните знаци')
    expect(mk).toContain('лиценца MIT')

    const en = t('en', 'footer.data')
    expect(en).toContain('Independent, non-commercial experiment')
    expect(en).toContain('not affiliated with, sponsored by, or endorsed by Reklama5')
    expect(en).toContain('with thanks to the Reklama5 team')
    expect(en).toContain('ads, subscriptions, fees, paid placements, sale of data')
    expect(en).toContain('plans to monetize')
    expect(en).toContain('trademarks')
    expect(en).toContain('MIT licensed')
  })
})

describe('NoticePage', () => {
  test('renders the full Macedonian notice and official Reklama5 link', () => {
    render(<NoticePage locale="mk" />)

    expect(screen.getByRole('heading', { level: 1, name: 'Известување и атрибуција' })).toBeTruthy()
    expect(screen.getByText(/не продава промоција/)).toBeTruthy()
    expect(screen.getByText(/заштитни знаци на Reklama5/)).toBeTruthy()
    expect(screen.getByText(/лиценцата MIT/)).toBeTruthy()
    const official = screen.getByRole('link', { name: /reklama5\.mk/ })
    expect(official.getAttribute('href')).toBe('https://reklama5.mk/')
    const source = screen.getByRole('link', {
      name: /github\.com\/antonio-ivanovski\/reklama55/,
    })
    expect(source.getAttribute('href')).toBe('https://github.com/antonio-ivanovski/reklama55')
  })

  test('renders English parity copy and official Reklama5 link', () => {
    render(<NoticePage locale="en" />)

    expect(screen.getByRole('heading', { level: 1, name: 'Notice and attribution' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(5)
    expect(screen.getByText(/does not sell promotion/)).toBeTruthy()
    expect(screen.getByText(/belong to Reklama5 and their respective owners/)).toBeTruthy()
    expect(screen.getByText(/MIT license applies/)).toBeTruthy()
    const official = screen.getByRole('link', { name: /reklama5\.mk/ })
    expect(official.getAttribute('href')).toBe('https://reklama5.mk/')
    const source = screen.getByRole('link', {
      name: /github\.com\/antonio-ivanovski\/reklama55/,
    })
    expect(source.getAttribute('href')).toBe('https://github.com/antonio-ivanovski/reklama55')
  })
})
