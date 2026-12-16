import {
  BadgeCheck,
  Building2,
  CircleAlert,
  ExternalLink,
  KeyRound,
  MailCheck,
  MapPin,
  Save,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'

import {
  ACCOUNT_PASSWORD_MIN,
  accountErrorMessage,
  profileCopy,
  type AccountUser,
} from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { rootCities } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'

import {
  FormBanner,
  FormField,
  accountInputClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
  accountTextareaClass,
} from './AccountUi'
import {
  useChangePasswordMutation,
  useResendVerificationMutation,
  useUpdateProfileMutation,
} from './use-account'

function Toggle({
  id,
  checked,
  onChange,
  label,
}: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <label
      htmlFor={id}
      className="border-line bg-surface hover:border-ink flex cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-sm font-bold transition-colors"
    >
      <span>{label}</span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-cobalt size-5"
      />
    </label>
  )
}

export function ProfilePanel({
  locale,
  taxonomy,
  user,
}: {
  locale: Locale
  taxonomy: Taxonomy
  user: AccountUser
}) {
  const mk = locale === 'mk'
  const copy = profileCopy(locale)
  const updateMutation = useUpdateProfileMutation()
  const passwordMutation = useChangePasswordMutation()
  const resendMutation = useResendVerificationMutation()

  const [name, setName] = useState(user.name)
  const [displayName, setDisplayName] = useState(user.displayName)
  const [phone, setPhone] = useState(user.phone)
  const [address, setAddress] = useState(user.address)
  const [zipCode, setZipCode] = useState(user.zipCode)
  const [website, setWebsite] = useState(user.website ?? '')
  const [description, setDescription] = useState(user.description)
  const [slogan, setSlogan] = useState(user.slogan)
  const [facebook, setFacebook] = useState(user.facebook ?? '')
  const [instagram, setInstagram] = useState(user.instagram ?? '')
  const [youtube, setYoutube] = useState(user.youtube ?? '')
  const [tikTok, setTikTok] = useState(user.tikTok ?? '')
  const [isCompany, setIsCompany] = useState(user.isCompany)
  const [onViber, setOnViber] = useState(user.onViber)
  const [onWhatsapp, setOnWhatsapp] = useState(user.onWhatsapp)
  const [cityId, setCityId] = useState(user.cityId != null ? String(user.cityId) : '')
  const [municipalityId, setMunicipalityId] = useState(
    user.municipalityId != null ? String(user.municipalityId) : '',
  )
  const [profileError, setProfileError] = useState('')
  const [profileNotice, setProfileNotice] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [reNewPassword, setReNewPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')

  const [resendNotice, setResendNotice] = useState('')
  const [resendError, setResendError] = useState('')

  const cities = rootCities(taxonomy)
  const municipalities = taxonomy.cities.filter(
    (city) => city.parentId != null && String(city.parentId) === cityId,
  )

  function applyUserToForm(next: AccountUser) {
    setName(next.name)
    setDisplayName(next.displayName)
    setPhone(next.phone)
    setAddress(next.address)
    setZipCode(next.zipCode)
    setWebsite(next.website ?? '')
    setDescription(next.description)
    setSlogan(next.slogan)
    setFacebook(next.facebook ?? '')
    setInstagram(next.instagram ?? '')
    setYoutube(next.youtube ?? '')
    setTikTok(next.tikTok ?? '')
    setIsCompany(next.isCompany)
    setOnViber(next.onViber)
    setOnWhatsapp(next.onWhatsapp)
    setCityId(next.cityId != null ? String(next.cityId) : '')
    setMunicipalityId(next.municipalityId != null ? String(next.municipalityId) : '')
  }

  function handleCityChange(nextCity: string) {
    setCityId(nextCity)
    setMunicipalityId('')
  }

  function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (updateMutation.isPending) return
    const errors: Record<string, string> = {}
    if (name.trim().length < 1) {
      errors.name = mk ? 'Внеси го твоето име.' : 'Enter your name.'
    }
    const websiteTrim = website.trim()
    if (websiteTrim) {
      try {
        const url = new URL(websiteTrim)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
          errors.website = mk ? 'Внеси http(s) адреса.' : 'Enter an http(s) URL.'
        }
      } catch {
        errors.website = mk ? 'Внеси валидна адреса.' : 'Enter a valid URL.'
      }
    }
    for (const [key, value] of [
      ['facebook', facebook],
      ['instagram', instagram],
      ['youtube', youtube],
      ['tikTok', tikTok],
    ] as const) {
      const trimmed = value.trim()
      if (!trimmed) continue
      try {
        const url = new URL(trimmed)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') {
          errors[key] = mk ? 'Внеси http(s) адреса.' : 'Enter an http(s) URL.'
        }
      } catch {
        errors[key] = mk
          ? 'Внеси целосна http(s) адреса или остави празно.'
          : 'Enter a full http(s) URL or leave empty.'
      }
    }
    setFieldErrors(errors)
    setProfileError('')
    setProfileNotice('')
    if (Object.keys(errors).length > 0) return

    const selectedCity = taxonomy.cities.find((city) => String(city.id) === cityId) ?? null
    const selectedMunicipality =
      taxonomy.cities.find((city) => String(city.id) === municipalityId) ?? null
    const coords = selectedMunicipality ?? selectedCity
    updateMutation.mutate(
      {
        name: name.trim(),
        displayName: displayName.trim(),
        description: description.trim(),
        phone: phone.trim(),
        address: address.trim(),
        zipCode: zipCode.trim(),
        website: websiteTrim,
        facebook: facebook.trim(),
        instagram: instagram.trim(),
        youtube: youtube.trim(),
        tikTok: tikTok.trim(),
        slogan: slogan.trim(),
        isCompany,
        onViber,
        onWhatsapp,
        cityId: cityId ? Number(cityId) : null,
        municipalityId: municipalityId ? Number(municipalityId) : null,
        latitude: coords?.latitude ?? user.latitude ?? undefined,
        longitude: coords?.longitude ?? user.longitude ?? undefined,
      },
      {
        onSuccess: (data) => {
          applyUserToForm(data.user)
          setProfileNotice(copy.saved)
        },
        onError: (error) => setProfileError(accountErrorMessage(accountErrorCode(error), locale)),
      },
    )
  }

  function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (passwordMutation.isPending) return
    const errors: Record<string, string> = {}
    if (!oldPassword) {
      errors.oldPassword = mk ? 'Внеси ја тековната лозинка.' : 'Enter your current password.'
    }
    if (newPassword.length < ACCOUNT_PASSWORD_MIN) {
      errors.newPassword = mk
        ? `Најмалку ${ACCOUNT_PASSWORD_MIN} знаци.`
        : `At least ${ACCOUNT_PASSWORD_MIN} characters.`
    } else if (newPassword !== reNewPassword) {
      errors.reNewPassword = mk ? 'Лозинките не се совпаѓаат.' : 'Passwords do not match.'
    }
    setFieldErrors((current) => ({ ...current, ...errors }))
    setPasswordError('')
    setPasswordNotice('')
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    setFieldErrors({})
    passwordMutation.mutate(
      { oldPassword, newPassword, reNewPassword },
      {
        onSuccess: () => {
          setOldPassword('')
          setNewPassword('')
          setReNewPassword('')
          setPasswordNotice(mk ? 'Лозинката е променета.' : 'Password changed.')
        },
        onError: (error) => setPasswordError(accountErrorMessage(accountErrorCode(error), locale)),
      },
    )
  }

  function handleResend() {
    if (resendMutation.isPending) return
    setResendNotice('')
    setResendError('')
    resendMutation.mutate(user.email, {
      onSuccess: () =>
        setResendNotice(mk ? 'Пораката за верификација е испратена.' : 'Verification email sent.'),
      onError: (error) => setResendError(accountErrorMessage(accountErrorCode(error), locale)),
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="border-ink bg-surface shadow-card rounded-[24px] border-2 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="border-ink bg-butter grid size-11 place-items-center rounded-2xl border-2">
              <UserRound aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="font-display text-xl font-extrabold tracking-[-0.03em]">
                {copy.editHeading}
              </h2>
              <p className="text-muted text-xs font-semibold">{copy.subtitle}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold',
                user.isVerified
                  ? 'border-success/35 bg-mintblock/65 text-ink'
                  : 'border-ink/15 bg-canvas text-ink/75',
              )}
            >
              <BadgeCheck
                aria-hidden="true"
                className={cn('size-3.5', user.isVerified && 'text-success')}
              />
              {user.isVerified ? copy.verified : copy.unverified}
            </span>
            {user.isPremium && (
              <span className="border-ink bg-butter inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold">
                {copy.premium}
              </span>
            )}
          </div>
        </div>

        {user.verifiedMessage && (
          <p className="border-ink/15 bg-canvas/60 text-ink/80 mt-4 rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed font-semibold">
            {user.verifiedMessage}
          </p>
        )}

        {!user.isEmailVerified && (
          <div className="border-cobalt/25 bg-skyblock/40 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5">
            <p className="text-xs leading-relaxed font-semibold">
              {mk
                ? 'Е-поштата сè уште не е верифицирана. Побарај нова порака за верификација.'
                : 'Your email is not verified yet. Request a new verification email.'}
            </p>
            <button
              type="button"
              onClick={handleResend}
              disabled={resendMutation.isPending}
              className={cn(accountSecondaryButtonClass, 'h-9 px-3.5 text-xs')}
            >
              <MailCheck aria-hidden="true" className="size-3.5" />
              {resendMutation.isPending
                ? mk
                  ? 'Се испраќа…'
                  : 'Sending…'
                : mk
                  ? 'Испрати верификација'
                  : 'Send verification'}
            </button>
          </div>
        )}
        {resendNotice && (
          <FormBanner tone="success" className="mt-3">
            {resendNotice}
          </FormBanner>
        )}
        {resendError && (
          <FormBanner tone="error" className="mt-3">
            {resendError}
          </FormBanner>
        )}

        <form onSubmit={handleProfileSubmit} noValidate className="mt-5 flex flex-col gap-4">
          {profileNotice && <FormBanner tone="success">{profileNotice}</FormBanner>}
          {profileError && <FormBanner tone="error">{profileError}</FormBanner>}
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="profile-name" label={copy.name} error={fieldErrors.name} required>
              <input
                id="profile-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                maxLength={120}
                className={accountInputClass}
              />
            </FormField>
            <FormField
              id="profile-display"
              label={copy.displayName}
              error={fieldErrors.displayName}
            >
              <input
                id="profile-display"
                type="text"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={120}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-email" label={copy.email}>
              <input
                id="profile-email"
                type="email"
                value={user.email}
                disabled
                readOnly
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-phone" label={copy.phone}>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                autoComplete="tel"
                maxLength={60}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-city" label={copy.city}>
              <select
                id="profile-city"
                value={cityId}
                onChange={(event) => handleCityChange(event.target.value)}
                className={accountInputClass}
              >
                <option value="">{mk ? 'Без град' : 'No city'}</option>
                {cities.map((city) => (
                  <option key={city.id} value={city.id}>
                    {city.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="profile-municipality" label={copy.municipality}>
              <select
                id="profile-municipality"
                value={municipalityId}
                onChange={(event) => setMunicipalityId(event.target.value)}
                disabled={!cityId || municipalities.length === 0}
                className={accountInputClass}
              >
                <option value="">{mk ? 'Избери општина' : 'Choose a municipality'}</option>
                {municipalities.map((municipality) => (
                  <option key={municipality.id} value={municipality.id}>
                    {municipality.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="profile-address" label={copy.address}>
              <input
                id="profile-address"
                type="text"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                autoComplete="street-address"
                maxLength={200}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-zip" label={copy.zipCode}>
              <input
                id="profile-zip"
                type="text"
                value={zipCode}
                onChange={(event) => setZipCode(event.target.value)}
                autoComplete="postal-code"
                maxLength={20}
                className={accountInputClass}
              />
            </FormField>
            <FormField
              id="profile-website"
              label={copy.website}
              error={fieldErrors.website}
              className="sm:col-span-2"
            >
              <input
                id="profile-website"
                type="url"
                value={website}
                onChange={(event) => setWebsite(event.target.value)}
                placeholder="https://"
                inputMode="url"
                maxLength={300}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-slogan" label={copy.slogan} className="sm:col-span-2">
              <input
                id="profile-slogan"
                type="text"
                value={slogan}
                onChange={(event) => setSlogan(event.target.value)}
                maxLength={200}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-description" label={copy.description} className="sm:col-span-2">
              <textarea
                id="profile-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={4}
                maxLength={1500}
                className={accountTextareaClass}
              />
            </FormField>
            <FormField id="profile-facebook" label={copy.facebook} error={fieldErrors.facebook}>
              <input
                id="profile-facebook"
                type="url"
                value={facebook}
                onChange={(event) => setFacebook(event.target.value)}
                placeholder="https://facebook.com/…"
                inputMode="url"
                maxLength={300}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-instagram" label={copy.instagram} error={fieldErrors.instagram}>
              <input
                id="profile-instagram"
                type="url"
                value={instagram}
                onChange={(event) => setInstagram(event.target.value)}
                placeholder="https://instagram.com/…"
                inputMode="url"
                maxLength={120}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-youtube" label={copy.youtube} error={fieldErrors.youtube}>
              <input
                id="profile-youtube"
                type="url"
                value={youtube}
                onChange={(event) => setYoutube(event.target.value)}
                placeholder="https://youtube.com/…"
                inputMode="url"
                maxLength={300}
                className={accountInputClass}
              />
            </FormField>
            <FormField id="profile-tiktok" label={copy.tikTok} error={fieldErrors.tikTok}>
              <input
                id="profile-tiktok"
                type="url"
                value={tikTok}
                onChange={(event) => setTikTok(event.target.value)}
                placeholder="https://tiktok.com/…"
                inputMode="url"
                maxLength={120}
                className={accountInputClass}
              />
            </FormField>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <Toggle
              id="profile-company"
              checked={isCompany}
              onChange={setIsCompany}
              label={copy.company}
            />
            <Toggle
              id="profile-viber"
              checked={onViber}
              onChange={setOnViber}
              label={mk ? 'Достапен на Viber' : 'Available on Viber'}
            />
            <Toggle
              id="profile-whatsapp"
              checked={onWhatsapp}
              onChange={setOnWhatsapp}
              label={mk ? 'Достапен на WhatsApp' : 'Available on WhatsApp'}
            />
          </div>

          <p className="text-muted flex items-start gap-2 text-xs leading-relaxed font-semibold">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {mk
              ? 'Reklama5 ги зачувува старите вредности кога опционално поле се испраќа празно, па празнењето на поле не ја брише содржината кај нив.'
              : 'Reklama5 keeps existing values when an optional field is sent empty, so clearing an optional field does not erase it upstream.'}
          </p>

          <button
            type="submit"
            disabled={updateMutation.isPending}
            className={cn(accountPrimaryButtonClass, 'self-start')}
          >
            <Save aria-hidden="true" className="size-4" />
            {updateMutation.isPending ? copy.saving : copy.save}
          </button>
        </form>
      </section>

      <section className="border-ink/15 bg-surface shadow-card rounded-[24px] border p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="border-ink bg-skyblock/60 grid size-11 place-items-center rounded-2xl border-2">
            <KeyRound aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 className="font-display text-xl font-extrabold tracking-[-0.03em]">
              {copy.changePassword}
            </h2>
            <p className="text-muted text-xs font-semibold">
              {mk
                ? 'Промената се извршува кај Reklama5; новата лозинка не се чува овде.'
                : 'The change is applied on Reklama5; the new password is not stored here.'}
            </p>
          </div>
        </div>
        <form onSubmit={handlePasswordSubmit} noValidate className="mt-4 flex flex-col gap-4">
          {passwordNotice && <FormBanner tone="success">{passwordNotice}</FormBanner>}
          {passwordError && <FormBanner tone="error">{passwordError}</FormBanner>}
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              id="password-old"
              label={mk ? 'Тековна лозинка' : 'Current password'}
              error={fieldErrors.oldPassword}
              required
            >
              <input
                id="password-old"
                type="password"
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
                autoComplete="current-password"
                className={accountInputClass}
              />
            </FormField>
            <FormField
              id="password-new"
              label={mk ? 'Нова лозинка' : 'New password'}
              error={fieldErrors.newPassword}
              required
            >
              <input
                id="password-new"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                className={accountInputClass}
              />
            </FormField>
            <FormField
              id="password-confirm"
              label={mk ? 'Потврди нова лозинка' : 'Confirm new password'}
              error={fieldErrors.reNewPassword}
              required
            >
              <input
                id="password-confirm"
                type="password"
                value={reNewPassword}
                onChange={(event) => setReNewPassword(event.target.value)}
                autoComplete="new-password"
                className={accountInputClass}
              />
            </FormField>
          </div>
          <button
            type="submit"
            disabled={passwordMutation.isPending}
            className={cn(accountSecondaryButtonClass, 'self-start')}
          >
            <ShieldCheck aria-hidden="true" className="size-4" />
            {passwordMutation.isPending
              ? mk
                ? 'Се менува…'
                : 'Changing…'
              : mk
                ? 'Промени лозинка'
                : 'Change password'}
          </button>
        </form>
      </section>

      <section className="border-ink bg-canvas/55 rounded-[24px] border-2 p-5 text-sm sm:p-6">
        <div className="flex flex-wrap items-start gap-3">
          <span className="border-ink bg-surface grid size-10 shrink-0 place-items-center rounded-xl border-2">
            <Building2 aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-extrabold tracking-[-0.02em]">
              {mk ? 'Сметка на Reklama5' : 'Reklama5 account'}
            </h2>
            <p className="text-muted mt-1 text-xs leading-relaxed font-semibold">
              {mk
                ? 'Бришење на сметка, премиум претплата и плаќања се управуваат на официјалниот сајт на Reklama5.'
                : 'Account deletion, premium subscriptions and payments are managed on the official Reklama5 site.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="https://reklama5.mk/"
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="border-ink bg-surface text-ink hover:bg-butter inline-flex h-9 items-center gap-1.5 rounded-full border-2 px-3.5 text-xs font-extrabold"
              >
                reklama5.mk
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
              <span className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
                <MapPin aria-hidden="true" className="size-3.5" />
                {user.createdAt
                  ? `${copy.memberSince}: ${user.createdAt}`
                  : `${copy.memberSince}: —`}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
