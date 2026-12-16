import type { AccountUser } from '#/lib/account'

/** Editable profile fields as strings/booleans, matching form control values. */
export interface ProfileFormValues {
  name: string
  displayName: string
  phone: string
  address: string
  zipCode: string
  website: string
  description: string
  slogan: string
  facebook: string
  instagram: string
  youtube: string
  tikTok: string
  isCompany: boolean
  onViber: boolean
  onWhatsapp: boolean
  cityId: string
  municipalityId: string
}

export function profileFormFromUser(user: AccountUser): ProfileFormValues {
  return {
    name: user.name,
    displayName: user.displayName,
    phone: user.phone,
    address: user.address,
    zipCode: user.zipCode,
    website: user.website ?? '',
    description: user.description,
    slogan: user.slogan,
    facebook: user.facebook ?? '',
    instagram: user.instagram ?? '',
    youtube: user.youtube ?? '',
    tikTok: user.tikTok ?? '',
    isCompany: user.isCompany,
    onViber: user.onViber,
    onWhatsapp: user.onWhatsapp,
    cityId: user.cityId != null ? String(user.cityId) : '',
    municipalityId: user.municipalityId != null ? String(user.municipalityId) : '',
  }
}

export function profileFormsEqual(a: ProfileFormValues, b: ProfileFormValues): boolean {
  return (
    a.name === b.name &&
    a.displayName === b.displayName &&
    a.phone === b.phone &&
    a.address === b.address &&
    a.zipCode === b.zipCode &&
    a.website === b.website &&
    a.description === b.description &&
    a.slogan === b.slogan &&
    a.facebook === b.facebook &&
    a.instagram === b.instagram &&
    a.youtube === b.youtube &&
    a.tikTok === b.tikTok &&
    a.isCompany === b.isCompany &&
    a.onViber === b.onViber &&
    a.onWhatsapp === b.onWhatsapp &&
    a.cityId === b.cityId &&
    a.municipalityId === b.municipalityId
  )
}
