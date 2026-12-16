import { z } from 'zod'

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

const boolLike = z
  .union([z.boolean(), z.number(), z.string()])
  .nullish()
  .transform((value) => value === true || value === 1 || value === '1' || value === 'true')

const stringList = z
  .array(z.string())
  .nullish()
  .transform((value) => value ?? [])

const baseEnvelope = {
  status: z.boolean().nullish(),
  errorCode: numberLike,
  message: stringLike,
}

export const adRowSchema = z.object({
  id: intLike,
  title: stringLike,
  price: stringLike,
  currency: stringLike,
  mainImage: stringLike,
  images: stringList,
  multipleImages: boolLike,
  date: stringLike,
  time: stringLike,
  createdDate: stringLike,
  categoryId: intLike,
  cityId: intLike,
  priceWithoutDiscount: stringLike,
  isCompany: boolLike,
  isTopAd: boolLike,
  isHighLight: boolLike,
  isNew: boolLike,
  isUrgent: boolLike,
  isSuggestPrice: boolLike,
  showAsTopAd: boolLike,
  showAsPremiumAd: boolLike,
  showPremiumAdStar: boolLike,
  topAdDate: stringLike,
  hightlightDate: stringLike,
  discountDate: stringLike,
  subTitle: stringLike,
  brand: stringLike,
  model: stringLike,
  youtubeUrl: stringLike,
  videoId: stringLike,
  videoUrl: stringLike,
})

export const searchResponseSchema = z.object({
  ...baseEnvelope,
  totalAds: numberLike,
  totalPages: numberLike,
  values: z
    .array(adRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const propertyRowSchema = z.object({
  propertyId: intLike,
  title: stringLike,
  value: stringLike,
  valueDesc: stringLike,
})

export const sellerAdRowSchema = z.object({
  adId: intLike,
  date: stringLike,
  time: stringLike,
  mainImage: stringLike,
  images: stringList,
  multipleImages: boolLike,
  adTitle: stringLike,
  price: stringLike,
  isCompany: boolLike,
  city: stringLike,
  category: stringLike,
})

export const sellerRowSchema = z.object({
  userId: intLike,
  userName: stringLike,
  city: stringLike,
  opstina: stringLike,
  address: stringLike,
  phone: stringLike,
  email: stringLike,
  website: stringLike,
  facebook: stringLike,
  youtube: stringLike,
  instagram: stringLike,
  tikTok: stringLike,
  slogan: stringLike,
  description: stringLike,
  isVerified: boolLike,
  isPremium: boolLike,
  userLogo: stringLike,
  isCompany: boolLike,
  OnViber: boolLike,
  OnWhatsup: boolLike,
  premiumAdsCount: numberLike,
  latestAds: z
    .array(sellerAdRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const sellerProfileCategorySchema = z.object({
  id: intLike,
  parentId: intLike,
  title: stringLike,
  rank: numberLike,
  hasChilds: boolLike,
  level: numberLike,
})

export const sellerProfileResponseSchema = z.object({
  ...baseEnvelope,
  id: intLike,
  name: stringLike,
  address: stringLike,
  city: stringLike,
  description: stringLike,
  facebookPage: stringLike,
  phone: stringLike,
  website: stringLike,
  email: stringLike,
  coverPicture: stringLike,
  profilePicture: stringLike,
  categories: z
    .array(sellerProfileCategorySchema)
    .nullish()
    .transform((value) => value ?? []),
  totalAds: numberLike,
  values: z
    .array(sellerAdRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const adDetailRowSchema = z.object({
  adId: intLike,
  createdDate: stringLike,
  title: stringLike,
  latitude: numberLike,
  longitude: numberLike,
  price: stringLike,
  cityId: intLike,
  fullCityText: stringLike,
  priceWithoutDiscount: stringLike,
  fullCategoryName: stringLike,
  description: stringLike,
  mainImage: stringLike,
  adType: stringLike,
  largeImageList: stringList,
  smallImageList: stringList,
  currencyType: stringLike,
  discountDate: stringLike,
  youtubeUrl: stringLike,
  adProperties: z
    .array(propertyRowSchema)
    .nullish()
    .transform((value) => value ?? []),
  suggestPrice: boolLike,
  isFixedPrice: boolLike,
  isNewAd: boolLike,
  isNewProduct: boolLike,
  isTradable: boolLike,
  cargoReady: boolLike,
  showDDV: boolLike,
  videoId: stringLike,
  videoUrl: stringLike,
})

export const adDetailResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(adDetailRowSchema)
    .nullish()
    .transform((value) => value ?? []),
  userDetails: z
    .array(sellerRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const homeAdsResponseSchema = z.object({
  ...baseEnvelope,
  totalAds: numberLike,
  totalPages: numberLike,
  values: z
    .array(adRowSchema)
    .nullish()
    .transform((value) => value ?? []),
})

export const totalCountResponseSchema = z.object({
  ...baseEnvelope,
  value: stringLike,
})

export const categoriesResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        id: intLike,
        parentId: intLike,
        title: stringLike,
        rank: numberLike,
        hasChilds: boolLike,
        level: numberLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const citiesResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(
      z.object({
        id: intLike,
        name: stringLike,
        latitude: numberLike,
        longitude: numberLike,
        parentId: intLike,
        hasChilds: boolLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const searchPropertySchema = z.object({
  id: intLike,
  controlID: stringLike,
  categoryId: intLike,
  title: stringLike,
  searchControlType: numberLike,
  multiple: boolLike,
  rank: numberLike,
  items: z
    .array(
      z.object({
        id: intLike,
        propertyId: intLike,
        title: stringLike,
        value: stringLike,
        rank: numberLike,
        parentId: intLike,
        isToList: boolLike,
      }),
    )
    .nullish()
    .transform((value) => value ?? []),
})

export const searchPropertiesResponseSchema = z.object({
  ...baseEnvelope,
  values: z
    .array(searchPropertySchema)
    .nullish()
    .transform((value) => value ?? []),
})

export type RawAdRow = z.infer<typeof adRowSchema>
export type RawAdDetailRow = z.infer<typeof adDetailRowSchema>
export type RawSellerAdRow = z.infer<typeof sellerAdRowSchema>
export type RawSellerRow = z.infer<typeof sellerRowSchema>
export type RawSellerProfileResponse = z.infer<typeof sellerProfileResponseSchema>
export type RawSearchResponse = z.infer<typeof searchResponseSchema>
export type RawAdDetailResponse = z.infer<typeof adDetailResponseSchema>
export type RawHomeAdsResponse = z.infer<typeof homeAdsResponseSchema>
export type RawCategoriesResponse = z.infer<typeof categoriesResponseSchema>
export type RawCitiesResponse = z.infer<typeof citiesResponseSchema>
export type RawSearchPropertiesResponse = z.infer<typeof searchPropertiesResponseSchema>
