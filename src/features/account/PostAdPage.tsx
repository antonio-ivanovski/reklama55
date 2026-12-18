import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Info,
  LoaderCircle,
  LogIn,
  PenSquare,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode, accountErrorFields } from '#/lib/account-client'
import {
  applyAdDraftSuggestion,
  listAdComposerIssues,
  refreshVehicleTitle,
  type AdComposerIssue,
} from '#/lib/ad-composer'
import type { AdDraftSuggestion } from '#/lib/ad-drafting'
import {
  AD_DESCRIPTION_MAX,
  AD_DRAFT_NOTE_MAX,
  AD_IMAGE_NAME_PATTERN,
  AD_MAX_IMAGES,
  AD_TITLE_MAX,
  adFormControlOptions,
  createEmptyAdFormValues,
  sanitizeAdFormComposerDraft,
  validateAdForm,
  type AdFormControl,
  type AdFormCurrency,
  type AdFormImage,
  type AdFormSchema,
  type AdFormValues,
} from '#/lib/ad-form'
import {
  categoryBreadcrumb,
  categoryChildren,
  categoryOptionLabel,
  rootCities,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import { removeDraft, setDraft, waitForLocalStorePersistence } from '#/lib/local-store'
import { useLocalPersistenceStatus, useLocalStore } from '#/lib/use-local-store'

import {
  AccountSkeleton,
  FormBanner,
  FormField,
  accountInputClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
  accountTextareaClass,
} from './AccountUi'
import { AdBuyerPreview } from './AdBuyerPreview'
import { AdDraftStart } from './AdDraftStart'
import { AdExtraDetails } from './AdExtraDetails'
import { AdFormSelect } from './AdFormSelect'
import { AdPhotos } from './AdPhotos'
import {
  useAdEditQuery,
  useAdFormQuery,
  useAccountSession,
  useDeleteAdMutation,
  useIsClient,
  useSaveAdMutation,
} from './use-account'

interface FieldCopy {
  category: string
  subcategory: string
  postTitle: string
  postSubtitle: string
  editTitle: string
  editSubtitle: string
  basics: string
  details: string
  photos: string
  preview: string
  title: string
  titleLocked: string
  description: string
  price: string
  currency: string
  typeSell: string
  typeBuy: string
  isNew: string
  isTrade: string
  isSuggestPrice: string
  showDDV: string
  cargoReady: string
  youtube: string
  city: string
  municipality: string
  chooseCity: string
  chooseMunicipality: string
  chooseCategory: string
  choose: string
  nextPreview: string
  backToEdit: string
  publish: string
  publishing: string
  deleteAd: string
  confirmDelete: string
  yesDelete: string
  cancel: string
  draftRestored: string
  clearDraft: string
  draftSaved: string
  draftSaving: string
  draftNotSaved: string
  draftIdle: string
  reviewHeading: string
  reviewHint: string
  signInHeading: string
  signInBody: string
  signInCta: string
  formHeading: string
  formSubtitle: string
  formNotFound: string
  formNotFoundHint: string
  chooseSubcategory: string
  suggestionAi: string
  suggestionPhoto: string
  suggestionApplied: string
  invalidSuggestion: string
  schemaLoading: string
  reviewIntro: string
}

function copyFor(locale: Locale): FieldCopy {
  if (locale === 'en') {
    return {
      category: 'Category',
      subcategory: 'Subcategory',
      postTitle: 'Post an ad',
      postSubtitle:
        'Start with photos and a short note, or fill in the category details yourself. Review before publishing.',
      editTitle: 'Edit ad',
      editSubtitle: 'Update details and photos, then save your changes.',
      basics: 'Basics',
      details: 'Details',
      photos: 'Photos',
      preview: 'Review & publish',
      title: 'Title',
      titleLocked: 'Reklama5 keeps the original title after posting.',
      description: 'Description',
      price: 'Price',
      currency: 'Currency',
      typeSell: 'Selling',
      typeBuy: 'Looking to buy',
      isNew: 'New',
      isTrade: 'Trade accepted',
      isSuggestPrice: 'Negotiable',
      showDDV: 'Price includes VAT',
      cargoReady: 'Ready for shipping',
      youtube: 'YouTube video link',
      city: 'City',
      municipality: 'Municipality',
      chooseCity: 'Choose a city',
      chooseMunicipality: 'Choose a municipality',
      chooseCategory: 'Choose a category',
      choose: 'Choose',
      nextPreview: 'Review',
      backToEdit: 'Back to editing',
      publish: 'Publish ad',
      publishing: 'Publishing…',
      deleteAd: 'Delete ad',
      confirmDelete: 'Delete this ad permanently?',
      yesDelete: 'Yes, delete',
      cancel: 'Cancel',
      draftRestored: 'Continue where you left off.',
      clearDraft: 'Start over',
      draftSaved: 'Saved',
      draftSaving: 'Saving…',
      draftNotSaved: 'Changes not saved. Try again.',
      draftIdle: 'Changes save automatically.',
      reviewHeading: 'Check before publishing',
      reviewHint: 'This is exactly what will be sent to Reklama5 when you confirm.',
      signInHeading: 'Sign in to post an ad',
      signInBody:
        'Posting, editing and photos go through your own Reklama5 account. Sign in first — your password is never stored here.',
      signInCta: 'Sign in',
      formHeading: 'Ad details',
      formSubtitle: 'Fields marked with * are required by Reklama5.',
      formNotFound: 'This category has no posting form.',
      formNotFoundHint: 'Choose a more specific subcategory below.',
      chooseSubcategory: 'Choose a subcategory',
      suggestionAi: 'AI suggestion',
      suggestionPhoto: 'AI suggestion · from photos',
      suggestionApplied:
        '{count} fields were filled from your note and photos. Review them and complete anything still missing.',
      invalidSuggestion: 'Choose a category to continue.',
      schemaLoading: 'Loading the form for this category…',
      reviewIntro:
        'On confirm, the ad is sent to Reklama5 through your account. You can edit or delete it later from “My ads”.',
    }
  }
  return {
    category: 'Категорија',
    subcategory: 'Подкатегорија',
    postTitle: 'Објави оглас',
    postSubtitle:
      'Започни со слики и краток опис или пополни ги деталите сам. Провери пред објавување.',
    editTitle: 'Уреди оглас',
    editSubtitle: 'Ажурирај ги деталите и сликите, па зачувај ги промените.',
    basics: 'Основни податоци',
    details: 'Детали',
    photos: 'Фотографии',
    preview: 'Преглед и објавување',
    title: 'Наслов',
    titleLocked: 'Reklama5 го задржува првичниот наслов по објавувањето.',
    description: 'Опис',
    price: 'Цена',
    currency: 'Валута',
    typeSell: 'Продавам',
    typeBuy: 'Купувам',
    isNew: 'Ново',
    isTrade: 'Прифаќам замена',
    isSuggestPrice: 'По договор',
    showDDV: 'Со ДДВ',
    cargoReady: 'Подготвено за товар',
    youtube: 'YouTube видео линк',
    city: 'Град',
    municipality: 'Општина',
    chooseCity: 'Избери град',
    chooseMunicipality: 'Избери општина',
    chooseCategory: 'Избери категорија',
    choose: 'Избери',
    nextPreview: 'Преглед',
    backToEdit: 'Назад кон уредување',
    publish: 'Објави оглас',
    publishing: 'Се објавува…',
    deleteAd: 'Избриши оглас',
    confirmDelete: 'Да се избрише огласот трајно?',
    yesDelete: 'Да, избриши',
    cancel: 'Откажи',
    draftRestored: 'Продолжи каде што застана.',
    clearDraft: 'Започни одново',
    draftSaved: 'Зачувано',
    draftSaving: 'Се зачувува…',
    draftNotSaved: 'Промените не се зачувани. Обиди се повторно.',
    draftIdle: 'Промените се зачувуваат автоматски.',
    reviewHeading: 'Провери пред објавување',
    reviewHint: 'Ова е точно она што ќе се испрати до Reklama5 кога ќе потврдиш.',
    signInHeading: 'Најави се за да објавиш оглас',
    signInBody:
      'Објавувањето, уредувањето и сликите одат преку твојата Reklama5 сметка. Најави се прво — лозинката не се чува овде.',
    signInCta: 'Најави се',
    formHeading: 'Детали на огласот',
    formSubtitle: 'Полињата со * се задолжителни кај Reklama5.',
    formNotFound: 'Оваа категорија нема форма за објавување.',
    formNotFoundHint: 'Избери поспецифична подкатегорија подолу.',
    chooseSubcategory: 'Избери подкатегорија',
    suggestionAi: 'AI предлог',
    suggestionPhoto: 'AI предлог · од слики',
    suggestionApplied:
      '{count} полиња се пополнети од описот и сликите. Провери ги и дополни го она што недостасува.',
    invalidSuggestion: 'Избери категорија за да продолжиш.',
    schemaLoading: 'Се вчитува формата за категоријата…',
    reviewIntro:
      'Со потврда, огласот се испраќа до Reklama5 преку твојата сметка. Може да го уредиш или избришеш подоцна од „Мои огласи“.',
  }
}

function CheckboxPill({
  id,
  name,
  checked,
  onChange,
  label,
}: {
  id: string
  name?: string
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-bold transition-colors select-none',
        checked
          ? 'border-ink bg-butter text-ink shadow-tag'
          : 'border-line bg-surface text-ink hover:border-ink',
      )}
    >
      <input
        id={id}
        name={name}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-ink size-4"
      />
      {label}
    </label>
  )
}

