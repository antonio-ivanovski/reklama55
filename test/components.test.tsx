import { describe, expect, test } from 'bun:test'

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdGallery } from '#/components/AdGallery'
import { SellerContactCard } from '#/components/SellerContactCard'
import type { AdImageSet, Seller } from '#/lib/domain'

function makeSeller(overrides: Partial<Seller> = {}): Seller {
  return {
    id: 7,
    name: 'Мурат С',
    city: 'Скопје',
    municipality: 'Бутел',
    address: null,
    description: null,
    slogan: null,
    phone: '+389 70 000 000',
    email: null,
    website: null,
    facebook: null,
    youtube: null,
    instagram: null,
    tiktok: null,
    isVerified: true,
    isPremium: false,
    isCompany: false,
    logoUrl: null,
    onViber: false,
    onWhatsapp: false,
    activeAdsCount: 0,
    latestAds: [],
    ...overrides,
  }
}

describe('SellerContactCard', () => {
  test('shows phone number and Viber intent by default without an upstream Viber flag', () => {
    render(
      <SellerContactCard
        locale="mk"
        originalUrl="https://reklama5.mk/AdDetails?ad=1"
        seller={makeSeller()}
      />,
    )

    const phoneLink = screen.getByRole('link', { name: /\+389 70 000 000/ })
    expect(phoneLink.getAttribute('href')).toBe('tel:+38970000000')
    const viberLink = screen.getByRole('link', { name: 'Отвори во Viber' })
    expect(viberLink.getAttribute('href')).toBe('viber://chat?number=%2B38970000000')
    expect(screen.queryByRole('link', { name: 'Отвори во WhatsApp' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Прикажи телефон' })).toBeNull()
  })

  test('shows richer details, safe links and in-card premium ads with intents', () => {
    render(
      <SellerContactCard
        locale="mk"
        originalUrl="https://reklama5.mk/AdDetails?ad=42"
        seller={makeSeller({
          id: 890384,
          name: 'Auto Shop',
          address: 'ул. Тест 1',
          description: 'Продавач на гуми и бандажи со долгогодишно искуство.',
          slogan: 'Најдобри цени',
          phone: '076270206',
          email: 'shop@example.com',
          website: 'https://shop.example/catalog',
          facebook: 'https://www.facebook.com/shop',
          instagram: 'https://www.instagram.com/shop',
          isPremium: true,
          isCompany: true,
          onWhatsapp: true,
          activeAdsCount: 5,
          latestAds: [
            {
              id: 101,
              title: 'Gumi 195/50/15',
              price: { kind: 'fixed', amount: 60, currency: 'EUR', previousAmount: null },
              imageUrl: null,
              cityName: 'Велес',
              categoryName: 'Гуми',
              dateLabel: 'Вчера',
              isCompany: false,
            },
          ],
        })}
      />,
    )

    expect(screen.getByText('Најдобри цени')).toBeTruthy()
    expect(screen.getByText(/Продавач на гуми/)).toBeTruthy()
    expect(screen.getByText('ул. Тест 1')).toBeTruthy()
    const website = screen.getByRole('link', { name: /shop\.example\/catalog/ })
    expect(website.getAttribute('href')).toBe('https://shop.example/catalog')
    expect(website.getAttribute('target')).toBe('_blank')
    expect(website.getAttribute('rel')).toBe('noopener noreferrer nofollow')
    const facebook = screen.getByRole('link', { name: 'Facebook' })
    expect(facebook.getAttribute('href')).toBe('https://www.facebook.com/shop')
    expect(screen.getByRole('link', { name: 'Instagram' }).getAttribute('href')).toBe(
      'https://www.instagram.com/shop',
    )

    expect(screen.getByRole('link', { name: /Gumi 195\/50\/15/ }).getAttribute('href')).toBe(
      '/mk/ad/101',
    )
    expect(
      screen.getByRole('link', { name: /Види ги сите огласи \(5\)/ }).getAttribute('href'),
    ).toBe('/mk/seller/890384')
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
  })

  test('hides private street addresses and premium seller ads for non-premium sellers', () => {
    render(
      <SellerContactCard
        locale="en"
        originalUrl="https://reklama5.mk/AdDetails?ad=1"
        seller={makeSeller({
          address: 'Private Street 5',
          isCompany: false,
          isPremium: false,
          latestAds: [
            {
              id: 101,
              title: 'Should not render',
              price: { kind: 'fixed', amount: 10, currency: 'EUR', previousAmount: null },
              imageUrl: null,
              cityName: null,
              categoryName: null,
              dateLabel: null,
              isCompany: false,
            },
          ],
        })}
      />,
    )
    expect(screen.queryByText('Private Street 5')).toBeNull()
    expect(screen.queryByText('Should not render')).toBeNull()
    expect(screen.queryByRole('link', { name: /View all listings/ })).toBeNull()
  })
})

describe('AdGallery', () => {
  test('moves to the next image and updates the counter', async () => {
    const user = userEvent.setup()
    render(
      <AdGallery
        locale="mk"
        title="Тест оглас"
        images={[
          {
            small: 'https://reklama5.mk/photos/small/a.jpg',
            big: 'https://reklama5.mk/photos/big/a.jpg',
          },
          {
            small: 'https://reklama5.mk/photos/small/b.jpg',
            big: 'https://reklama5.mk/photos/big/b.jpg',
          },
        ]}
      />,
    )

    expect(screen.getByText('1 / 2')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    const slide = screen.getByRole('img', { name: 'Тест оглас — 2' }).querySelector('img')
    expect(slide?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/b.jpg')
    expect(slide?.getAttribute('srcset')).toBeNull()
    expect(slide?.getAttribute('loading')).toBe('eager')
    expect(slide?.getAttribute('fetchpriority')).toBe('high')
  })

  test('opens the full-picture viewer from the detail gallery and keeps the index in sync', async () => {
    const user = userEvent.setup()
    const images: AdImageSet[] = Array.from({ length: 7 }, (_, index) => ({
      small: `https://reklama5.mk/photos/small/p-${index + 1}.jpg`,
      big: `https://reklama5.mk/photos/big/p-${index + 1}.jpg`,
    }))
    render(<AdGallery locale="mk" title="Тест оглас" images={images} />)

    for (let position = 1; position <= 7; position += 1) {
      expect(screen.getByRole('button', { name: `Слика ${position}` })).toBeTruthy()
    }

    await user.click(screen.getByRole('button', { name: /^Отвори галерија/ }))
    const dialog = screen.getByRole('dialog', { name: 'Галерија — Тест оглас' })
    expect(within(dialog).getByText('1 / 7')).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Слика 7' })).toBeTruthy()

    await user.click(within(dialog).getByRole('button', { name: 'Слика 5' }))
    expect(within(dialog).getByText('5 / 7')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Следна слика' }))
    expect(within(dialog).getByText('6 / 7')).toBeTruthy()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(screen.getByText('6 / 7')).toBeTruthy()
    const slide = screen.getByRole('img', { name: 'Тест оглас — 6' }).querySelector('img')
    expect(slide?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/p-6.jpg')
    expect(slide?.getAttribute('srcset')).toBeNull()
  })
})
