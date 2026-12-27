import { describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'

import { RichDescription } from '#/components/RichDescription'
import { segmentDescription } from '#/lib/description-text'

describe('segmentDescription', () => {
  test('detects http(s) links and trims sentence punctuation', () => {
    const segments = segmentDescription(
      'Види https://example.com/foo_(bar). И http://x.mk?y=1, крај',
    )
    expect(segments).toEqual([
      { kind: 'text', text: 'Види ' },
      {
        kind: 'url',
        text: 'https://example.com/foo_(bar)',
        href: 'https://example.com/foo_(bar)',
      },
      { kind: 'text', text: '. И ' },
      { kind: 'url', text: 'http://x.mk?y=1', href: 'http://x.mk?y=1' },
      { kind: 'text', text: ', крај' },
    ])
  })

  test('does not link non-http schemes or malformed urls', () => {
    expect(segmentDescription('javascript:alert(1) ftp://example.com https://')).toEqual([
      { kind: 'text', text: 'javascript:alert(1) ftp://example.com https://' },
    ])
  })

  test('detects Macedonian and international phone formats', () => {
    const segments = segmentDescription(
      '070 123 456, (02) 3123-456, 075/123-456, +389 70 123 456, 00389 70 123 456, +1 (415) 555-2671',
    )
    expect(segments.filter((segment) => segment.kind === 'phone')).toEqual([
      { kind: 'phone', text: '070 123 456', href: 'tel:+38970123456' },
      { kind: 'phone', text: '(02) 3123-456', href: 'tel:+38923123456' },
      { kind: 'phone', text: '075/123-456', href: 'tel:+38975123456' },
      { kind: 'phone', text: '+389 70 123 456', href: 'tel:+38970123456' },
      { kind: 'phone', text: '00389 70 123 456', href: 'tel:+38970123456' },
      { kind: 'phone', text: '+1 (415) 555-2671', href: 'tel:+14155552671' },
    ])
  })

  test('keeps sentence parentheses outside phone anchors', () => {
    const segments = segmentDescription('(цена 070 123 456) крај')
    expect(segments).toEqual([
      { kind: 'text', text: '(цена ' },
      { kind: 'phone', text: '070 123 456', href: 'tel:+38970123456' },
      { kind: 'text', text: ') крај' },
    ])
  })

  test('does not misclassify prices, dates, times, emails or url digits', () => {
    expect(
      segmentDescription(
        'Цена 120.000 денари, година 2024, работно 08:00 до 17:00, 02.03.2024, 070123456@example.com',
      ),
    ).toEqual([
      {
        kind: 'text',
        text: 'Цена 120.000 денари, година 2024, работно 08:00 до 17:00, 02.03.2024, 070123456@example.com',
      },
    ])

    expect(segmentDescription('https://example.com/070123456')).toEqual([
      {
        kind: 'url',
        text: 'https://example.com/070123456',
        href: 'https://example.com/070123456',
      },
    ])
  })
})

describe('RichDescription', () => {
  test('renders highlighted links and tel anchors as plain text nodes', () => {
    const { container } = render(
      <RichDescription text={'<b>Оглас</b>\nhttps://example.com/a 070 123 456'} />,
    )

    const url = screen.getByRole('link', { name: 'https://example.com/a' })
    expect(url.getAttribute('href')).toBe('https://example.com/a')
    expect(url.getAttribute('target')).toBe('_blank')
    expect(url.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer')

    const phone = screen.getByRole('link', { name: '070 123 456' })
    expect(phone.getAttribute('href')).toBe('tel:+38970123456')

    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>Оглас</b>')
    expect(container.textContent).toContain('\n')
  })
})
