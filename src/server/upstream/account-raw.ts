import { z } from 'zod'

import { adRowSchema } from './raw'

const numberLike = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((value) => {
    if (value == null || value === '') return null
    const parsed = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(parsed) ? parsed : null
  })

const intLike = numberLike.transform((value) => (value == null ? null : Math.trunc(value)))

const stringLike = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value == null ? null : String(value)))

const nullableStringLike = z
  .union([z.string(), z.number(), z.null()])
  .nullish()
  .transform((value) => (value == null ? null : String(value)))

// Missing or unfamiliar eligibility flags are not an explicit denial.
const eligibilityFlag = z
  .union([z.boolean(), z.number(), z.string()])
  .nullish()
  .transform((value) => {
    if (value === true || value === 1 || value === '1' || value === 'true') return true
    if (value === false || value === 0 || value === '0' || value === 'false') return false
    return null
  })

const boolLike = eligibilityFlag.transform((value) => value === true)

const stringList = z
  .array(z.string())
  .nullish()
  .transform((value) => value ?? [])

const baseEnvelope = {
  status: z.boolean().nullish(),
  errorCode: numberLike,
  message: stringLike,
}

export const accountUserSchema = z.object({
  userID: intLike,
  id: intLike,
  isCompany: boolLike,
  name: stringLike,
  displayName: stringLike,
  description: stringLike,
  categoryId: intLike,
  phone: stringLike,
  email: stringLike,
  address: stringLike,
  zipCode: stringLike,
  website: stringLike,
  facebook: nullableStringLike,
  instagram: nullableStringLike,
  tikTok: nullableStringLike,
  youtube: nullableStringLike,
  slogan: stringLike,
  profilePicture: stringLike,
  coverPicture: stringLike,
  images: stringList,
  city: intLike,
  opstina: intLike,
  latitude: numberLike,
  longitude: numberLike,
  isPremium: boolLike,
  premiumUntil: stringLike,
  isVerified: eligibilityFlag,
  certificate: stringLike,
  verifiedMessage: stringLike,
  isEmailVerified: boolLike,
  isEnabled: boolLike,
  createdDate: stringLike,
  updatedDate: stringLike,
  lastLoginDate: stringLike,
  isRenew: boolLike,
  canAddItem: eligibilityFlag,
  OnViber: boolLike,
  OnWhatsup: boolLike,
})

const userInfoList = z
  .array(accountUserSchema)
  .nullish()
  .transform((value) => value ?? [])

export const loginResponseSchema = z.object({
  ...baseEnvelope,
  token: stringLike,
  userId: intLike,
  values: userInfoList,
})

export const userInfoResponseSchema = z.object({
  ...baseEnvelope,
  values: userInfoList,
})

export const simpleEnvelopeSchema = z.object({
  ...baseEnvelope,
})

export const savedAdsResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(adRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const savedSearchesResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        Id: intLike,
        id: intLike,
        QueryString: stringLike,
        queryString: stringLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const messageRowSchema = z.object({
  id: intLike,
  contactName: stringLike,
  contactPhone: stringLike,
  msgDateTime: stringLike,
  suggestPriceText: stringLike,
  msgText: stringLike,
  isSuggestPriceMsg: boolLike,
  msgOwner: boolLike,
  containsAttachments: boolLike,
  attachmentsLinks: stringList,
  conversationId: stringLike,
  isUnread: boolLike,
})

export const conversationRowSchema = z.object({
  adTitle: stringLike,
  adUserName: stringLike,
  adPrice: stringLike,
  dateTime: stringLike,
  msgText: stringLike,
  haveUnread: boolLike,
  messages: z
    .array(messageRowSchema)
    .nullish()
    .transform((value) => value ?? []),
  adInfo: z
    .object({
      adImage: stringLike,
      adId: intLike,
      adTitle: stringLike,
      adPrice: stringLike,
      adPublishedDate: stringLike,
      adCity: stringLike,
    })
    .nullish()
    .transform((value) => value ?? null),
})

export const messagesResponseSchema = z.object({
  ...baseEnvelope,
  haveNewMessage: boolLike,
  newMessageCount: intLike,
  values: z
    .array(conversationRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const messageCountResponseSchema = z.object({
  ...baseEnvelope,
  newMessagesForUser: intLike,
  newPostedMessages: intLike,
  totalNewMessages: intLike,
})

export const myAdRowSchema = z.object({
  id: intLike,
  title: stringLike,
  price: numberLike,
  priceWithoutDiscount: numberLike,
  showPriceDropIcon: boolLike,
  showMessageIcon: boolLike,
  showStatisticIcon: boolLike,
  messagesNumber: intLike,
  mainImage: stringLike,
  images: stringList,
  currencyType: stringLike,
  createdDateString: stringLike,
  isApproved: boolLike,
})

export const myAdsResponseSchema = z.object({
  ...baseEnvelope,
  totalPages: intLike,
  totalAds: intLike,
  values: z
    .array(myAdRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const statsWidgetResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        total: stringLike,
        spendToday: stringLike,
        spendThisMonth: stringLike,
        bonus: stringLike,
        renewedToday: intLike,
        renewedThisWeek: intLike,
        renewedThisMonth: intLike,
        renewedLeft: intLike,
        activeAds: intLike,
        addedAds: intLike,
        addedAdsThisYear: intLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const placeAdFormResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        id: intLike,
        controlID: stringLike,
        title: stringLike,
        searchControlType: intLike,
        isNumber: boolLike,
        multiple: boolLike,
        rank: intLike,
        items: z
          .array(
            z.object({
              id: intLike,
              title: stringLike,
              value: stringLike,
              parentId: intLike,
              rank: intLike,
            }),
          )
          .nullish()
          .transform((value) => value ?? []),
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const adForEditResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        id: intLike,
        adType: intLike,
        isTrade: boolLike,
        isNew: boolLike,
        adProperties: z
          .array(
            z.object({
              propertyId: intLike,
              title: stringLike,
              value: stringLike,
              valueDesc: stringLike,
            }),
          )
          .nullish()
          .transform((value) => value ?? []),
        adTitle: stringLike,
        adDescription: stringLike,
        adPrice: nullableStringLike,
        adCurrency: intLike,
        isFixedPrice: boolLike,
        isSuggestPrice: boolLike,
        adYoutubeLink: stringLike,
        videoId: stringLike,
        videoUrl: stringLike,
        filelist: stringList,
        headfile: stringLike,
        adCity: intLike,
        opstina: intLike,
        lat: numberLike,
        lng: numberLike,
        categoryId: intLike,
        cargoReady: boolLike,
        showDDV: boolLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const addUpdateAdResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        adId: intLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export type RawAccountUser = z.infer<typeof accountUserSchema>
export type RawSavedSearchRow = z.infer<typeof savedSearchesResponseSchema>['values'][number]
export type RawMessageRow = z.infer<typeof messageRowSchema>
export type RawConversationRow = z.infer<typeof conversationRowSchema>
export type RawMyAdRow = z.infer<typeof myAdRowSchema>
export type RawPlaceAdFormControl = z.infer<typeof placeAdFormResponseSchema>['values'][number]
export type RawPlaceAdFormItem = RawPlaceAdFormControl['items'][number]
export type RawAdForEdit = z.infer<typeof adForEditResponseSchema>['values'][number]
