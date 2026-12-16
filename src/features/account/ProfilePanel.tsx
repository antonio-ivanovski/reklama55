import {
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
import { useEffect, useRef, useState, type FormEvent } from 'react'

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
  PasswordInput,
  accountFieldDescribedBy,
  accountInputClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
  accountTextareaClass,
} from './AccountUi'
import { profileFormFromUser, profileFormsEqual, type ProfileFormValues } from './profile-form'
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
      className={cn(
        'border-line bg-surface hover:border-ink flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-bold transition-colors',
        checked && 'border-ink bg-butter/45',
      )}
    >
      <span>{label}</span>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-cobalt size-5 shrink-0"
      />
    </label>
  )
}

export function ProfilePanel({
  locale,
  taxonomy,
  user,
  onDirtyChange,
}: {
  locale: Locale
  taxonomy: Taxonomy
  user: AccountUser
  onDirtyChange?: (dirty: boolean) => void
}) {
  const mk = locale === 'mk'
  const copy = profileCopy(locale)
  const updateMutation = useUpdateProfileMutation()
  const passwordMutation = useChangePasswordMutation()
  const resendMutation = useResendVerificationMutation()

  const [form, setForm] = useState<ProfileFormValues>(() => profileFormFromUser(user))
  const [baseline, setBaseline] = useState<ProfileFormValues>(() => profileFormFromUser(user))
  const [profileError, setProfileError] = useState('')
  const [profileNotice, setProfileNotice] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [reNewPassword, setReNewPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')
  const [passwordFieldErrors, setPasswordFieldErrors] = useState<Record<string, string>>({})

  const [resendNotice, setResendNotice] = useState('')
  const [resendError, setResendError] = useState('')

  const [syncedUser, setSyncedUser] = useState(user)
  const onDirtyChangeRef = useRef(onDirtyChange)

  const {
    name,
    displayName,
    phone,
    address,
    zipCode,
    website,
    description,
    slogan,
    facebook,
    instagram,
    youtube,
    tikTok,
    isCompany,
    onViber,
    onWhatsapp,
    cityId,
    municipalityId,
  } = form

  const dirty = !profileFormsEqual(form, baseline)
  const passwordHint = mk
    ? `Најмалку ${ACCOUNT_PASSWORD_MIN} знаци.`
    : `At least ${ACCOUNT_PASSWORD_MIN} characters.`

  const cities = rootCities(taxonomy)
  const municipalities = taxonomy.cities.filter(
    (city) => city.parentId != null && String(city.parentId) === cityId,
  )

  // Sync background session refreshes only when there are no unsaved edits.
  if (user !== syncedUser) {
    setSyncedUser(user)
    const nextBaseline = profileFormFromUser(user)
    const wasClean = profileFormsEqual(form, baseline)
    if (!profileFormsEqual(baseline, nextBaseline)) setBaseline(nextBaseline)
    if (wasClean && !profileFormsEqual(form, nextBaseline)) {
      setForm(nextBaseline)
      setFieldErrors({})
      setProfileError('')
      setProfileNotice('')
    }
  }

  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange
  }, [onDirtyChange])

  useEffect(() => {
    onDirtyChangeRef.current?.(dirty)
  }, [dirty])

  useEffect(() => {
    return () => {
      onDirtyChangeRef.current?.(false)
    }
  }, [])

  useEffect(() => {
    if (!dirty) return () => undefined
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [dirty])

  function updateField<K extends keyof ProfileFormValues>(key: K, value: ProfileFormValues[K]) {
    setForm((current) => ({ ...current, [key]: value }))
    setFieldErrors((current) => {
      if (!(key in current)) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    setProfileNotice('')
    setProfileError('')
  }

  function handleCityChange(nextCity: string) {
    setForm((current) => ({ ...current, cityId: nextCity, municipalityId: '' }))
    setProfileNotice('')
    setProfileError('')
  }

  function applyUserToForm(next: AccountUser) {
    const nextForm = profileFormFromUser(next)
    setForm(nextForm)
    setBaseline(nextForm)
  }

  function handleDiscardChanges() {
    setForm(baseline)
    setFieldErrors({})
    setProfileError('')
    setProfileNotice('')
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
          setFieldErrors({})
          setProfileError('')
          setProfileNotice(copy.saved)
        },
        onError: (error) => setProfileError(accountErrorMessage(accountErrorCode(error), locale)),
      },
    )
  }

  function updatePasswordField(
    field: 'oldPassword' | 'newPassword' | 'reNewPassword',
    value: string,
  ) {
    if (field === 'oldPassword') setOldPassword(value)
    else if (field === 'newPassword') setNewPassword(value)
    else setReNewPassword(value)
    setPasswordFieldErrors((current) => {
      if (!(field in current)) return current
      const next = { ...current }
      delete next[field]
      return next
    })
    setPasswordError('')
    setPasswordNotice('')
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
    setPasswordFieldErrors(errors)
    setPasswordError('')
    setPasswordNotice('')
    if (Object.keys(errors).length > 0) return
    passwordMutation.mutate(
      { oldPassword, newPassword, reNewPassword },
      {
        onSuccess: () => {
          setOldPassword('')
          setNewPassword('')
          setReNewPassword('')
          setPasswordFieldErrors({})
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
      <section className="border-ink bg-surface shadow-card rounded-[24px] border-2 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="border-ink bg-butter grid size-11 shrink-0 place-items-center rounded-xl border-2">
              <UserRound aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
                {copy.editHeading}
              </h2>
              <p className="text-muted mt-0.5 text-xs leading-relaxed font-semibold">
                {copy.subtitle}
              </p>
            </div>
          </div>
          {dirty && (
            <span className="border-signal/40 bg-peachblock/55 text-ink inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold">
              <CircleAlert aria-hidden="true" className="text-signal size-3.5" />
              {mk ? 'Незачувани промени' : 'Unsaved changes'}
            </span>
          )}
        </div>

        {user.verifiedMessage && (
          <p className="border-line bg-canvas/60 text-ink/80 mt-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed font-semibold">
            {user.verifiedMessage}
          </p>
        )}

        {!user.isEmailVerified && (
          <div className="border-cobalt/25 bg-skyblock/40 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5">
            <p className="min-w-0 flex-1 text-xs leading-relaxed font-semibold">
              {mk
                ? 'Е-поштата сè уште не е верифицирана. Побарај нова порака за верификација.'
                : 'Your email is not verified yet. Request a new verification email.'}
            </p>
            <button
              type="button"
              onClick={handleResend}
              disabled={resendMutation.isPending}
              className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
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

        <form onSubmit={handleProfileSubmit} noValidate className="mt-5 flex flex-col gap-5">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="text-ink mb-3 p-0 text-sm font-extrabold tracking-[-0.01em]">
              {mk ? 'Основни податоци' : 'Basic details'}
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="profile-name" label={copy.name} error={fieldErrors.name} required>
                <input
                  id="profile-name"
                  type="text"
                  value={name}
                  onChange={(event) => updateField('name', event.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  required
                  aria-invalid={Boolean(fieldErrors.name) || undefined}
                  aria-describedby={accountFieldDescribedBy('profile-name', {
                    error: fieldErrors.name,
                  })}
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
                  onChange={(event) => updateField('displayName', event.target.value)}
                  maxLength={120}
                  aria-invalid={Boolean(fieldErrors.displayName) || undefined}
                  aria-describedby={accountFieldDescribedBy('profile-display', {
                    error: fieldErrors.displayName,
                  })}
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
                  onChange={(event) => updateField('phone', event.target.value)}
                  autoComplete="tel"
                  maxLength={60}
                  className={accountInputClass}
                />
              </FormField>
            </div>
          </fieldset>

          <div className="border-line border-t pt-5">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="text-ink mb-3 p-0 text-sm font-extrabold tracking-[-0.01em]">
                {mk ? 'Локација' : 'Location'}
              </legend>
              <div className="grid gap-4 sm:grid-cols-2">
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
                    onChange={(event) => updateField('municipalityId', event.target.value)}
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
                    onChange={(event) => updateField('address', event.target.value)}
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
                    onChange={(event) => updateField('zipCode', event.target.value)}
                    autoComplete="postal-code"
                    maxLength={20}
                    className={accountInputClass}
                  />
                </FormField>
              </div>
            </fieldset>
          </div>

          <div className="border-line border-t pt-5">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="text-ink mb-3 p-0 text-sm font-extrabold tracking-[-0.01em]">
                {mk ? 'Јавен профил' : 'Public profile'}
              </legend>
              <div className="grid gap-4 sm:grid-cols-2">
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
                    onChange={(event) => updateField('website', event.target.value)}
                    placeholder="https://"
                    inputMode="url"
                    maxLength={300}
                    aria-invalid={Boolean(fieldErrors.website) || undefined}
                    aria-describedby={accountFieldDescribedBy('profile-website', {
                      error: fieldErrors.website,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField id="profile-slogan" label={copy.slogan} className="sm:col-span-2">
                  <input
                    id="profile-slogan"
                    type="text"
                    value={slogan}
                    onChange={(event) => updateField('slogan', event.target.value)}
                    maxLength={200}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField
                  id="profile-description"
                  label={copy.description}
                  className="sm:col-span-2"
                >
                  <textarea
                    id="profile-description"
                    value={description}
                    onChange={(event) => updateField('description', event.target.value)}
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
                    onChange={(event) => updateField('facebook', event.target.value)}
                    placeholder="https://facebook.com/…"
                    inputMode="url"
                    maxLength={300}
                    aria-invalid={Boolean(fieldErrors.facebook) || undefined}
                    aria-describedby={accountFieldDescribedBy('profile-facebook', {
                      error: fieldErrors.facebook,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField
                  id="profile-instagram"
                  label={copy.instagram}
                  error={fieldErrors.instagram}
                >
                  <input
                    id="profile-instagram"
                    type="url"
                    value={instagram}
                    onChange={(event) => updateField('instagram', event.target.value)}
                    placeholder="https://instagram.com/…"
                    inputMode="url"
                    maxLength={120}
                    aria-invalid={Boolean(fieldErrors.instagram) || undefined}
                    aria-describedby={accountFieldDescribedBy('profile-instagram', {
                      error: fieldErrors.instagram,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField id="profile-youtube" label={copy.youtube} error={fieldErrors.youtube}>
                  <input
                    id="profile-youtube"
                    type="url"
                    value={youtube}
                    onChange={(event) => updateField('youtube', event.target.value)}
                    placeholder="https://youtube.com/…"
                    inputMode="url"
                    maxLength={300}
                    aria-invalid={Boolean(fieldErrors.youtube) || undefined}
                    aria-describedby={accountFieldDescribedBy('profile-youtube', {
                      error: fieldErrors.youtube,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
                <FormField id="profile-tiktok" label={copy.tikTok} error={fieldErrors.tikTok}>
                  <input
                    id="profile-tiktok"
                    type="url"
                    value={tikTok}
                    onChange={(event) => updateField('tikTok', event.target.value)}
                    placeholder="https://tiktok.com/…"
                    inputMode="url"
                    maxLength={120}
                    aria-invalid={Boolean(fieldErrors.tikTok) || undefined}
                    aria-describedby={accountFieldDescribedBy('profile-tiktok', {
                      error: fieldErrors.tikTok,
                    })}
                    className={accountInputClass}
                  />
                </FormField>
              </div>
              <p className="text-muted mt-3 flex items-start gap-2 text-xs leading-relaxed font-semibold">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                {mk
                  ? 'Reklama5 ги зачувува старите вредности кога опционално поле се испраќа празно, па празнењето на поле не ја брише содржината кај нив.'
                  : 'Reklama5 keeps existing values when an optional field is sent empty, so clearing an optional field does not erase it there.'}
              </p>
            </fieldset>
          </div>

          <div className="border-line border-t pt-5">
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="text-ink mb-3 p-0 text-sm font-extrabold tracking-[-0.01em]">
                {mk ? 'Контакт опции' : 'Contact options'}
              </legend>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <Toggle
                  id="profile-company"
                  checked={isCompany}
                  onChange={(checked) => updateField('isCompany', checked)}
                  label={copy.company}
                />
                <Toggle
                  id="profile-viber"
                  checked={onViber}
                  onChange={(checked) => updateField('onViber', checked)}
                  label={mk ? 'Достапен на Viber' : 'Available on Viber'}
                />
                <Toggle
                  id="profile-whatsapp"
                  checked={onWhatsapp}
                  onChange={(checked) => updateField('onWhatsapp', checked)}
                  label={mk ? 'Достапен на WhatsApp' : 'Available on WhatsApp'}
                />
              </div>
            </fieldset>
          </div>

          {profileError && <FormBanner tone="error">{profileError}</FormBanner>}
          {profileNotice && !dirty && <FormBanner tone="success">{profileNotice}</FormBanner>}

          <div className="border-line flex flex-col gap-2.5 border-t pt-4 sm:flex-row sm:items-center sm:justify-end">
            {dirty && !updateMutation.isPending && (
              <button
                type="button"
                onClick={handleDiscardChanges}
                className={cn(accountSecondaryButtonClass, 'w-full px-4 sm:w-auto')}
              >
                {mk ? 'Откажи промени' : 'Discard changes'}
              </button>
            )}
            <button
              type="submit"
              disabled={updateMutation.isPending}
              className={cn(accountPrimaryButtonClass, 'w-full sm:w-auto')}
            >
              <Save aria-hidden="true" className="size-4" />
              {updateMutation.isPending ? copy.saving : copy.save}
            </button>
          </div>
        </form>
      </section>

      <section className="border-ink/15 bg-surface shadow-card rounded-[24px] border p-4 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="border-ink bg-skyblock/60 grid size-11 shrink-0 place-items-center rounded-xl border-2">
            <KeyRound aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-xl font-extrabold tracking-[-0.03em]">
              {copy.changePassword}
            </h2>
            <p className="text-muted mt-0.5 text-xs leading-relaxed font-semibold">
              {mk ? 'Промената се извршува кај Reklama5.' : 'Applied directly on Reklama5.'}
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
              error={passwordFieldErrors.oldPassword}
              required
            >
              <PasswordInput
                id="password-old"
                value={oldPassword}
                onChange={(value) => updatePasswordField('oldPassword', value)}
                autoComplete="current-password"
                locale={locale}
                invalid={Boolean(passwordFieldErrors.oldPassword)}
                describedBy={accountFieldDescribedBy('password-old', {
                  error: passwordFieldErrors.oldPassword,
                })}
                required
              />
            </FormField>
            <FormField
              id="password-new"
              label={mk ? 'Нова лозинка' : 'New password'}
              error={passwordFieldErrors.newPassword}
              hint={passwordHint}
              required
            >
              <PasswordInput
                id="password-new"
                value={newPassword}
                onChange={(value) => updatePasswordField('newPassword', value)}
                autoComplete="new-password"
                locale={locale}
                invalid={Boolean(passwordFieldErrors.newPassword)}
                describedBy={accountFieldDescribedBy('password-new', {
                  error: passwordFieldErrors.newPassword,
                  hint: passwordHint,
                })}
                required
                minLength={ACCOUNT_PASSWORD_MIN}
              />
            </FormField>
            <FormField
              id="password-confirm"
              label={mk ? 'Потврди нова лозинка' : 'Confirm new password'}
              error={passwordFieldErrors.reNewPassword}
              required
            >
              <PasswordInput
                id="password-confirm"
                value={reNewPassword}
                onChange={(value) => updatePasswordField('reNewPassword', value)}
                autoComplete="new-password"
                locale={locale}
                invalid={Boolean(passwordFieldErrors.reNewPassword)}
                describedBy={accountFieldDescribedBy('password-confirm', {
                  error: passwordFieldErrors.reNewPassword,
                })}
                required
              />
            </FormField>
          </div>
          <button
            type="submit"
            disabled={passwordMutation.isPending}
            className={cn(accountSecondaryButtonClass, 'w-full sm:w-auto sm:self-start')}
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

      <section className="border-ink bg-canvas/55 rounded-[24px] border-2 p-4 text-sm sm:p-6">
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
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href="https://reklama5.mk/"
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="border-ink bg-surface text-ink hover:bg-butter inline-flex h-11 items-center gap-1.5 rounded-full border-2 px-4 text-xs font-extrabold transition-colors focus-visible:outline-offset-2"
              >
                reklama5.mk
                <ExternalLink aria-hidden="true" className="size-3.5" />
              </a>
              <span className="text-muted inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold">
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
