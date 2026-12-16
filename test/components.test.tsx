import { describe, expect, test } from 'bun:test'

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdGallery } from '#/components/AdGallery'
import { SellerContactCard } from '#/components/SellerContactCard'
import type { AdImageSet } from '#/lib/domain'

describe('SellerContactCard', () => {
  test('reveals phone number on click', async () => {
    const user = userEvent.setup()
    render(
      <SellerContactCard
        locale="mk"
        originalUrl="https://reklama5.mk/AdDetails?ad=1"
        seller={{
          id: 7,
          name: 'Murat S',
          city: 'Скопје',
          municipality: 'Бутел',
          phone: '+389 70 000 000',
          email: null,
          website: null,
          isVerified: true,
          isPremium: false,
          isCompany: false,
          logoUrl: null,
        }}
      />,
    )

    expect(screen.queryByRole('link', { name: /\+389 70 000 000/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Прикажи телефон' }))
    const phoneLink = screen.getByRole('link', { name: /\+389 70 000 000/ })
    expect(phoneLink.getAttribute('href')).toBe('tel:+38970000000')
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
    const slide = screen.getByAltText('Тест оглас — 2')
    expect(slide.getAttribute('src')).toContain('/medium/b.jpg')
    expect(slide.getAttribute('srcset')).toContain('/small/b.jpg')
    expect(slide.getAttribute('srcset')).toContain('/medium/b.jpg')
    expect(slide.getAttribute('srcset')).toContain('/big/b.jpg')
    expect(slide.getAttribute('loading')).toBe('eager')
    expect(slide.getAttribute('fetchpriority')).toBe('high')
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
    const slide = screen.getByAltText('Тест оглас — 6')
    expect(slide.getAttribute('src')).toContain('/medium/p-6.jpg')
    expect(slide.getAttribute('srcset')).toContain('/big/p-6.jpg')
  })
})