function SectionCard({
  id,
  step,
  icon,
  title,
  subtitle,
  className,
  children,
}: {
  id: string
  step?: number
  icon: React.ReactNode
  title: string
  subtitle?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'border-ink/10 bg-surface shadow-card rounded-[24px] border p-4 sm:p-5',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span className="border-ink bg-canvas grid size-9 shrink-0 place-items-center rounded-xl border-2">
          {icon}
        </span>
        <div className="min-w-0">
          {step != null && (
            <p className="text-cobalt text-[11px] font-extrabold tracking-[0.12em] uppercase">
              {step.toString().padStart(2, '0')}
            </p>
          )}
          <h2 id={id} className="font-display text-lg font-extrabold tracking-[-0.02em] sm:text-xl">
            {title}
          </h2>
          {subtitle && <p className="text-muted mt-0.5 text-xs font-semibold">{subtitle}</p>}
        </div>
      </div>
      <div className="mt-3.5">{children}</div>
    </section>
  )
}

function SuggestedWrap({
  suggested,
  photo,
  locale,
  className,
  children,
}: {
  suggested: boolean
  photo: boolean
  locale: Locale
  className?: string
  children: React.ReactNode
}) {
  const highlighted = suggested || photo
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1.5',
        className,
        highlighted && 'border-ink/15 bg-butter/20 rounded-2xl border p-2.5',
      )}
    >
      {highlighted && (
        <span className="border-ink/20 bg-butter text-ink inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold">
          {photo ? (
            <Camera aria-hidden="true" className="size-3 shrink-0" />
          ) : (
            <Sparkles aria-hidden="true" className="size-3 shrink-0" />
          )}
          {photo
            ? locale === 'mk'
              ? 'AI предлог · од слики'
              : 'AI suggestion · from photos'
            : locale === 'mk'
              ? 'AI предлог'
              : 'AI suggestion'}
        </span>
      )}
      {children}
    </div>
  )
}

function normalizeEditLocation(values: AdFormValues, taxonomy: Taxonomy): AdFormValues {
  const adCity = values.adCity != null && values.adCity > 0 ? values.adCity : null
  if (adCity == null) return { ...values, adCity: null, opstina: null }
  const hasMunicipalities = taxonomy.cities.some((city) => city.parentId === adCity && city.id > 0)
  const rawOpstina = values.opstina != null && values.opstina > 0 ? values.opstina : null
  if (!hasMunicipalities) return { ...values, adCity, opstina: adCity }
  const validMunicipality =
    rawOpstina != null &&
    taxonomy.cities.some((city) => city.parentId === adCity && city.id === rawOpstina)
  return { ...values, adCity, opstina: validMunicipality ? rawOpstina : null }
}

interface AdWizardInitial {
  categoryId: number | null
  values: AdFormValues
  images: AdFormImage[]
  headfile: string | null
  removedExisting: string[]
  note: string
  step: 'start' | 'compose'
  restoredDraft: boolean
  schemaFallback: AdFormSchema | null
}

function focusField(fieldId: string) {
  if (typeof document === 'undefined') return
  const element = document.getElementById(fieldId)
  if (!element) return
  element.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  if (element instanceof HTMLElement) element.focus({ preventScroll: true })
}

function hasComposerDraftContent(draft: {
  categoryId: number | null
  values: AdFormValues
  images: AdFormImage[]
  note: string
}): boolean {
  return (
    draft.categoryId != null ||
    draft.note.trim().length > 0 ||
    draft.images.length > 0 ||
    draft.values.adTitle.trim().length > 0 ||
    draft.values.adDescription.trim().length > 0 ||
    draft.values.adPrice.trim().length > 0 ||
    draft.values.adYoutubeLink.trim().length > 0 ||
    draft.values.adCity != null ||
    draft.values.opstina != null ||
    draft.values.isNew ||
    draft.values.isTrade ||
    draft.values.isSuggestPrice ||
    draft.values.showDDV ||
    draft.values.cargoReady ||
    Object.keys(draft.values.properties).length > 0
  )
}

const verificationUrl = 'https://m.reklama5.mk/Profile/Verifikacija'

export function PostAdPage({
  locale,
  taxonomy,
  adId,
  initialCategoryId,
}: {
  locale: Locale
  taxonomy: Taxonomy
  adId?: number
  initialCategoryId?: number
}) {
  const copy = copyFor(locale)
  const mk = locale === 'mk'
  const isEdit = adId != null
  const isClient = useIsClient()
  const session = useAccountSession(!isEdit)
  const authenticated = Boolean(session.data?.authenticated)
  const store = useLocalStore()

  const editQuery = useAdEditQuery(adId ?? 0, isClient && authenticated && isEdit)

  if (
    !isClient ||
    session.isPending ||
    (!isEdit && session.isFetching && !session.isFetchedAfterMount)
  ) {
    return (
      <div className="mx-auto w-full max-w-[1060px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <AccountSkeleton label={mk ? 'Се вчитува…' : 'Loading…'} />
      </div>
    )
  }

  if (!authenticated) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-10 sm:px-6 lg:px-8">
        <section className="border-ink bg-surface shadow-card relative overflow-hidden rounded-[28px] border-2 p-6 sm:p-9">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[-30%] right-[-10%] size-[280px] rounded-full opacity-70 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]"
          />
          <div className="relative">
            <span className="border-ink bg-butter shadow-tag grid size-12 -rotate-2 place-items-center rounded-2xl border-2">
              <PenSquare aria-hidden="true" className="size-5" />
            </span>
            <h1 className="font-display mt-5 text-[clamp(1.8rem,4.4vw,2.8rem)] leading-tight font-extrabold tracking-[-0.045em]">
              {copy.signInHeading}
            </h1>
            <p className="text-muted mt-3 max-w-[58ch] text-sm leading-relaxed sm:text-base">
              {copy.signInBody}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/$locale/account" params={{ locale }} className={accountPrimaryButtonClass}>
                <LogIn aria-hidden="true" className="size-4" />
                {copy.signInCta}
              </Link>
              <Link
                to="/$locale/search"
                params={{ locale }}
                className={accountSecondaryButtonClass}
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                {mk ? 'Назад кон огласи' : 'Back to listings'}
              </Link>
            </div>
          </div>
        </section>
      </div>
    )
  }

  if (isEdit && editQuery.isPending) {
    return (
      <div className="mx-auto w-full max-w-[1060px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <AccountSkeleton label={mk ? 'Се вчитува огласот…' : 'Loading the ad…'} />
      </div>
    )
  }

  if (isEdit && (editQuery.isError || !editQuery.data)) {
    const code = editQuery.error ? accountErrorCode(editQuery.error) : 'AD_NOT_FOUND'
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-10 sm:px-6 lg:px-8">
        <section className="border-danger/30 bg-peachblock/40 flex flex-col gap-4 rounded-[26px] border-2 p-6">
          <FormBanner tone="error">{accountErrorMessage(code, locale)}</FormBanner>
          <div className="flex flex-wrap gap-2">
            {editQuery.isError && (
              <button
                type="button"
                onClick={() => {
                  void editQuery.refetch()
                }}
                className={accountSecondaryButtonClass}
              >
                {mk ? 'Пробај повторно' : 'Try again'}
              </button>
            )}
            <Link to="/$locale/account" params={{ locale }} className={accountSecondaryButtonClass}>
              {mk ? 'Мои огласи' : 'My ads'}
            </Link>
          </div>
        </section>
      </div>
    )
  }

  if (isEdit && editQuery.data) {
    const { edit, schema } = editQuery.data
    const values = normalizeEditLocation(edit.values, taxonomy)
    return (
      <AdWizard
        key={`edit-${adId}`}
        locale={locale}
        taxonomy={taxonomy}
        {...(adId != null ? { adId } : {})}
        initial={{
          categoryId: edit.categoryId,
          values,
          images: edit.images,
          headfile: edit.headfile,
          removedExisting: [],
          note: '',
          step: 'compose',
          restoredDraft: false,
          schemaFallback: schema,
        }}
      />
    )
  }

  if (!store.hydrated) {
    return (
      <div className="mx-auto w-full max-w-[1060px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <AccountSkeleton label={mk ? 'Се вчитува огласот…' : 'Loading your ad…'} />
      </div>
    )
  }

  const draftKey = `post-ad:${locale}`
  const parsedDraft = sanitizeAdFormComposerDraft(store.drafts[draftKey])
  const initialCategory =
    initialCategoryId != null &&
    taxonomy.categories.some((category) => category.id === initialCategoryId)
      ? initialCategoryId
      : null

  let restored: {
    categoryId: number | null
    values: AdFormValues
    images: AdFormImage[]
    headfile: string | null
    note: string
  } | null = null
  if (parsedDraft) {
    const categoryValid =
      parsedDraft.categoryId != null &&
      taxonomy.categories.some((category) => category.id === parsedDraft.categoryId)
    if (categoryValid) {
      restored = parsedDraft
    } else if (parsedDraft.categoryId == null) {
      restored = hasComposerDraftContent(parsedDraft) ? parsedDraft : null
    } else if (parsedDraft.note.trim().length > 0 || parsedDraft.images.length > 0) {
      restored = {
        categoryId: null,
        values: createEmptyAdFormValues(0),
        images: parsedDraft.images,
        headfile: parsedDraft.headfile,
        note: parsedDraft.note,
      }
    }
  }

  let initial: AdWizardInitial
  if (restored) {
    const categoryId = restored.categoryId ?? initialCategory
    const categoryChanged = restored.categoryId == null && initialCategory != null
    initial = {
      categoryId,
      values: categoryChanged ? createEmptyAdFormValues(categoryId ?? 0) : restored.values,
      images: restored.images,
      headfile: restored.headfile,
      removedExisting: [],
      note: restored.note,
      step: categoryId != null ? 'compose' : 'start',
      restoredDraft: true,
      schemaFallback: null,
    }
  } else if (initialCategory != null) {
    initial = {
      categoryId: initialCategory,
      values: createEmptyAdFormValues(initialCategory),
      images: [],
      headfile: null,
      removedExisting: [],
      note: '',
      step: 'compose',
      restoredDraft: false,
      schemaFallback: null,
    }
  } else {
    initial = {
      categoryId: null,
      values: createEmptyAdFormValues(0),
      images: [],
      headfile: null,
      removedExisting: [],
      note: '',
      step: 'start',
      restoredDraft: false,
      schemaFallback: null,
    }
  }

  return (
    <AdWizard
      key="create"
      locale={locale}
      taxonomy={taxonomy}
      initial={initial}
      session={session}
    />
  )
}

