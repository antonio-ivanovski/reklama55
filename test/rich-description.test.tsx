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

  test('detects email addresses as mailto links without double-linking URL parts', () => {
    expect(segmentDescription('Пиши на prodazba@example.com.')).toEqual([
      { kind: 'text', text: 'Пиши на ' },
      { kind: 'email', text: 'prodazba@example.com', href: 'mailto:prodazba@example.com' },
      { kind: 'text', text: '.' },
    ])
    expect(segmentDescription('https://example.com/mail@example.com')).toEqual([
      {
        kind: 'url',
        text: 'https://example.com/mail@example.com',
        href: 'https://example.com/mail@example.com',
      },
    ])
  })

  test('does not misclassify prices, dates, times or url digits', () => {
    expect(
      segmentDescription('Цена 120.000 денари, година 2024, работно 08:00 до 17:00, 02.03.2024'),
    ).toEqual([
      {
        kind: 'text',
        text: 'Цена 120.000 денари, година 2024, работно 08:00 до 17:00, 02.03.2024',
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

  test('uses close nearby contacts for Viber, WhatsApp and mail before the ad fallback', () => {
    const segments = segmentDescription(
      'Viber: 070 111 222, WhatsApp +389 70 333 444, mail: shop@example.com',
      { phone: '+389 70 000 000', email: 'fallback@example.com' },
    )
    expect(segments.filter((segment) => segment.kind === 'channel')).toEqual([
      {
        kind: 'channel',
        channel: 'viber',
        text: 'Viber',
        href: 'viber://chat?number=%2B38970111222',
      },
      {
        kind: 'channel',
        channel: 'whatsapp',
        text: 'WhatsApp',
        href: 'https://wa.me/38970333444',
      },
      {
        kind: 'channel',
        channel: 'mail',
        text: 'mail',
        href: 'mailto:shop@example.com',
      },
    ])
  })

  test('falls back to the ad phone/email when no contact is close to a channel mention', () => {
    const segments = segmentDescription('Контакт преку Viber, WhatsApp или mail.', {
      phone: '+389 70 000 000',
      email: 'fallback@example.com',
    })
    expect(segments.filter((segment) => segment.kind === 'channel')).toEqual([
      {
        kind: 'channel',
        channel: 'viber',
        text: 'Viber',
        href: 'viber://chat?number=%2B38970000000',
      },
      {
        kind: 'channel',
        channel: 'whatsapp',
        text: 'WhatsApp',
        href: 'https://wa.me/38970000000',
      },
      {
        kind: 'channel',
        channel: 'mail',
        text: 'mail',
        href: 'mailto:fallback@example.com',
      },
    ])
  })

  test('shares a nearby contact across grouped channel mentions and reads it either side', () => {
    const fallback = { phone: '+389 70 000 000', email: 'fallback@example.com' }
    expect(
      segmentDescription('Viber/WhatsApp: 070 123 456, mail: shop@example.com.', fallback)
        .filter((segment) => segment.kind === 'channel')
        .map((segment) => segment.href),
    ).toEqual([
      'viber://chat?number=%2B38970123456',
      'https://wa.me/38970123456',
      'mailto:shop@example.com',
    ])
    expect(
      segmentDescription('070 123 456 (Viber)', fallback)
        .filter((segment) => segment.kind === 'channel')
        .map((segment) => segment.href),
    ).toEqual(['viber://chat?number=%2B38970123456'])
  })

  test('keeps separate numbers attached to channels on separate or adjacent lines', () => {
    const fallback = { phone: '+389 70 000 000', email: 'fallback@example.com' }
    expect(
      segmentDescription('Viber: 070 111 222\nWhatsApp: 070 333 444', fallback)
        .filter((segment) => segment.kind === 'channel')
        .map((segment) => segment.href),
    ).toEqual(['viber://chat?number=%2B38970111222', 'https://wa.me/38970333444'])
    expect(
      segmentDescription('Viber: 070 111 222\nWhatsApp', fallback)
        .filter((segment) => segment.kind === 'channel')
        .map((segment) => segment.href),
    ).toEqual(['viber://chat?number=%2B38970111222', 'https://wa.me/38970000000'])
  })

  test('does not let a bare channel steal a number owned by another nearby channel', () => {
    const fallback = { phone: '+389 70 000 000', email: 'fallback@example.com' }
    const segments = segmentDescription(
      'Viber: нема. WhatsApp 070 333 444\n\nmail и Viber',
      fallback,
    )
    expect(segments.filter((segment) => segment.kind === 'channel')).toEqual([
      {
        kind: 'channel',
        channel: 'viber',
        text: 'Viber',
        href: 'viber://chat?number=%2B38970000000',
      },
      {
        kind: 'channel',
        channel: 'whatsapp',
        text: 'WhatsApp',
        href: 'https://wa.me/38970333444',
      },
      {
        kind: 'channel',
        channel: 'mail',
        text: 'mail',
        href: 'mailto:fallback@example.com',
      },
      {
        kind: 'channel',
        channel: 'viber',
        text: 'Viber',
        href: 'viber://chat?number=%2B38970000000',
      },
    ])
  })

  test('leaves channel mentions as text when no contact is available', () => {
    const segments = segmentDescription('Viber: нема. WhatsApp 070 333 444')
    expect(segments).toEqual([
      { kind: 'text', text: 'Viber: нема. ' },
      {
        kind: 'channel',
        channel: 'whatsapp',
        text: 'WhatsApp',
        href: 'https://wa.me/38970333444',
      },
      { kind: 'text', text: ' ' },
      { kind: 'phone', text: '070 333 444', href: 'tel:+38970333444' },
    ])
  })

  test('ignores channel words inside URLs, emails and longer words', () => {
    expect(segmentDescription('https://viber.com/mail mail@example.com mailbox viberly')).toEqual([
      { kind: 'url', text: 'https://viber.com/mail', href: 'https://viber.com/mail' },
      { kind: 'text', text: ' ' },
      { kind: 'email', text: 'mail@example.com', href: 'mailto:mail@example.com' },
      { kind: 'text', text: ' mailbox viberly' },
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
    expect(url.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')

    const phone = screen.getByRole('link', { name: '070 123 456' })
    expect(phone.getAttribute('href')).toBe('tel:+38970123456')
    expect(phone.className).toContain('bg-skyblock/20')
    expect(phone.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')

    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>Оглас</b>')
    expect(container.textContent).toContain('\n')
  })

  test('renders channel links with nearby override and seller fallback', () => {
    render(
      <RichDescription
        text={'Viber: 070 111 222. WhatsApp и mail. shop@example.com'}
        contact={{ phone: '+389 70 000 000', email: 'fallback@example.com' }}
      />,
    )

    const viber = screen.getByRole('link', { name: 'Viber' })
    expect(viber.getAttribute('href')).toBe('viber://chat?number=%2B38970111222')
    expect(viber.className).toContain('bg-lilacblock/35')
    expect(viber.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const whatsapp = screen.getByRole('link', { name: 'WhatsApp' })
    expect(whatsapp.getAttribute('href')).toBe('https://wa.me/38970000000')
    expect(whatsapp.getAttribute('target')).toBe('_blank')
    expect(whatsapp.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer')
    expect(whatsapp.className).toContain('bg-mintblock/35')
    expect(whatsapp.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    const mail = screen.getByRole('link', { name: 'mail' })
    expect(mail.getAttribute('href')).toBe('mailto:shop@example.com')
    expect(mail.className).toContain('bg-peachblock/25')
    const email = screen.getByRole('link', { name: 'shop@example.com' })
    expect(email.getAttribute('href')).toBe('mailto:shop@example.com')
    expect(email.className).toContain('bg-peachblock/25')
    expect(email.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
})
