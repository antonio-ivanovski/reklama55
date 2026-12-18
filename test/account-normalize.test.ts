import { describe, expect, test } from 'bun:test'

import {
  normalizeAccountUser,
  normalizeAdForEdit,
  normalizeMessagesData,
  normalizeMyAds,
  normalizeSavedSearches,
  normalizeUploadFilename,
} from '#/server/upstream/account-normalize'
import {
  adForEditResponseSchema,
  messagesResponseSchema,
  myAdsResponseSchema,
  savedSearchesResponseSchema,
  userInfoResponseSchema,
} from '#/server/upstream/account-raw'

describe('account normalizers', () => {
  test('sanitizes profile HTML, links and numbers', () => {
    const parsed = userInfoResponseSchema.parse({
      status: true,
      values: [
        {
          userID: '42',
          name: '<b>Ana</b> &amp; Co',
          email: 'ana@example.mk',
          phone: '+389 70 000 000',
          website: 'javascript:alert(1)',
          facebook: 'http://facebook.com/ana',
          instagram: 'https://instagram.com/ana',
          description: '<p>Hello <script>bad()</script>world</p>',
          slogan: '  Best  <i>deals</i> ',
          city: '1',
          opstina: '267',
          latitude: '41.9',
          longitude: 21.43,
          OnViber: 1,
          OnWhatsup: '0',
          isEmailVerified: 1,
          isCompany: 0,
          createdDate: '2026-12-16',
        },
      ],
    })
    const user = normalizeAccountUser(parsed.values[0])
    expect(user).not.toBeNull()
    expect(user?.id).toBe(42)
    expect(user?.name).toBe('Ana & Co')
    expect(user?.website).toBeNull()
    expect(user?.facebook).toBe('https://facebook.com/ana')
    expect(user?.instagram).toBe('https://instagram.com/ana')
    expect(user?.description).not.toContain('<')
    expect(user?.description).toContain('Hello')
    expect(user?.slogan).toBe('Best deals')
    expect(user?.cityId).toBe(1)
    expect(user?.municipalityId).toBe(267)
    expect(user?.onViber).toBe(true)
    expect(user?.onWhatsapp).toBe(false)
    expect(user?.isEmailVerified).toBe(true)
    expect(user?.isVerified).toBeNull()
    expect(user?.canAddItem).toBeNull()
    expect(user?.isCompany).toBe(false)
    expect(normalizeAccountUser(undefined)).toBeNull()
  })

  test('normalizes saved searches and drops invalid ids', () => {
    const parsed = savedSearchesResponseSchema.parse({
      values: [
        { Id: 7, QueryString: 'q=bmw' },
        { id: 8, queryString: 'cat=24' },
        { Id: 7, QueryString: 'duplicate' },
        { Id: 0, QueryString: 'bad' },
      ],
    })
    expect(normalizeSavedSearches(parsed.values)).toEqual([
      { id: 7, queryString: 'q=bmw' },
      { id: 8, queryString: 'cat=24' },
    ])
  })

  test('normalizes message threads, strips HTML and keeps allowlisted attachments', () => {
    const received = messagesResponseSchema.parse({
      values: [
        {
          adTitle: '<b>BMW 320d</b>',
          adUserName: 'Seller',
          adPrice: '100 €',
          dateTime: 'Today',
          haveUnread: 1,
          adInfo: {
            adId: '55',
            adTitle: 'BMW 320d',
            adPrice: '100 €',
            adImage: 'https://evil.example/x.jpg',
            adPublishedDate: '2026-12-15',
            adCity: 'Skopje',
          },
          messages: [
            {
              id: 1,
              contactName: 'Me',
              msgText: '<p>Hello <b>there</b></p>',
              msgDateTime: '10:00',
              conversationId: 'conv-12345678',
              isUnread: 1,
              attachmentsLinks: ['https://reklama5.mk/a.pdf', 'javascript:alert(1)'],
            },
            {
              id: 2,
              contactName: 'Me',
              msgText: 'Second',
              msgDateTime: '10:01',
              conversationId: 'conv-12345678',
            },
          ],
        },
      ],
    })
    const data = normalizeMessagesData(received.values, [], null)
    expect(data.received).toHaveLength(1)
    const conversation = data.received[0]!
    expect(conversation.adTitle).toBe('BMW 320d')
    expect(conversation.adId).toBe(55)
    expect(conversation.adImageUrl).toBeNull()
    expect(conversation.haveUnread).toBe(true)
    expect(conversation.unreadCount).toBe(1)
    expect(conversation.messages[0]?.text).toBe('Hello there')
    expect(conversation.messages[0]?.attachmentLinks).toEqual(['https://reklama5.mk/a.pdf'])
    expect(conversation.messages[1]?.containsAttachments).toBe(false)
    expect(data.counts).toEqual({ received: 1, posted: 0, total: 1 })
    expect(data.posted).toEqual([])
  })

  test('normalizes my-ads stats, currencies and page bounds', () => {
    const parsed = myAdsResponseSchema.parse({
      totalPages: null,
      totalAds: '2',
      values: [
        {
          id: 10,
          title: '<b>Ad</b>',
          price: '1200',
          priceWithoutDiscount: 1500,
          currencyType: 'МКД',
          messagesNumber: 3,
          images: ['a.jpg', 'b.jpg'],
          mainImage: 'https://reklama5.mk/photos/medium/x.jpg',
          isApproved: '1',
          createdDateString: 'Today',
        },
        {
          id: 11,
          title: 'Second',
          price: 10,
          currencyType: 'EUR',
          mainImage: 'https://evil.example/x.jpg',
        },
        { id: 0, title: 'invalid' },
      ],
    })
    const ads = normalizeMyAds(parsed, 0)
    expect(ads.page).toBe(1)
    expect(ads.totalPages).toBe(1)
    expect(ads.totalAds).toBe(2)
    expect(ads.items).toHaveLength(2)
    expect(ads.items[0]).toMatchObject({
      id: 10,
      title: 'Ad',
      price: 1200,
      currency: 'MKD',
      imageCount: 2,
      isApproved: true,
      messagesNumber: 3,
    })
    expect(ads.items[0]?.mainImageUrl).toContain('reklama5.mk')
    expect(ads.items[1]).toMatchObject({ id: 11, currency: 'EUR', imageCount: 1 })
    expect(ads.items[1]?.mainImageUrl).toBeNull()
  })

  test('normalizes ad edit prefill and uploaded filenames', () => {
    const parsed = adForEditResponseSchema.parse({
      values: [
        {
          id: '5929523',
          categoryId: '24',
          adTitle: '<b>Car</b>',
          adDescription: '<p>Nice car</p>',
          adPrice: '1500',
          adCurrency: '0',
          adType: '1',
          adCity: '1',
          opstina: '0',
          lat: '41.99',
          lng: '21.43',
          adProperties: [
            { propertyId: '31', title: 'Марка', value: '77' },
            { propertyId: 32, title: 'Модел', value: 'bad-value' },
          ],
          filelist: [
            '//reklama5.mk/photos/small/aaaa1111-1111-1111-1111-111111111111.jpg',
            '//evil.example/photos/small/bbbb2222-2222-2222-2222-222222222222.jpg',
          ],
          headfile: 'bbbb2222-2222-2222-2222-222222222222.jpg',
          isNew: '0',
          isTrade: '0',
          isSuggestPrice: '0',
          showDDV: '0',
          cargoReady: '0',
        },
      ],
    })
    const edit = normalizeAdForEdit(parsed.values[0]!)
    expect(edit).not.toBeNull()
    expect(edit?.categoryId).toBe(24)
    expect(edit?.values.adTitle).toBe('Car')
    expect(edit?.values.adCurrency).toBe('MKD')
    expect(edit?.values.adType).toBe('buy')
    expect(edit?.values.opstina).toBeNull()
    expect(edit?.values.properties).toEqual({ f31: '77' })
    expect(edit?.images).toHaveLength(1)
    expect(edit?.images[0]?.name).toBe('aaaa1111-1111-1111-1111-111111111111.jpg')
    expect(edit?.images[0]?.existing).toBe(true)
    expect(edit?.headfile).toBe('aaaa1111-1111-1111-1111-111111111111.jpg')

    expect(normalizeUploadFilename('  abcdef12-3456-7890-abcd-ef1234567890.jpg \n')).toBe(
      'abcdef12-3456-7890-abcd-ef1234567890.jpg',
    )
    expect(normalizeUploadFilename('<html>error</html>')).toBeNull()
    expect(normalizeUploadFilename('short.jpg')).toBeNull()
  })
})
