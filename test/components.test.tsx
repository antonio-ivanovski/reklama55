import { describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdGallery } from '#/components/AdGallery'
import { SellerContactCard } from '#/components/SellerContactCard'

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
        images={['https://reklama5.mk/photos/big/a.jpg', 'https://reklama5.mk/photos/big/b.jpg']}
      />,
    )

    expect(screen.getByText('1 / 2')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(screen.getByAltText('Тест оглас — 2').getAttribute('src')).toContain('/b.jpg')
  })
})
