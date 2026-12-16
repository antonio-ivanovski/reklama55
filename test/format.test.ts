import { describe, expect, test } from 'bun:test'

import { formatDate, formatDateTime } from '#/lib/format'

describe('date formatting', () => {
  test('formats dates deterministically in North Macedonia time', () => {
    expect(formatDate('2026-12-15T12:00:00.000Z', 'mk')).toBe('15 дек. 2026')
    expect(formatDate('2026-12-15T12:00:00.000Z', 'en')).toBe('15 Dec 2026')
    expect(formatDate('2026-12-15T23:30:00.000Z', 'mk')).toBe('16 дек. 2026')
    expect(formatDate(null, 'mk')).toBe('')
    expect(formatDate('not-a-date', 'mk')).toBe('')
  })

  test('formats date-time with Skopje wall-clock hours', () => {
    expect(formatDateTime('2026-12-15T12:00:00.000Z', 'mk')).toBe('15 декември 2026, 13:00')
    expect(formatDateTime('2026-12-15T12:00:00.000Z', 'en')).toBe('15 December 2026, 13:00')
    expect(formatDateTime('2026-07-15T08:05:00.000Z', 'en')).toBe('15 July 2026, 10:05')
    expect(formatDateTime(null, 'en')).toBe('')
  })
})
