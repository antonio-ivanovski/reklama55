import { describe, expect, test } from 'bun:test'

import {
  mailtoHref,
  phoneToE164,
  sellerLocationLabel,
  sellerPublicAddress,
  sellerSocialLinks,
  telHref,
  viberHref,
  whatsappHref,
} from '#/lib/seller-contact'

describe('seller contact intents', () => {
  test('normalizes Macedonian local and international numbers to E.164', () => {
    expect(phoneToE164('076 270 206')).toBe('+38976270206')
    expect(phoneToE164('070123456')).toBe('+38970123456')
    expect(phoneToE164('02 3111 222')).toBe('+38923111222')
    expect(phoneToE164('+389 70 000 000')).toBe('+38970000000')
    expect(phoneToE164('00389 70 123 456')).toBe('+38970123456')
    expect(phoneToE164('38970123456')).toBe('+38970123456')
    expect(phoneToE164('123')).toBeNull()
    expect(phoneToE164('')).toBeNull()
    expect(phoneToE164(null)).toBeNull()
  })

  test('builds tel, Viber, WhatsApp and mailto intents', () => {
    expect(telHref('076 270 206')).toBe('tel:+38976270206')
    expect(telHref('123')).toBeNull()
    expect(telHref('')).toBeNull()
    expect(viberHref('076270206')).toBe('viber://chat?number=%2B38976270206')
    expect(viberHref('not a number')).toBeNull()
    expect(whatsappHref('076270206')).toBe('https://wa.me/38976270206')
    expect(whatsappHref('123')).toBeNull()
    expect(mailtoHref('seller@example.com')).toBe('mailto:seller@example.com')
    expect(mailtoHref('not-an-email')).toBeNull()
  })

  test('keeps social links in stable order and hides private street addresses', () => {
    expect(
      sellerSocialLinks({
        facebook: 'https://facebook.com/shop',
        youtube: null,
        instagram: 'https://instagram.com/shop',
        tiktok: 'https://tiktok.com/@shop',
      }),
    ).toEqual([
      { key: 'facebook', label: 'Facebook', href: 'https://facebook.com/shop' },
      { key: 'instagram', label: 'Instagram', href: 'https://instagram.com/shop' },
      { key: 'tiktok', label: 'TikTok', href: 'https://tiktok.com/@shop' },
    ])
    expect(sellerPublicAddress({ address: 'ул. Тест 1', isCompany: false })).toBeNull()
    expect(sellerPublicAddress({ address: 'ул. Тест 1', isCompany: true })).toBe('ул. Тест 1')
    expect(sellerPublicAddress({ address: '', isCompany: true })).toBeNull()
    expect(sellerLocationLabel({ city: 'Скопје', municipality: 'Чаир' })).toBe('Скопје, Чаир')
    expect(sellerLocationLabel({ city: 'Велес', municipality: 'Велес' })).toBe('Велес')
    expect(sellerLocationLabel({ city: null, municipality: null })).toBeNull()
  })
})