function AdWizard({
  locale,
  taxonomy,
  adId,
  initial,
  session,
}: {
  locale: Locale
  taxonomy: Taxonomy
  adId?: number
  initial: AdWizardInitial
  session?: ReturnType<typeof useAccountSession>
}) {
  const copy = copyFor(locale)
  const mk = locale === 'mk'
  const isEdit = adId != null
  const navigate = useNavigate()

  const draftPersistence = useLocalPersistenceStatus()
  const deleteMutation = useDeleteAdMutation()
  const saveMutation = useSaveAdMutation()

  const draftKey = `post-ad:${locale}`

  const [categoryId, setCategoryId] = useState<number | null>(initial.categoryId)
  const [values, setValues] = useState<AdFormValues>(initial.values)
  const [images, setImages] = useState<AdFormImage[]>(initial.images)
  const [headfile, setHeadfile] = useState<string | null>(initial.headfile)
  const [thumbnails, setThumbnails] = useState<Map<string, File>>(() => new Map())
  const [removedExisting, setRemovedExisting] = useState<string[]>(initial.removedExisting)
  const [note, setNote] = useState(initial.note)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [postingError, setPostingError] = useState<
    'AD_VERIFICATION_REQUIRED' | 'AD_REJECTED' | 'AD_UNCONFIRMED' | null
  >(null)
  const [uploadsPending, setUploadsPending] = useState(false)
  const [step, setStep] = useState<'start' | 'compose' | 'preview'>(initial.step)
  const [publishing, setPublishing] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(initial.restoredDraft)
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingSuggestion, setPendingSuggestion] = useState<AdDraftSuggestion | null>(null)
  const [suggestedFields, setSuggestedFields] = useState<Set<string>>(() => new Set())
  const [photoFields, setPhotoFields] = useState<Set<string>>(() => new Set())
  const [suggestionApplied, setSuggestionApplied] = useState(false)
  const [aiGenerating, setAiGenerating] = useState(false)

  const submittingRef = useRef(false)
  const mountedRef = useRef(true)
  const formTopRef = useRef<HTMLDivElement | null>(null)
  const manualFieldsRef = useRef<Set<string>>(new Set())
  const manualPropertiesRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const formQuery = useAdFormQuery(categoryId ?? 0, categoryId != null)
  const schema: AdFormSchema | null =
    (initial.schemaFallback && categoryId === initial.categoryId ? initial.schemaFallback : null) ??
    formQuery.data?.schema ??
    null
  const schemaLoading =
    categoryId != null && !schema && (formQuery.isPending || formQuery.isFetching)

  const categories = taxonomy.categories
  const breadcrumb = categoryBreadcrumb(categories, categoryId)
  const selectedCategory = categoryId != null ? (breadcrumb.at(-1) ?? null) : null
  const childCategories = categoryId != null ? categoryChildren(categories, categoryId) : []
  const cities = useMemo(() => rootCities(taxonomy), [taxonomy])
  const municipalities =
    values.adCity != null
      ? taxonomy.cities.filter((city) => city.parentId === values.adCity && city.id > 0)
      : []
  const selectedCity = cities.find((city) => city.id === values.adCity) ?? null

  function persistDraftNow() {
    if (isEdit) return
    setDraftStatus('saving')
    setDraft(draftKey, {
      categoryId: categoryId ?? null,
      values,
      images,
      headfile,
      note,
    })
    void waitForLocalStorePersistence().then((snapshot) => {
      if (mountedRef.current) {
        setDraftStatus(snapshot.status === 'error' ? 'error' : 'saved')
      }
      return undefined
    })
  }

  function clearDraftIfEmpty(next: {
    categoryId: number | null
    values: AdFormValues
    images: AdFormImage[]
    note: string
  }) {
    if (isEdit || hasComposerDraftContent(next)) return
    removeDraft(draftKey)
    setDraftStatus((previous) => (previous === 'idle' ? previous : 'idle'))
    setRestoredDraft((previous) => (previous ? false : previous))
  }

  // Autosave the create-mode draft locally (debounced), including the
  // pre-category note and photo metadata. Raw File objects stay in memory.
  // Erasing the last note/photo clears the stale stored draft immediately.
  useEffect(() => {
    if (isEdit || step === 'preview') return undefined
    const hasContent = hasComposerDraftContent({ categoryId, values, images, note })
    if (!hasContent) {
      removeDraft(draftKey)
      return undefined
    }
    let cancelled = false
    const timer = setTimeout(() => {
      setDraftStatus('saving')
      setDraft(draftKey, {
        categoryId: categoryId ?? null,
        values,
        images,
        headfile,
        note,
      })
      void waitForLocalStorePersistence().then((snapshot) => {
        if (!cancelled && mountedRef.current) {
          setDraftStatus(snapshot.status === 'error' ? 'error' : 'saved')
        }
        return undefined
      })
    }, 600)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [categoryId, draftKey, headfile, images, isEdit, note, step, values])

  const effectiveDraftStatus =
    draftStatus === 'error' && draftPersistence.status === 'saved' && !draftPersistence.pending
      ? 'saved'
      : draftStatus

  // Apply an AI suggestion once the category schema has loaded.
  useEffect(() => {
    if (!pendingSuggestion || categoryId == null) return
    if (!schema || schema.categoryId !== categoryId) return
    const result = applyAdDraftSuggestion({
      suggestion: pendingSuggestion,
      schema,
      current: values,
      cities: taxonomy.cities.length > 0 ? taxonomy.cities : null,
      lockedFields: manualFieldsRef.current,
      lockedProperties: manualPropertiesRef.current,
    })
    setValues(result.values)
    setSuggestedFields(new Set(result.appliedKeys))
    setPhotoFields(new Set(result.photoKeys))
    setPendingSuggestion(null)
    setSuggestionApplied(result.appliedKeys.length > 0)
    setFieldErrors({})
    setFormError('')
  }, [categoryId, pendingSuggestion, schema, taxonomy.cities, values])

  function updateUserValues(patch: Partial<AdFormValues>, touchedKeys?: string[]) {
    const keys = touchedKeys ?? Object.keys(patch)
    for (const key of keys) manualFieldsRef.current.add(key)
    setSuggestedFields((previous) => {
      if (!keys.some((key) => previous.has(key))) return previous
      const next = new Set(previous)
      for (const key of keys) next.delete(key)
      return next
    })
    setPhotoFields((previous) => {
      if (!keys.some((key) => previous.has(key))) return previous
      const next = new Set(previous)
      for (const key of keys) next.delete(key)
      return next
    })
    const nextValues = { ...values, ...patch }
    setValues((previous) => ({ ...previous, ...patch }))
    clearDraftIfEmpty({ categoryId, values: nextValues, images, note })
  }

  function clearFieldError(key: string) {
    setFieldErrors((previous) => {
      if (!(key in previous)) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  function clearSuggestionKeys(keys: string[]) {
    setSuggestedFields((previous) => {
      if (!keys.some((key) => previous.has(key))) return previous
      const next = new Set(previous)
      for (const key of keys) next.delete(key)
      return next
    })
    setPhotoFields((previous) => {
      if (!keys.some((key) => previous.has(key))) return previous
      const next = new Set(previous)
      for (const key of keys) next.delete(key)
      return next
    })
  }

  function selectCategory(nextId: number | null) {
    if (nextId === categoryId) return
    setPendingSuggestion(null)
    setCategoryId(nextId)
    setValues((previous) => ({ ...previous, properties: {} }))
    setFieldErrors({})
    setFormError('')
    manualPropertiesRef.current.clear()
    setSuggestedFields((previous) => {
      const next = new Set([...previous].filter((key) => !/^f\d{1,6}$/.test(key)))
      return next.size === previous.size ? previous : next
    })
    setPhotoFields((previous) => {
      const next = new Set([...previous].filter((key) => !/^f\d{1,6}$/.test(key)))
      return next.size === previous.size ? previous : next
    })
    setSuggestionApplied(false)
    setStep('compose')
  }

  function handlePropertyChange(control: AdFormControl, nextValue: string) {
    const dependentKeys = (schema?.controls ?? [])
      .filter((other) => other.dependsOn === control.key)
      .map((other) => other.key)
    manualPropertiesRef.current.add(control.key)
    for (const key of dependentKeys) {
      manualPropertiesRef.current.delete(key)
      clearFieldError(key)
    }
    clearSuggestionKeys([control.key, ...dependentKeys])
    setValues((previous) => {
      const nextProperties = { ...previous.properties }
      if (nextValue) nextProperties[control.key] = nextValue
      else delete nextProperties[control.key]
      for (const other of schema?.controls ?? []) {
        if (other.dependsOn === control.key) delete nextProperties[other.key]
      }
      const next = { ...previous, properties: nextProperties }
      if (
        !isEdit &&
        schema?.categoryId === 24 &&
        suggestedFields.has('adTitle') &&
        !manualFieldsRef.current.has('adTitle')
      ) {
        next.adTitle = refreshVehicleTitle(
          previous.adTitle,
          schema,
          previous.properties,
          nextProperties,
        )
      }
      return next
    })
    setFieldErrors((previous) => {
      const next = { ...previous }
      delete next[control.key]
      return next
    })
  }

  function handleCityChange(raw: string) {
    const nextCity = raw ? Number(raw) : null
    const city = cities.find((item) => item.id === nextCity) ?? null
    const cityMunicipalities =
      nextCity != null
        ? taxonomy.cities.filter((item) => item.parentId === nextCity && item.id > 0)
        : []
    const nextOpstina =
      cityMunicipalities.length === 1
        ? cityMunicipalities[0]!.id
        : cityMunicipalities.length === 0 && nextCity != null
          ? nextCity
          : null
    const nextMuni =
      nextOpstina != null
        ? (cityMunicipalities.find((item) => item.id === nextOpstina) ?? null)
        : null
    updateUserValues(
      {
        adCity: nextCity,
        opstina: nextOpstina,
        lat: nextMuni?.latitude ?? city?.latitude ?? values.lat,
        lng: nextMuni?.longitude ?? city?.longitude ?? values.lng,
      },
      ['adCity', 'opstina'],
    )
    clearFieldError('adCity')
    clearFieldError('opstina')
  }

  function handleMunicipalityChange(raw: string) {
    const nextId = raw ? Number(raw) : null
    const municipality = municipalities.find((item) => item.id === nextId) ?? null
    const city = cities.find((item) => item.id === values.adCity) ?? null
    updateUserValues(
      {
        opstina: nextId,
        lat: municipality?.latitude ?? city?.latitude ?? values.lat,
        lng: municipality?.longitude ?? city?.longitude ?? values.lng,
      },
      ['opstina'],
    )
    clearFieldError('opstina')
  }

  function clearDraftAndForm() {
    if (aiGenerating) return
    removeDraft(draftKey)
    setRestoredDraft(false)
    setDraftStatus('idle')
    setCategoryId(null)
    setValues(createEmptyAdFormValues(0))
    setImages([])
    setThumbnails(new Map())
    setHeadfile(null)
    setRemovedExisting([])
    setNote('')
    setFieldErrors({})
    setFormError('')
    setStep('start')
    setConfirmDelete(false)
    setPendingSuggestion(null)
    setSuggestedFields(new Set())
    setPhotoFields(new Set())
    setSuggestionApplied(false)
    manualFieldsRef.current.clear()
    manualPropertiesRef.current.clear()
  }

  function focusFormTop() {
    if (typeof window === 'undefined') return
    window.requestAnimationFrame(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function focusFirstIssue(issues: readonly AdComposerIssue[]) {
    const first = issues[0]
    if (!first) {
      focusFormTop()
      return
    }
    if (typeof window === 'undefined') return
    window.requestAnimationFrame(() => focusField(first.fieldId))
  }

  function handleManualStart() {
    setFormError('')
    setFieldErrors({})
    setPendingSuggestion(null)
    if (note.trim() && !manualFieldsRef.current.has('adDescription')) {
      setValues((previous) =>
        previous.adDescription.trim().length > 0
          ? previous
          : { ...previous, adDescription: note.trim().slice(0, AD_DESCRIPTION_MAX) },
      )
    }
    setStep('compose')
    focusFormTop()
  }

  function handleDraftSuggestion(suggestion: AdDraftSuggestion) {
    const categoryValid =
      typeof suggestion.categoryId === 'number' &&
      suggestion.categoryId > 0 &&
      taxonomy.categories.some((category) => category.id === suggestion.categoryId)
    if (!categoryValid) {
      setFormError(copy.invalidSuggestion)
      return
    }
    setFormError('')
    setFieldErrors({})
    setPendingSuggestion(suggestion)
    if (suggestion.categoryId !== categoryId) {
      setValues((previous) => ({ ...previous, properties: {} }))
      manualPropertiesRef.current.clear()
    }
    setCategoryId(suggestion.categoryId)
    setStep('compose')
    focusFormTop()
  }

  function handlePhotoNoteChange(nextNote: string) {
    const trimmedNote = nextNote.slice(0, AD_DRAFT_NOTE_MAX)
    setNote(trimmedNote)
    clearDraftIfEmpty({ categoryId, values, images, note: trimmedNote })
    if (formError) setFormError('')
  }

  function handleAddImage(image: AdFormImage, thumbnail: File | null) {
    if (!AD_IMAGE_NAME_PATTERN.test(image.name)) return
    if (images.length >= AD_MAX_IMAGES || images.some((item) => item.name === image.name)) return
    if (thumbnail) {
      setThumbnails((previous) => {
        if (previous.has(image.name)) return previous
        const next = new Map(previous)
        next.set(image.name, thumbnail)
        return next
      })
    }
    setImages((previous) => {
      if (previous.length >= AD_MAX_IMAGES || previous.some((item) => item.name === image.name)) {
        return previous
      }
      return [...previous, image]
    })
    setHeadfile((previous) => previous ?? image.name)
  }

  function removeImage(index: number) {
    const image = images[index]
    if (!image) return
    const remaining = images.filter((_, itemIndex) => itemIndex !== index)
    setImages(remaining)
    clearDraftIfEmpty({ categoryId, values, images: remaining, note })
    setThumbnails((previous) => {
      if (!previous.has(image.name)) return previous
      const next = new Map(previous)
      next.delete(image.name)
      return next
    })
    if (image.existing) {
      setRemovedExisting((previous) =>
        previous.includes(image.name) ? previous : [...previous, image.name],
      )
    }
    if (headfile === image.name) setHeadfile(remaining[0]?.name ?? null)
  }

  function moveImage(from: number, to: number) {
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= images.length ||
      to >= images.length
    ) {
      return
    }
    setImages((previous) => {
      if (from >= previous.length || to >= previous.length) return previous
      const next = [...previous]
      const [item] = next.splice(from, 1)
      if (!item) return previous
      next.splice(to, 0, item)
      return next
    })
  }

  function handleMainImage(name: string) {
    if (!images.some((image) => image.name === name)) return
    setHeadfile(name)
  }

  function handlePreview() {
    if (step === 'preview' || publishing) return
    if (uploadsPending || images.length > AD_MAX_IMAGES) return
    if (categoryId == null || !schema) {
      setFormError(
        mk
          ? 'Избери категорија и почекај да се вчита формата.'
          : 'Choose a category and wait for the form to load.',
      )
      setStep('compose')
      focusFormTop()
      return
    }
    const errors = validateAdForm(
      values,
      { ...schema, categoryId },
      taxonomy.cities.length > 0 ? taxonomy.cities : null,
      locale,
    )
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setFormError(
        mk
          ? 'Пополни ги означените полиња пред да продолжиш.'
          : 'Fill in the highlighted fields before continuing.',
      )
      setStep('compose')
      focusFirstIssue(listAdComposerIssues(errors, schema, locale))
      return
    }
    setFormError('')
    persistDraftNow()
    setStep('preview')
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handlePublish() {
    if (submittingRef.current || saveMutation.isPending || postingError === 'AD_UNCONFIRMED') return
    if (categoryId == null || !schema) return
    submittingRef.current = true
    setPublishing(true)
    setFormError('')
    setPostingError(null)
    try {
      const newImages = images.filter((image) => !image.existing).map((image) => image.name)
      const payload = {
        categoryId,
        values,
        newImages,
        removedImages: removedExisting,
        headfile,
      }
      const result = await saveMutation.mutateAsync({
        ...(isEdit && adId != null ? { adId } : {}),
        payload,
      })
      const targetId = result.adId ?? (isEdit ? adId : null)
      if (targetId != null) {
        if (!isEdit) removeDraft(draftKey)
        await navigate({
          to: '/$locale/ad/$adId',
          params: { locale, adId: String(targetId) },
        })
      } else {
        await navigate({
          to: '/$locale/account',
          params: { locale },
          search: { tab: 'ads' },
        })
      }
    } catch (error) {
      const code = accountErrorCode(error)
      if (
        !isEdit &&
        (code === 'AD_VERIFICATION_REQUIRED' || code === 'AD_REJECTED' || code === 'AD_UNCONFIRMED')
      ) {
        setPostingError(code)
        if (code === 'AD_REJECTED') void session?.refetch()
        window.scrollTo({ top: 0 })
        return
      }
      const fields = accountErrorFields(error)
      if (Object.keys(fields).length > 0) setFieldErrors(fields)
      setFormError(accountErrorMessage(code, locale))
      setStep('compose')
      focusFirstIssue(listAdComposerIssues(fields, schema, locale))
    } finally {
      submittingRef.current = false
      setPublishing(false)
    }
  }

  async function handleDelete() {
    if (adId == null || deleteMutation.isPending) return
    setFormError('')
    try {
      await deleteMutation.mutateAsync(adId)
      await navigate({ to: '/$locale/account', params: { locale }, search: { tab: 'ads' } })
    } catch (error) {
      setConfirmDelete(false)
      setFormError(accountErrorMessage(accountErrorCode(error), locale))
    }
  }

  const user = session?.data?.user
  const needsVerification =
    postingError === 'AD_VERIFICATION_REQUIRED' ||
    (user?.canAddItem !== true && user?.isVerified === false)
  if (
    session &&
    postingError !== 'AD_UNCONFIRMED' &&
    (needsVerification || user?.canAddItem === false)
  ) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-10 sm:px-6 lg:px-8">
        <section className="border-ink bg-surface shadow-card rounded-[28px] border-2 p-6 sm:p-9">
          <p className="text-cobalt text-xs font-extrabold tracking-[0.14em] uppercase">
            {copy.postTitle}
          </p>
          <h1 className="font-display mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">
            {needsVerification
              ? mk
                ? 'Верифицирај го профилот на Reklama5'
                : 'Verify your profile on Reklama5'
              : mk
                ? 'Објавувањето е ограничено'
                : 'Posting is restricted'}
          </h1>
          <p className="text-muted mt-3 max-w-[62ch] text-sm leading-relaxed sm:text-base">
            {needsVerification
              ? mk
                ? 'За да објавиш оглас, плати за верификација на профилот на Reklama5. Ако веќе плати, почекај да се активира верификацијата, па врати се тука и провери повторно.'
                : 'Complete the profile verification payment on Reklama5 to post an ad. If you’ve already paid, wait for activation, then come back here and check again.'
              : mk
                ? 'Reklama5 во моментов не дозволува нови огласи од овој профил. Провери ги статусот на профилот и лимитот за огласи, па врати се тука.'
                : 'Reklama5 isn’t accepting new ads from this profile. Check your profile status and posting limit on Reklama5, then return here.'}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href={needsVerification ? verificationUrl : 'https://reklama5.mk/'}
              target="_blank"
              rel="noopener noreferrer"
              className={accountPrimaryButtonClass}
            >
              {mk ? 'Отвори Reklama5' : 'Open Reklama5'}
              <ExternalLink aria-hidden="true" className="size-4" />
            </a>
            <button
              type="button"
              className={accountSecondaryButtonClass}
              disabled={session.isFetching}
              onClick={async () => {
                const result = await session.refetch()
                if (result.isSuccess) setPostingError(null)
              }}
            >
              {session.isFetching
                ? mk
                  ? 'Проверувам…'
                  : 'Checking…'
                : mk
                  ? 'Провери повторно'
                  : 'Check again'}
            </button>
          </div>
          {session.isError && (
            <FormBanner tone="error" className="mt-4">
              {mk
                ? 'Не успеавме да го провериме профилот. Пробај повторно.'
                : 'Couldn’t check your profile. Try again.'}
            </FormBanner>
          )}
        </section>
      </div>
    )
  }

  // ---------------------------------------------------------------------
  // Preview step
  // ---------------------------------------------------------------------

  if (step === 'preview' && categoryId != null && schema) {
    return (
      <div className="mx-auto w-full max-w-[1120px] px-4 pt-6 pb-36 sm:px-6 sm:pt-9 lg:px-8 lg:pb-9">
        <header className="flex flex-col gap-2">
          <p className="text-cobalt text-xs font-extrabold tracking-[0.14em] uppercase">
            {isEdit ? copy.editTitle : copy.postTitle} · {copy.preview}
          </p>
          <h1 className="font-display text-[clamp(1.8rem,4vw,2.8rem)] leading-tight font-extrabold tracking-[-0.04em]">
            {copy.reviewHeading}
          </h1>
          <p className="text-muted max-w-[62ch] text-sm leading-relaxed">{copy.reviewHint}</p>
        </header>

        {postingError && (
          <FormBanner tone="error" className="mt-5">
            {accountErrorMessage(postingError, locale)}{' '}
            {postingError === 'AD_UNCONFIRMED' ? (
              <Link
                to="/$locale/account"
                params={{ locale }}
                search={{ tab: 'ads' }}
                className="underline underline-offset-2"
              >
                {mk ? 'Мои огласи' : 'My ads'}
              </Link>
            ) : (
              <a
                href={verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                {mk
                  ? 'Провери ја верификацијата на профилот на Reklama5.'
                  : 'Check profile verification on Reklama5.'}
              </a>
            )}
          </FormBanner>
        )}
        {formError && (
          <FormBanner tone="error" className="mt-5">
            {formError}
          </FormBanner>
        )}

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px] lg:items-start">
          <div className="min-w-0">
            <AdBuyerPreview
              locale={locale}
              taxonomy={taxonomy}
              categoryId={categoryId}
              values={values}
              images={images}
              headfile={headfile}
              schema={schema}
            />
          </div>

          <aside className="border-ink/10 bg-surface/95 lg:border-ink lg:bg-butter/70 fixed inset-x-0 bottom-0 z-30 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(16,20,23,0.08)] backdrop-blur sm:px-6 lg:sticky lg:inset-x-auto lg:top-20 lg:bottom-auto lg:rounded-[24px] lg:border-2 lg:p-5 lg:shadow-none lg:backdrop-blur-none">
            <h2 className="font-display hidden text-base font-extrabold tracking-[-0.02em] lg:block">
              {isEdit ? copy.editTitle : copy.postTitle}
            </h2>
            <p className="text-ink/75 mt-1.5 hidden text-xs leading-relaxed font-semibold lg:block">
              {copy.reviewIntro}
            </p>
            <div className="mt-0 flex flex-col gap-2 lg:mt-4">
              <button
                type="button"
                onClick={() => {
                  void handlePublish()
                }}
                disabled={publishing || saveMutation.isPending || postingError === 'AD_UNCONFIRMED'}
                className={cn(accountPrimaryButtonClass, 'w-full')}
              >
                {publishing || saveMutation.isPending ? (
                  <>
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                    {copy.publishing}
                  </>
                ) : (
                  <>
                    <Send aria-hidden="true" className="size-4" />
                    {copy.publish}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPostingError(null)
                  setStep('compose')
                }}
                disabled={publishing}
                className={cn(accountSecondaryButtonClass, 'w-full')}
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                {copy.backToEdit}
              </button>
            </div>
          </aside>
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------------
  // Start / compose step
  // ---------------------------------------------------------------------

  const cascade: Array<{ level: number; parentId: number | null; options: typeof categories }> = []
  if (categories.length > 0) {
    const roots = categoryChildren(categories, null)
    cascade.push({ level: 0, parentId: null, options: roots })
    for (let level = 1; level < Math.min(4, breadcrumb.length + 1); level += 1) {
      const parent = breadcrumb[level - 1]
      if (!parent) break
      const options = categoryChildren(categories, parent.id)
      if (options.length === 0) break
      cascade.push({ level, parentId: parent.id, options })
    }
  }

  const uploadsBlocking = uploadsPending
  const parentLabelFor = (control: AdFormControl): string => {
    if (!control.dependsOn) return ''
    return (
      schema?.controls.find((item) => item.key === control.dependsOn)?.label ?? control.dependsOn
    )
  }
  const isSuggested = (key: string) => suggestedFields.has(key)
  const isPhotoField = (key: string) => photoFields.has(key)
  const draftStatusError = !isEdit && effectiveDraftStatus === 'error'
  const draftStatusText = !isEdit
    ? effectiveDraftStatus === 'saving'
      ? copy.draftSaving
      : effectiveDraftStatus === 'saved'
        ? copy.draftSaved
        : effectiveDraftStatus === 'error'
          ? copy.draftNotSaved
          : copy.draftIdle
    : copy.editSubtitle

  const photosCard = (
    <SectionCard
      key="post-photos"
      id="post-photos-heading"
      {...(step === 'compose' ? { step: schema && schema.controls.length > 0 ? 4 : 3 } : {})}
      icon={<ImagePlus aria-hidden="true" className="size-4.5" />}
      title={copy.photos}
    >
      <AdPhotos
        locale={locale}
        images={images}
        headfile={headfile}
        onAdd={handleAddImage}
        onRemove={removeImage}
        onMove={moveImage}
        onMain={handleMainImage}
        onBusy={setUploadsPending}
        disabled={publishing || aiGenerating}
      />
    </SectionCard>
  )

  return (
    <div
      className={cn(
        'mx-auto w-full max-w-[1120px] px-4 pt-6 sm:px-6 sm:pt-9 lg:px-8',
        step === 'compose' ? 'pb-36 lg:pb-9' : 'pb-9',
      )}
    >
      <div ref={formTopRef} className="scroll-mt-24" />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display mt-2 text-[clamp(2rem,4.6vw,3.2rem)] leading-[1.05] font-extrabold tracking-[-0.045em]">
            {isEdit ? copy.editTitle : copy.postTitle}
          </h1>
          <p className="text-muted mt-2 text-sm leading-relaxed sm:text-base">
            {isEdit ? copy.editSubtitle : copy.postSubtitle}
          </p>
        </div>
        {isEdit && adId != null && (
          <div className="flex flex-wrap items-center gap-2">
            {confirmDelete ? (
              <div className="border-danger/40 bg-peachblock/50 flex flex-wrap items-center gap-2 rounded-2xl border px-3 py-2">
                <span className="text-xs font-bold">{copy.confirmDelete}</span>
                <button
                  type="button"
                  onClick={() => {
                    void handleDelete()
                  }}
                  disabled={deleteMutation.isPending}
                  className="border-danger bg-danger text-surface hover:bg-danger/90 inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-extrabold disabled:opacity-60"
                >
                  {deleteMutation.isPending ? copy.publishing : copy.yesDelete}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="border-line bg-surface text-ink inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-extrabold"
                >
                  {copy.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="border-danger/35 bg-surface text-danger hover:bg-peachblock/50 inline-flex h-10 items-center gap-1.5 rounded-full border-2 px-4 text-xs font-extrabold transition-colors focus-visible:outline-offset-2"
              >
                <Trash2 aria-hidden="true" className="size-4" />
                {copy.deleteAd}
              </button>
            )}
          </div>
        )}
      </header>

      {formError && (
        <FormBanner tone="error" className="mt-5">
          {formError}
        </FormBanner>
      )}

      {!isEdit && restoredDraft && (
        <FormBanner tone="info" className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{copy.draftRestored}</span>
            <button
              type="button"
              onClick={clearDraftAndForm}
              disabled={aiGenerating}
              className="text-cobalt inline-flex items-center gap-1 text-xs font-extrabold underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <X aria-hidden="true" className="size-3.5" />
              {copy.clearDraft}
            </button>
          </div>
        </FormBanner>
      )}

      {!isEdit && suggestionApplied && suggestedFields.size > 0 && (
        <FormBanner tone="info" className="mt-5">
          {copy.suggestionApplied.replace('{count}', String(suggestedFields.size))}
        </FormBanner>
      )}

      <div
        className={cn(
          'mt-6 grid gap-5',
          step === 'start'
            ? 'mx-auto max-w-[860px]'
            : 'lg:grid-cols-[minmax(0,1fr)_330px] lg:items-start',
        )}
      >
        <div className="flex min-w-0 flex-col gap-4">
          {step === 'start' ? (
            photosCard
          ) : (
            <div key="post-editor" className="min-w-0">
              <form
                noValidate
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault()
                  handlePreview()
                }}
                className="flex flex-col gap-4"
              >
                <SectionCard
                  id="post-category-heading"
                  step={1}
                  icon={<PenSquare aria-hidden="true" className="size-4.5" />}
                  title={copy.category}
                  subtitle={copy.chooseCategory}
                >
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {cascade.map((column) => {
                      const currentValue =
                        column.level < breadcrumb.length ? String(breadcrumb[column.level]!.id) : ''
                      return (
                        <label key={column.level} className="flex min-w-0 flex-col gap-1.5">
                          <span className="text-ink text-xs font-bold tracking-[0.04em] uppercase">
                            {column.level === 0 ? copy.category : copy.subcategory}
                          </span>
                          <select
                            id={column.level === 0 ? 'post-category-select' : undefined}
                            name={column.level === 0 ? 'categoryId' : undefined}
                            value={currentValue}
                            onChange={(event) => {
                              const raw = event.target.value
                              if (!raw) {
                                if (column.level === 0) selectCategory(null)
                                else selectCategory(column.parentId)
                                return
                              }
                              selectCategory(Number(raw))
                            }}
                            className={accountInputClass}
                          >
                            <option value="">
                              {column.level === 0 ? copy.chooseCategory : copy.choose}
                            </option>
                            {column.options.map((category) => (
                              <option key={category.id} value={category.id}>
                                {categoryOptionLabel(locale, category)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )
                    })}
                  </div>

                  {selectedCategory && childCategories.length > 0 && (
                    <div className="mt-3.5">
                      <p className="text-muted text-xs font-bold">{copy.chooseSubcategory}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {childCategories.slice(0, 24).map((category) => (
                          <button
                            key={category.id}
                            type="button"
                            onClick={() => selectCategory(category.id)}
                            className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-offset-2"
                          >
                            {categoryOptionLabel(locale, category)}
                            <ChevronRight aria-hidden="true" className="text-muted size-3.5" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {categoryId != null && schemaLoading && (
                    <output
                      aria-live="polite"
                      className="text-muted mt-3.5 flex items-center gap-2 text-xs font-semibold"
                    >
                      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                      {copy.schemaLoading}
                    </output>
                  )}

                  {categoryId != null && formQuery.isError && (
                    <div className="border-cobalt/25 bg-skyblock/35 mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3.5">
                      <p className="text-xs leading-relaxed font-semibold">
                        {accountErrorCode(formQuery.error) === 'FORM_NOT_FOUND' ? (
                          <>
                            <strong>{copy.formNotFound}</strong> {copy.formNotFoundHint}
                          </>
                        ) : (
                          accountErrorMessage(accountErrorCode(formQuery.error), locale)
                        )}
                      </p>
                      {accountErrorCode(formQuery.error) !== 'FORM_NOT_FOUND' && (
                        <button
                          type="button"
                          onClick={() => {
                            void formQuery.refetch()
                          }}
                          className="border-line bg-surface text-ink inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-extrabold"
                        >
                          {mk ? 'Пробај повторно' : 'Try again'}
                        </button>
                      )}
                    </div>
                  )}
                </SectionCard>

                {categoryId != null && schema && (
                  <>
                    <SectionCard
                      id="post-basics-heading"
                      step={2}
                      icon={<PenSquare aria-hidden="true" className="size-4.5" />}
                      title={copy.basics}
                      subtitle={copy.formSubtitle}
                    >
                      <div className="flex flex-col gap-3">
                        <SuggestedWrap
                          suggested={isSuggested('adTitle')}
                          photo={isPhotoField('adTitle')}
                          locale={locale}
                        >
                          <FormField
                            id="ad-title"
                            label={copy.title}
                            error={fieldErrors.adTitle}
                            hint={isEdit ? copy.titleLocked : undefined}
                            required
                          >
                            <input
                              id="ad-title"
                              name="adTitle"
                              type="text"
                              value={values.adTitle}
                              onChange={(event) => {
                                if (isEdit) return
                                updateUserValues({ adTitle: event.target.value })
                                clearFieldError('adTitle')
                              }}
                              disabled={isEdit}
                              autoComplete="off"
                              maxLength={AD_TITLE_MAX}
                              aria-invalid={Boolean(fieldErrors.adTitle) || undefined}
                              aria-describedby={
                                fieldErrors.adTitle
                                  ? 'ad-title-error'
                                  : isEdit
                                    ? 'ad-title-hint'
                                    : undefined
                              }
                              className={cn(
                                accountInputClass,
                                isEdit && 'bg-canvas/60 cursor-not-allowed',
                              )}
                            />
                          </FormField>
                        </SuggestedWrap>

                        <SuggestedWrap
                          suggested={isSuggested('adDescription')}
                          photo={isPhotoField('adDescription')}
                          locale={locale}
                        >
                          <FormField
                            id="ad-description"
                            label={copy.description}
                            error={fieldErrors.adDescription}
                            hint={`${values.adDescription.length}/${AD_DESCRIPTION_MAX}`}
                            required
                          >
                            <textarea
                              id="ad-description"
                              name="adDescription"
                              value={values.adDescription}
                              onChange={(event) => {
                                updateUserValues({ adDescription: event.target.value })
                                clearFieldError('adDescription')
                              }}
                              rows={5}
                              autoComplete="off"
                              maxLength={AD_DESCRIPTION_MAX}
                              aria-invalid={Boolean(fieldErrors.adDescription) || undefined}
                              aria-describedby={
                                fieldErrors.adDescription ? 'ad-description-error' : undefined
                              }
                              className={accountTextareaClass}
                            />
                          </FormField>
                          {categoryId && (
                            <AdExtraDetails
                              key={categoryId}
                              locale={locale}
                              categoryId={categoryId}
                              description={values.adDescription}
                              onChange={(adDescription) => {
                                updateUserValues({ adDescription })
                                clearFieldError('adDescription')
                              }}
                            />
                          )}
                        </SuggestedWrap>

                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_190px]">
                          <SuggestedWrap
                            suggested={isSuggested('adPrice')}
                            photo={isPhotoField('adPrice')}
                            locale={locale}
                          >
                            <FormField
                              id="ad-price"
                              label={copy.price}
                              error={fieldErrors.adPrice}
                              required
                            >
                              <input
                                id="ad-price"
                                name="adPrice"
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                value={values.adPrice}
                                onChange={(event) => {
                                  updateUserValues({ adPrice: event.target.value })
                                  clearFieldError('adPrice')
                                }}
                                placeholder="0"
                                maxLength={24}
                                aria-invalid={Boolean(fieldErrors.adPrice) || undefined}
                                aria-describedby={
                                  fieldErrors.adPrice ? 'ad-price-error' : undefined
                                }
                                className={cn(accountInputClass, 'tabular-nums')}
                              />
                            </FormField>
                          </SuggestedWrap>
                          <SuggestedWrap
                            suggested={isSuggested('adCurrency')}
                            photo={isPhotoField('adCurrency')}
                            locale={locale}
                          >
                            <FormField id="ad-currency" label={copy.currency} required>
                              <fieldset className="border-line bg-canvas/60 m-0 grid grid-cols-2 gap-1 rounded-xl border p-1">
                                <legend className="sr-only">{copy.currency}</legend>
                                {(
                                  [
                                    { code: 'EUR' as AdFormCurrency, label: '€ EUR' },
                                    { code: 'MKD' as AdFormCurrency, label: 'МКД' },
                                  ] as const
                                ).map((item) => (
                                  <button
                                    key={item.code}
                                    type="button"
                                    aria-pressed={values.adCurrency === item.code}
                                    onClick={() => {
                                      updateUserValues({ adCurrency: item.code })
                                    }}
                                    className={cn(
                                      'h-9 rounded-lg text-xs font-extrabold transition-colors focus-visible:outline-offset-2',
                                      values.adCurrency === item.code
                                        ? 'bg-ink text-surface'
                                        : 'text-muted hover:text-ink',
                                    )}
                                  >
                                    {item.label}
                                  </button>
                                ))}
                              </fieldset>
                            </FormField>
                          </SuggestedWrap>
                        </div>

                        <SuggestedWrap
                          suggested={isSuggested('adType')}
                          photo={isPhotoField('adType')}
                          locale={locale}
                          className="w-fit"
                        >
                          <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
                            <legend className="sr-only">
                              {mk ? 'Тип на оглас' : 'Listing type'}
                            </legend>
                            {(
                              [
                                { value: 'sell' as const, label: copy.typeSell },
                                { value: 'buy' as const, label: copy.typeBuy },
                              ] as const
                            ).map((item) => (
                              <label
                                key={item.value}
                                className={cn(
                                  'inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-bold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt',
                                  values.adType === item.value
                                    ? 'border-ink bg-ink text-surface shadow-tag'
                                    : 'border-line bg-surface text-ink hover:border-ink',
                                )}
                              >
                                <input
                                  type="radio"
                                  name="ad-type"
                                  value={item.value}
                                  checked={values.adType === item.value}
                                  onChange={() => {
                                    updateUserValues({ adType: item.value })
                                  }}
                                  className="sr-only"
                                />
                                {item.label}
                              </label>
                            ))}
                          </fieldset>
                        </SuggestedWrap>

                        <div className="flex flex-wrap items-start gap-2">
                          {(
                            [
                              {
                                key: 'isNew' as const,
                                id: 'ad-is-new',
                                label: copy.isNew,
                                checked: values.isNew,
                              },
                              {
                                key: 'isTrade' as const,
                                id: 'ad-is-trade',
                                label: copy.isTrade,
                                checked: values.isTrade,
                              },
                              {
                                key: 'isSuggestPrice' as const,
                                id: 'ad-is-suggest',
                                label: copy.isSuggestPrice,
                                checked: values.isSuggestPrice,
                              },
                              {
                                key: 'showDDV' as const,
                                id: 'ad-show-ddv',
                                label: copy.showDDV,
                                checked: values.showDDV,
                              },
                              {
                                key: 'cargoReady' as const,
                                id: 'ad-cargo-ready',
                                label: copy.cargoReady,
                                checked: values.cargoReady,
                              },
                            ] as const
                          ).map((item) => {
                            const pill = (
                              <CheckboxPill
                                id={item.id}
                                name={item.key}
                                checked={item.checked}
                                onChange={(checked) => {
                                  updateUserValues({ [item.key]: checked })
                                }}
                                label={item.label}
                              />
                            )
                            return (
                              <SuggestedWrap
                                key={item.key}
                                suggested={isSuggested(item.key)}
                                photo={isPhotoField(item.key)}
                                locale={locale}
                              >
                                {pill}
                              </SuggestedWrap>
                            )
                          })}
                        </div>

                        <SuggestedWrap
                          suggested={isSuggested('adYoutubeLink')}
                          photo={isPhotoField('adYoutubeLink')}
                          locale={locale}
                        >
                          <FormField
                            id="ad-youtube"
                            label={copy.youtube}
                            error={fieldErrors.adYoutubeLink}
                          >
                            <input
                              id="ad-youtube"
                              name="adYoutubeLink"
                              type="url"
                              inputMode="url"
                              autoComplete="off"
                              value={values.adYoutubeLink}
                              onChange={(event) => {
                                updateUserValues({ adYoutubeLink: event.target.value })
                                clearFieldError('adYoutubeLink')
                              }}
                              placeholder="https://"
                              maxLength={500}
                              aria-invalid={Boolean(fieldErrors.adYoutubeLink) || undefined}
                              aria-describedby={
                                fieldErrors.adYoutubeLink ? 'ad-youtube-error' : undefined
                              }
                              className={accountInputClass}
                            />
                          </FormField>
                        </SuggestedWrap>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <SuggestedWrap
                            suggested={isSuggested('adCity')}
                            photo={isPhotoField('adCity')}
                            locale={locale}
                          >
                            <FormField
                              id="ad-city"
                              label={copy.city}
                              error={fieldErrors.adCity}
                              required
                            >
                              <select
                                id="ad-city"
                                name="adCity"
                                value={values.adCity != null ? String(values.adCity) : ''}
                                onChange={(event) => handleCityChange(event.target.value)}
                                aria-invalid={Boolean(fieldErrors.adCity) || undefined}
                                className={accountInputClass}
                              >
                                <option value="">{copy.chooseCity}</option>
                                {cities.map((city) => (
                                  <option key={city.id} value={city.id}>
                                    {city.name}
                                  </option>
                                ))}
                              </select>
                            </FormField>
                          </SuggestedWrap>
                          <SuggestedWrap
                            suggested={isSuggested('opstina')}
                            photo={isPhotoField('opstina')}
                            locale={locale}
                          >
                            <FormField
                              id="ad-opstina"
                              label={copy.municipality}
                              error={fieldErrors.opstina}
                              required
                            >
                              <select
                                id="ad-opstina"
                                name="opstina"
                                value={values.opstina != null ? String(values.opstina) : ''}
                                onChange={(event) => handleMunicipalityChange(event.target.value)}
                                disabled={values.adCity == null || municipalities.length === 0}
                                aria-invalid={Boolean(fieldErrors.opstina) || undefined}
                                className={accountInputClass}
                              >
                                {municipalities.length > 0 ? (
                                  <>
                                    <option value="">{copy.chooseMunicipality}</option>
                                    {municipalities.map((municipality) => (
                                      <option key={municipality.id} value={municipality.id}>
                                        {municipality.name}
                                      </option>
                                    ))}
                                  </>
                                ) : selectedCity ? (
                                  <option value={selectedCity.id}>{selectedCity.name}</option>
                                ) : (
                                  <option value="">{copy.chooseMunicipality}</option>
                                )}
                              </select>
                            </FormField>
                          </SuggestedWrap>
                        </div>
                      </div>
                    </SectionCard>

                    {schema.controls.length > 0 && (
                      <SectionCard
                        id="post-details-heading"
                        step={3}
                        icon={<Sparkles aria-hidden="true" className="size-4.5" />}
                        title={copy.details}
                        subtitle={copy.formSubtitle}
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          {schema.controls.map((control) => {
                            const rawValue = values.properties[control.key] ?? ''
                            const options = adFormControlOptions(control, values)
                            const parentValue = control.dependsOn
                              ? (values.properties[control.dependsOn] ?? '')
                              : ''
                            const disabled = Boolean(control.dependsOn && !parentValue)
                            const error = fieldErrors[control.key]
                            const inputId = `ad-prop-${control.key}`
                            const field = (
                              <FormField
                                key={control.key}
                                id={inputId}
                                label={control.label}
                                error={error}
                                required
                                hint={
                                  disabled && control.dependsOn
                                    ? mk
                                      ? `Прво избери ${parentLabelFor(control)}.`
                                      : `Choose ${parentLabelFor(control)} first.`
                                    : undefined
                                }
                              >
                                {control.kind === 'number' ? (
                                  <input
                                    id={inputId}
                                    name={control.key}
                                    type="text"
                                    inputMode="decimal"
                                    autoComplete="off"
                                    value={rawValue}
                                    onChange={(event) =>
                                      handlePropertyChange(control, event.target.value.trim())
                                    }
                                    aria-invalid={Boolean(error) || undefined}
                                    aria-describedby={error ? `${inputId}-error` : undefined}
                                    className={accountInputClass}
                                  />
                                ) : disabled ? (
                                  <select
                                    id={inputId}
                                    disabled
                                    className={cn(accountInputClass, 'bg-canvas/60')}
                                  >
                                    <option value="">{copy.choose}</option>
                                  </select>
                                ) : control.display === 'chips' &&
                                  options.length > 0 &&
                                  options.length <= 8 ? (
                                  <div
                                    id={inputId}
                                    tabIndex={-1}
                                    role="radiogroup"
                                    aria-label={control.label}
                                    aria-invalid={Boolean(error) || undefined}
                                    className="flex flex-wrap gap-1.5"
                                  >
                                    {options.map((option) => {
                                      const selected = rawValue === option.value
                                      return (
                                        <label
                                          key={option.value}
                                          className={cn(
                                            'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt',
                                            selected
                                              ? 'border-ink bg-ink text-surface shadow-tag'
                                              : 'border-line bg-surface text-ink hover:border-ink',
                                          )}
                                        >
                                          <input
                                            type="radio"
                                            name={inputId}
                                            value={option.value}
                                            checked={selected}
                                            onChange={() =>
                                              handlePropertyChange(control, option.value)
                                            }
                                            className="sr-only"
                                          />
                                          {selected && (
                                            <Check aria-hidden="true" className="size-3.5" />
                                          )}
                                          {option.label}
                                        </label>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <AdFormSelect
                                    id={inputId}
                                    locale={locale}
                                    options={options}
                                    value={rawValue}
                                    onChange={(next) => handlePropertyChange(control, next)}
                                    placeholder={`${copy.choose} ${control.label}`}
                                    disabled={disabled}
                                    disabledHint={
                                      disabled && control.dependsOn
                                        ? mk
                                          ? `Прво избери ${parentLabelFor(control)}.`
                                          : `Choose ${parentLabelFor(control)} first.`
                                        : undefined
                                    }
                                    error={error}
                                  />
                                )}
                              </FormField>
                            )
                            return (
                              <SuggestedWrap
                                key={control.key}
                                suggested={isSuggested(control.key)}
                                photo={isPhotoField(control.key)}
                                locale={locale}
                                className={
                                  control.display === 'combobox' ? 'sm:col-span-2' : undefined
                                }
                              >
                                {field}
                              </SuggestedWrap>
                            )
                          })}
                        </div>
                      </SectionCard>
                    )}
                  </>
                )}
              </form>
            </div>
          )}

          {step === 'start' ? (
            <div key="post-editor" className="min-w-0">
              <AdDraftStart
                locale={locale}
                note={note}
                onNote={handlePhotoNoteChange}
                images={images}
                thumbnails={thumbnails}
                disabled={publishing}
                actionsDisabled={uploadsPending}
                onGeneratingChange={setAiGenerating}
                onManual={handleManualStart}
                onDraft={handleDraftSuggestion}
              />
            </div>
          ) : (
            photosCard
          )}

          <div
            key="post-footer"
            className={cn(
              'flex items-center justify-between gap-3',
              step === 'compose'
                ? 'border-ink/10 bg-surface/95 fixed inset-x-0 bottom-0 z-30 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(16,20,23,0.08)] backdrop-blur sm:px-6 lg:static lg:mx-0 lg:rounded-[22px] lg:border lg:border-ink/10 lg:bg-surface lg:p-3.5 lg:shadow-card lg:backdrop-blur-none'
                : 'px-1',
            )}
          >
            <p
              className={cn(
                'inline-flex min-w-0 items-center gap-1.5 text-xs leading-snug font-semibold',
                draftStatusError ? 'text-danger' : 'text-muted',
              )}
            >
              <Info aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0">{draftStatusText}</span>
            </p>
            {step === 'compose' && (
              <button
                type="button"
                onClick={handlePreview}
                disabled={
                  uploadsBlocking ||
                  images.length > AD_MAX_IMAGES ||
                  categoryId == null ||
                  !schema ||
                  publishing
                }
                className={cn(accountPrimaryButtonClass, 'min-w-32 shrink-0 sm:min-w-40')}
              >
                {copy.nextPreview}
                <ArrowRight aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
        </div>

        {step === 'compose' && (
          <aside className="hidden lg:sticky lg:top-20 lg:block">
            <AdBuyerPreview
              locale={locale}
              taxonomy={taxonomy}
              categoryId={categoryId}
              values={values}
              images={images}
              headfile={headfile}
              schema={schema}
              compact
            />
          </aside>
        )}
      </div>
    </div>
  )
}
