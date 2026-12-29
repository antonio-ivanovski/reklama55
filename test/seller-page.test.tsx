import { describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'

import { SellerProfilePage } from '#/features/sellers/SellerProfilePage'
import type { SellerAdPreview, SellerProfilePageData } from '#/lib/domain'

function makeSellerAd(id: number, title: string): SellerAdPreview {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 3000, currency: 'MKD', previousAmount: null },
    imageUrl: 'https://reklama5.mk/photos/medium/ad.jpg',
    cityName: 'Велес',
    categoryName: 'Гуми',
    dateLabel: 'Вчера',
    isCompany: false,
  }
}

function makePageData(overrides: Partial<SellerProfilePageData> = {}): SellerProfilePageData {
  return {
    profile: {
      id: 890384,
      name: 'Auto Shop',
      city: 'Велес',
      municipality: 'Чаир',
      address: 'ул. Тест 1',
      description: 'Опис на продавачот',
      slogan: 'Најдобри цени',
      phone: '076270206',
      email: 'shop@example.com',
      website: 'https://shop.example/catalog',
      facebook: 'https://www.facebook.com/shop',
      youtube: null,
      instagram: null,
      tiktok: null,
      logoUrl: null,
      coverUrl: null,
      isVerified: true,
      isPremium: true,
      isCompany: true,
      onViber: true,
      onWhatsapp: true,
      categories: [{ id: 63, title: 'Гуми' }],
      totalAds: 30,
    },
    ads: [makeSellerAd(101, 'Gumi 195/50/15'), makeSellerAd(102, 'Gumi 205/55/16')],
    totalAds: 30,
    nextOffset: 2,
    indexable: false,
    ...overrides,
  }
}

describe('SellerProfilePage', () => {
  test('shows profile details, safe links, intent actions and ads with load more', () => {
    render(<SellerProfilePage locale="mk" data={makePageData()} />)

    expect(screen.getByRole('heading', { level: 1, name: 'Auto Shop' })).toBeTruthy()
    expect(screen.getByText('Верифициран')).toBeTruthy()
    expect(screen.getByText('Premium')).toBeTruthy()
    expect(screen.getByText('Компанија')).toBeTruthy()
    expect(screen.getByText('Велес, Чаир')).toBeTruthy()
    expect(screen.getByText('Најдобри цени')).toBeTruthy()
    expect(screen.getByText('Опис на продавачот')).toBeTruthy()
    expect(screen.getByText('ул. Тест 1')).toBeTruthy()

    const website = screen.getByRole('link', { name: /shop\.example\/catalog/ })
    expect(website.getAttribute('href')).toBe('https://shop.example/catalog')
    expect(website.getAttribute('rel')).toBe('noopener noreferrer nofollow')
    expect(screen.getByRole('link', { name: 'Facebook' }).getAttribute('href')).toBe(
      'https://www.facebook.com/shop',
    )
    expect(screen.getByRole('link', { name: 'Гуми' }).getAttribute('href')).toBe(
      '/mk/search?cat=63',
    )

    expect(screen.getByRole('link', { name: /076270206/ }).getAttribute('href')).toBe(
      'tel:+38976270206',
    )
    expect(screen.getByRole('link', { name: 'Отвори во Viber' }).getAttribute('href')).toBe(
      'viber://chat?number=%2B38976270206',
    )
    expect(screen.getByRole('link', { name: 'Отвори во WhatsApp' }).getAttribute('href')).toBe(
      'https://wa.me/38976270206',
    )
    expect(screen.getByRole('link', { name: 'shop@example.com' }).getAttribute('href')).toBe(
      'mailto:shop@example.com',
    )
    expect(screen.queryByRole('button', { name: 'Прикажи телефон' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Прикажи е-пошта' })).toBeNull()

    expect(screen.getByRole('link', { name: /Gumi 195\/50\/15/ }).getAttribute('href')).toBe(
      '/mk/ad/101',
    )
    expect(screen.getByRole('link', { name: /Gumi 205\/55\/16/ }).getAttribute('href')).toBe(
      '/mk/ad/102',
    )
    expect(screen.getByRole('button', { name: 'Прикажи повеќе огласи' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Назад кон огласи' }).getAttribute('href')).toBe(
      '/mk/search',
    )
  })

  test('hides private street addresses and uses neutral status for private sellers', () => {
    const data = makePageData()
    data.profile = {
      ...data.profile,
      address: 'Private Street 5',
      isCompany: false,
      isVerified: false,
    }
    render(<SellerProfilePage locale="en" data={data} />)
    expect(screen.queryByText('Private Street 5')).toBeNull()
    expect(screen.getByText('Private seller')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Back to listings' }).getAttribute('href')).toBe(
      '/en/search',
    )
  })
})
