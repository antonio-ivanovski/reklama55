import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Info,
  LoaderCircle,
  LogIn,
  PenSquare,
  Send,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode, accountErrorFields } from '#/lib/account-client'
import {
  AD_DESCRIPTION_MAX,
  AD_IMAGE_NAME_PATTERN,
  AD_MAX_IMAGES,
  AD_TITLE_MAX,
  adFormControlLabel,
  adFormControlOptions,
  createEmptyAdFormValues,
  parseAdPriceInput,
  sanitizeAdFormDraft,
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
import { formatNumber } from '#/lib/format'
import { imageSetFromUrl } from '#/lib/images'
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
import { AdFormSelect } from './AdFormSelect'
import {
  useAdEditQuery,
  useAdFormQuery,
  useAccountSession,
  useDeleteAdMutation,
  useIsClient,
  useSaveAdMutation,
  useUploadAdImageMutation,
} from './use-account'

const UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_UPLOAD_BYTES = 6 * 1024 * 1024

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
  addPhotos: string
  uploading: string
  photoHint: string
  mainPhoto: string
  setMain: string
  moveLeft: string
  moveRight: string
  removePhoto: string
  noPhotos: string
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
}

function copyFor(locale: Locale): FieldCopy {
  if (locale === 'en') {
    return {
      category: 'Category',
      subcategory: 'Subcategory',
      postTitle: 'Post an ad',
      postSubtitle:
        'Pick a category, fill in the details Reklama5 asks for, upload photos and review before publishing.',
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
      chooseCategory: 'Choose a category to start',
      choose: 'Choose',
      addPhotos: 'Add photos',
      uploading: 'Uploading…',
      photoHint: 'Up to 12 photos, JPG/PNG/WebP, max 6 MB each. The main photo is shown first.',
      mainPhoto: 'Main',
      setMain: 'Set as main photo',
      moveLeft: 'Move photo left',
      moveRight: 'Move photo right',
      removePhoto: 'Remove photo',
      noPhotos: 'No photos yet. Add photos to make your listing stand out.',
      nextPreview: 'Review',
      backToEdit: 'Back to editing',
      publish: 'Publish ad',
      publishing: 'Publishing…',
      deleteAd: 'Delete ad',
      confirmDelete: 'Delete this ad permanently?',
      yesDelete: 'Yes, delete',
      cancel: 'Cancel',
      draftRestored: 'Draft restored from this device.',
      clearDraft: 'Clear draft',
      draftSaved: 'Draft saved on this device.',
      draftSaving: 'Saving draft…',
      draftNotSaved: 'Draft not saved on this device. Try again.',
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
    }
  }
  return {
    category: 'Категорија',
    subcategory: 'Подкатегорија',
    postTitle: 'Објави оглас',
    postSubtitle:
      'Избери категорија, пополни ги деталите што ги бара Reklama5, прикачи слики и прегледај пред објавување.',
    editTitle: 'Уреди оглас',
    editSubtitle: 'Ажурирај ги деталите и сликите, па зачувај ги промените.',
    basics: 'Основни податоци',
    details: 'Детали',
    photos: 'Слики',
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
    chooseCategory: 'Избери категорија за почеток',
    choose: 'Избери',
    addPhotos: 'Додај слики',
    uploading: 'Се прикачува…',
    photoHint: 'До 12 слики, JPG/PNG/WebP, најмногу 6 MB секоја. Главната слика се прикажува прва.',
    mainPhoto: 'Главна',
    setMain: 'Постави како главна слика',
    moveLeft: 'Премести слика лево',
    moveRight: 'Премести слика десно',
    removePhoto: 'Отстрани слика',
    noPhotos: 'Сè уште нема слики. Додај слики за огласот да се истакне.',
    nextPreview: 'Преглед',
    backToEdit: 'Назад кон уредување',
    publish: 'Објави оглас',
    publishing: 'Се објавува…',
    deleteAd: 'Избриши оглас',
    confirmDelete: 'Да се избрише огласот трајно?',
    yesDelete: 'Да, избриши',
    cancel: 'Откажи',
    draftRestored: 'Нацртот е вратен од уредов.',
    clearDraft: 'Исчисти нацрт',
    draftSaved: 'Нацртот е зачуван локално.',
    draftSaving: 'Се зачувува нацртот…',
    draftNotSaved: 'Нацртот не е зачуван на уредов. Обиди се повторно.',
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
  }
}

function formatAdPricePreview(values: AdFormValues, locale: Locale): string {
  const amount = parseAdPriceInput(values.adPrice)
  if (amount === null) return values.adPrice || '—'
  const formatted = formatNumber(amount, locale)
  if (values.adCurrency === 'MKD') return `${formatted} ${locale === 'mk' ? 'МКД' : 'MKD'}`
  return `${formatted} €`
}

function propertyLabel(control: AdFormControl, value: string, locale: Locale): string {
  return adFormControlLabel(control, value, locale) ?? value ?? '—'
}

function CheckboxPill({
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
        'inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-bold transition-colors select-none',
        checked
          ? 'border-ink bg-butter text-ink shadow-tag'
          : 'border-line bg-surface text-ink hover:border-ink',
      )}
    >
      <input
        id={id}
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
  children,
}: {
  id: string
  step: number
  icon: React.ReactNode
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-ink/10 bg-surface shadow-card rounded-[24px] border p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="border-ink bg-canvas grid size-10 shrink-0 place-items-center rounded-xl border-2">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-cobalt text-[11px] font-extrabold tracking-[0.12em] uppercase">
            {step.toString().padStart(2, '0')}
          </p>
          <h2 id={id} className="font-display text-lg font-extrabold tracking-[-0.02em] sm:text-xl">
            {title}
          </h2>
          {subtitle && <p className="text-muted mt-0.5 text-xs font-semibold">{subtitle}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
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
  restoredDraft: boolean
  schemaFallback: AdFormSchema | null
}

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
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const store = useLocalStore()

  const editQuery = useAdEditQuery(adId ?? 0, isClient && authenticated && isEdit)

  if (!isClient || session.isPending) {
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
          restoredDraft: false,
          schemaFallback: schema,
        }}
      />
    )
  }

  if (!store.hydrated) {
    return (
      <div className="mx-auto w-full max-w-[1060px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <AccountSkeleton label={mk ? 'Се вчитува нацртот…' : 'Loading your draft…'} />
      </div>
    )
  }

  const draftKey = `post-ad:${locale}`
  const draft = sanitizeAdFormDraft(store.drafts[draftKey])
  const validDraft =
    draft && taxonomy.categories.some((category) => category.id === draft.categoryId) ? draft : null
  const initialCategory =
    initialCategoryId != null &&
    taxonomy.categories.some((category) => category.id === initialCategoryId)
      ? initialCategoryId
      : null
  const initial: AdWizardInitial = validDraft
    ? {
        categoryId: validDraft.categoryId,
        values: validDraft.values,
        images: validDraft.images,
        headfile: validDraft.headfile,
        removedExisting: [],
        restoredDraft: true,
        schemaFallback: null,
      }
    : {
        categoryId: initialCategory,
        values: createEmptyAdFormValues(0),
        images: [],
        headfile: null,
        removedExisting: [],
        restoredDraft: false,
        schemaFallback: null,
      }

  return <AdWizard key="create" locale={locale} taxonomy={taxonomy} initial={initial} />
}

function AdWizard({
  locale,
  taxonomy,
  adId,
  initial,
}: {
  locale: Locale
  taxonomy: Taxonomy
  adId?: number
  initial: AdWizardInitial
}) {
  const copy = copyFor(locale)
  const mk = locale === 'mk'
  const isEdit = adId != null
  const navigate = useNavigate()

  const draftPersistence = useLocalPersistenceStatus()
  const deleteMutation = useDeleteAdMutation()
  const saveMutation = useSaveAdMutation()
  const uploadMutation = useUploadAdImageMutation()

  const draftKey = `post-ad:${locale}`

  const [categoryId, setCategoryId] = useState<number | null>(initial.categoryId)
  const [values, setValues] = useState<AdFormValues>(initial.values)
  const [images, setImages] = useState<AdFormImage[]>(initial.images)
  const [headfile, setHeadfile] = useState<string | null>(initial.headfile)
  const [removedExisting, setRemovedExisting] = useState<string[]>(initial.removedExisting)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [imageError, setImageError] = useState('')
  const [uploadingCount, setUploadingCount] = useState(0)
  const [step, setStep] = useState<'edit' | 'preview'>('edit')
  const [publishing, setPublishing] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(initial.restoredDraft)
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const submittingRef = useRef(false)
  const uploadingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const formTopRef = useRef<HTMLDivElement | null>(null)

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
  const cities = rootCities(taxonomy)
  const municipalities =
    values.adCity != null
      ? taxonomy.cities.filter((city) => city.parentId === values.adCity && city.id > 0)
      : []
  const selectedCity = cities.find((city) => city.id === values.adCity) ?? null

  // Autosave the create-mode draft locally (debounced); report saved only
  // after the queued persistence write succeeds.
  useEffect(() => {
    if (isEdit || step !== 'edit' || categoryId == null) return undefined
    let cancelled = false
    const timer = setTimeout(() => {
      setDraftStatus('saving')
      setDraft(draftKey, { categoryId, values, images, headfile })
      void waitForLocalStorePersistence().then((snapshot) => {
        if (!cancelled) {
          setDraftStatus(snapshot.status === 'error' ? 'error' : 'saved')
        }
        return undefined
      })
    }, 600)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [categoryId, draftKey, headfile, images, isEdit, step, values])

  const effectiveDraftStatus =
    draftStatus === 'error' && draftPersistence.status === 'saved' && !draftPersistence.pending
      ? 'saved'
      : draftStatus

  function updateValues(patch: Partial<AdFormValues>) {
    setValues((previous) => ({ ...previous, ...patch }))
  }

  function clearFieldError(key: string) {
    setFieldErrors((previous) => {
      if (!(key in previous)) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  function selectCategory(nextId: number | null) {
    if (nextId === categoryId) return
    setCategoryId(nextId)
    setValues((previous) => ({ ...previous, properties: {} }))
    setFieldErrors({})
    setFormError('')
    setStep('edit')
  }

  function handlePropertyChange(control: AdFormControl, nextValue: string) {
    setValues((previous) => {
      const nextProperties = { ...previous.properties }
      if (nextValue) nextProperties[control.key] = nextValue
      else delete nextProperties[control.key]
      for (const other of schema?.controls ?? []) {
        if (other.dependsOn === control.key) delete nextProperties[other.key]
      }
      return { ...previous, properties: nextProperties }
    })
    setFieldErrors((previous) => {
      const next = { ...previous }
      delete next[control.key]
      for (const other of schema?.controls ?? []) {
        if (other.dependsOn === control.key) delete next[other.key]
      }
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
    updateValues({
      adCity: nextCity,
      opstina: nextOpstina,
      lat: nextMuni?.latitude ?? city?.latitude ?? values.lat,
      lng: nextMuni?.longitude ?? city?.longitude ?? values.lng,
    })
    clearFieldError('adCity')
    clearFieldError('opstina')
  }

  function handleMunicipalityChange(raw: string) {
    const nextId = raw ? Number(raw) : null
    const municipality = municipalities.find((item) => item.id === nextId) ?? null
    const city = cities.find((item) => item.id === values.adCity) ?? null
    updateValues({
      opstina: nextId,
      lat: municipality?.latitude ?? city?.latitude ?? values.lat,
      lng: municipality?.longitude ?? city?.longitude ?? values.lng,
    })
    clearFieldError('opstina')
  }

  function clearDraftAndForm() {
    removeDraft(draftKey)
    setRestoredDraft(false)
    setDraftStatus('idle')
    setCategoryId(null)
    setValues(createEmptyAdFormValues(0))
    setImages([])
    setHeadfile(null)
    setRemovedExisting([])
    setFieldErrors({})
    setFormError('')
    setImageError('')
    setStep('edit')
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const fileList = event.target.files
    const selected = fileList ? Array.from(fileList) : []
    event.target.value = ''
    if (selected.length === 0 || uploadingRef.current) return
    setImageError('')
    const remaining = AD_MAX_IMAGES - images.length
    if (remaining <= 0) {
      setImageError(
        mk
          ? `Можеш да прикачиш најмногу ${AD_MAX_IMAGES} слики.`
          : `You can upload up to ${AD_MAX_IMAGES} photos.`,
      )
      return
    }
    if (selected.length > remaining) {
      setImageError(
        mk
          ? `Можеш да додадеш уште ${remaining} ${remaining === 1 ? 'слика' : 'слики'}.`
          : `You can add ${remaining} more ${remaining === 1 ? 'photo' : 'photos'}.`,
      )
    }
    uploadingRef.current = true
    try {
      for (const file of selected.slice(0, remaining)) {
        if (!UPLOAD_TYPES.has(file.type)) {
          setImageError(
            mk
              ? 'Дозволени се само JPG, PNG или WebP слики.'
              : 'Only JPG, PNG or WebP images are allowed.',
          )
          continue
        }
        if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
          setImageError(
            mk ? 'Секоја слика може да е најмногу 6 MB.' : 'Each photo must be at most 6 MB.',
          )
          continue
        }
        setUploadingCount((count) => count + 1)
        try {
          const uploaded = await uploadMutation.mutateAsync(file)
          if (!AD_IMAGE_NAME_PATTERN.test(uploaded.name)) {
            throw new Error('invalid image name')
          }
          setImages((previous) => {
            if (previous.length >= AD_MAX_IMAGES) return previous
            return [
              ...previous,
              { name: uploaded.name, previewUrl: uploaded.previewUrl, existing: false },
            ]
          })
          setHeadfile((previous) => previous ?? uploaded.name)
        } catch (error) {
          setImageError(accountErrorMessage(accountErrorCode(error), locale))
        } finally {
          setUploadingCount((count) => Math.max(0, count - 1))
        }
      }
    } finally {
      uploadingRef.current = false
    }
  }

  function removeImage(index: number) {
    const image = images[index]
    if (!image) return
    const remaining = images.filter((_, itemIndex) => itemIndex !== index)
    setImages(remaining)
    if (image.existing) {
      setRemovedExisting((previous) =>
        previous.includes(image.name) ? previous : [...previous, image.name],
      )
    }
    if (headfile === image.name) setHeadfile(remaining[0]?.name ?? null)
    setImageError('')
  }

  function moveImage(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= images.length) return
    setImages((previous) => {
      const next = [...previous]
      const [item] = next.splice(index, 1)
      if (!item) return previous
      next.splice(target, 0, item)
      return next
    })
  }

  function focusFormTop() {
    if (typeof window === 'undefined') return
    window.requestAnimationFrame(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function handlePreview() {
    if (step === 'preview') return
    if (categoryId == null || !schema) {
      setFormError(
        mk
          ? 'Избери категорија и почекај да се вчита формата.'
          : 'Choose a category and wait for the form to load.',
      )
      setStep('edit')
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
      setStep('edit')
      focusFormTop()
      return
    }
    setFormError('')
    setStep('preview')
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handlePublish() {
    if (submittingRef.current || saveMutation.isPending) return
    if (categoryId == null || !schema) return
    submittingRef.current = true
    setPublishing(true)
    setFormError('')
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
      if (!isEdit) removeDraft(draftKey)
      const targetId = result.adId ?? (isEdit ? adId : null)
      if (targetId != null) {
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
      const fields = accountErrorFields(error)
      if (Object.keys(fields).length > 0) setFieldErrors(fields)
      setFormError(accountErrorMessage(code, locale))
      setStep('edit')
      focusFormTop()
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

  // ---------------------------------------------------------------------
  // Preview step
  // ---------------------------------------------------------------------

  if (step === 'preview' && categoryId != null && schema) {
    const categoryNames = breadcrumb.map((category) => categoryOptionLabel(locale, category))
    const city = taxonomy.cities.find((item) => item.id === values.adCity) ?? null
    const municipality = taxonomy.cities.find((item) => item.id === values.opstina) ?? null
    const activeFlags = [
      values.isNew ? copy.isNew : null,
      values.isTrade ? copy.isTrade : null,
      values.isSuggestPrice ? copy.isSuggestPrice : null,
      values.showDDV ? copy.showDDV : null,
      values.cargoReady ? copy.cargoReady : null,
    ].filter(Boolean)
    const shownMain = headfile ?? images[0]?.name ?? null
    return (
      <div className="mx-auto w-full max-w-[1060px] px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
        <header className="flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setStep('edit')}
            disabled={publishing}
            className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1.5 self-start text-sm font-extrabold disabled:opacity-50"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {copy.backToEdit}
          </button>
          <p className="text-cobalt text-xs font-extrabold tracking-[0.14em] uppercase">
            {isEdit ? copy.editTitle : copy.postTitle} · {copy.preview}
          </p>
          <h1 className="font-display text-[clamp(1.8rem,4vw,2.8rem)] leading-tight font-extrabold tracking-[-0.04em]">
            {copy.reviewHeading}
          </h1>
          <p className="text-muted max-w-[62ch] text-sm leading-relaxed">{copy.reviewHint}</p>
        </header>

        {formError && (
          <FormBanner tone="error" className="mt-5">
            {formError}
          </FormBanner>
        )}

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <article className="border-ink bg-surface shadow-card rounded-[24px] border-2 p-5 sm:p-7">
            <p className="text-cobalt text-xs font-extrabold tracking-[0.08em] uppercase">
              {categoryNames.join(' › ') || copy.category}
            </p>
            <h2 className="font-display mt-2 text-2xl leading-snug font-extrabold tracking-[-0.03em] break-words">
              {values.adTitle.trim()}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="border-ink bg-butter rounded-full border-2 px-3.5 py-1 text-sm font-extrabold tabular-nums">
                {formatAdPricePreview(values, locale)}
              </span>
              <span className="border-line bg-canvas text-ink rounded-full border px-3 py-1 text-xs font-bold">
                {values.adType === 'buy' ? copy.typeBuy : copy.typeSell}
              </span>
              {activeFlags.map((flag) => (
                <span
                  key={flag}
                  className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold"
                >
                  <Check aria-hidden="true" className="text-success size-3.5" />
                  {flag}
                </span>
              ))}
            </div>

            <p className="text-muted mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
              {(city || municipality) && (
                <span className="inline-flex items-center gap-1">
                  {[city?.name, municipality?.name].filter(Boolean).join(' · ')}
                </span>
              )}
              <span>{values.adCurrency}</span>
            </p>

            <div className="border-line mt-5 border-t pt-5">
              <h3 className="text-xs font-extrabold tracking-[0.1em] uppercase">
                {copy.description}
              </h3>
              <p className="text-ink/85 mt-2 text-sm leading-relaxed break-words whitespace-pre-line">
                {values.adDescription.trim()}
              </p>
            </div>

            {values.adYoutubeLink.trim() && (
              <p className="text-muted mt-4 text-xs font-semibold break-all">
                {copy.youtube}: {values.adYoutubeLink.trim()}
              </p>
            )}

            {schema.controls.length > 0 && (
              <div className="border-line mt-5 border-t pt-5">
                <h3 className="text-xs font-extrabold tracking-[0.1em] uppercase">
                  {copy.details}
                </h3>
                <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                  {schema.controls.map((control) => {
                    const raw = values.properties[control.key] ?? ''
                    return (
                      <div
                        key={control.key}
                        className="border-line bg-canvas/50 flex flex-col gap-0.5 rounded-xl border px-3 py-2"
                      >
                        <dt className="text-muted text-[11px] font-bold">{control.label}</dt>
                        <dd className="text-ink text-sm font-extrabold break-words">
                          {raw ? propertyLabel(control, raw, locale) : '—'}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
              </div>
            )}
          </article>

          <aside className="flex flex-col gap-4">
            {images.length > 0 && (
              <section className="border-ink/10 bg-surface shadow-card rounded-[24px] border p-4">
                <h3 className="text-xs font-extrabold tracking-[0.1em] uppercase">{copy.photos}</h3>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {images.map((image) => {
                    const isMain = image.name === shownMain
                    return (
                      <div
                        key={image.name}
                        className={cn(
                          'relative aspect-[4/3] overflow-hidden rounded-xl border-2 bg-canvas',
                          isMain ? 'border-ink' : 'border-line',
                        )}
                      >
                        <AdThumbnail
                          image={imageSetFromUrl(image.previewUrl)}
                          className="size-full"
                        />
                        {isMain && (
                          <span className="border-ink bg-butter text-ink absolute top-1.5 left-1.5 rounded-full border px-2 py-0.5 text-[10px] font-extrabold">
                            {copy.mainPhoto}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section className="border-ink bg-butter/70 rounded-[24px] border-2 p-5">
              <h3 className="text-base font-extrabold tracking-[-0.02em]">
                {isEdit ? copy.editTitle : copy.postTitle}
              </h3>
              <p className="text-ink/75 mt-1.5 text-xs leading-relaxed font-semibold">
                {mk
                  ? 'Со потврда, огласот се испраќа до Reklama5 преку твојата сметка. Може да го уредиш или избришеш подоцна од „Мои огласи“.'
                  : 'On confirm, the ad is sent to Reklama5 through your account. You can edit or delete it later from “My ads”.'}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handlePublish()
                  }}
                  disabled={publishing || saveMutation.isPending}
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
                  onClick={() => setStep('edit')}
                  disabled={publishing}
                  className={cn(accountSecondaryButtonClass, 'w-full')}
                >
                  <ArrowLeft aria-hidden="true" className="size-4" />
                  {copy.backToEdit}
                </button>
              </div>
            </section>
          </aside>
        </div>
      </div>
    )
  }

  // ---------------------------------------------------------------------
  // Edit/create step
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

  const displayedImages = images
  const activeMain = headfile ?? displayedImages[0]?.name ?? null
  const uploadsPending = uploadingCount > 0
  const parentLabelFor = (control: AdFormControl): string => {
    if (!control.dependsOn) return ''
    return (
      schema?.controls.find((item) => item.key === control.dependsOn)?.label ?? control.dependsOn
    )
  }

  return (
    <div className="mx-auto w-full max-w-[1060px] px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
      <div ref={formTopRef} className="scroll-mt-24" />
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-cobalt inline-flex items-center gap-1.5 text-xs font-extrabold tracking-[0.14em] uppercase">
            <Sparkles aria-hidden="true" className="size-3.5" />
            {isEdit ? copy.editTitle : copy.postTitle}
          </p>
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
              className="text-cobalt inline-flex items-center gap-1 text-xs font-extrabold underline underline-offset-2"
            >
              <X aria-hidden="true" className="size-3.5" />
              {copy.clearDraft}
            </button>
          </div>
        </FormBanner>
      )}

      <div className="mt-6 flex flex-col gap-5">
        <SectionCard
          id="post-category-heading"
          step={1}
          icon={<PenSquare aria-hidden="true" className="size-5" />}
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
            <div className="mt-4">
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
              className="text-muted mt-4 flex items-center gap-2 text-xs font-semibold"
            >
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
              {mk ? 'Се вчитува формата за категоријата…' : 'Loading the form for this category…'}
            </output>
          )}

          {categoryId != null && formQuery.isError && (
            <div className="border-cobalt/25 bg-skyblock/35 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border p-3.5">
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
          <form
            noValidate
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              handlePreview()
            }}
            className="flex flex-col gap-5"
          >
            <SectionCard
              id="post-basics-heading"
              step={2}
              icon={<PenSquare aria-hidden="true" className="size-5" />}
              title={copy.basics}
              subtitle={copy.formSubtitle}
            >
              <div className="flex flex-col gap-4">
                <FormField
                  id="ad-title"
                  label={copy.title}
                  error={fieldErrors.adTitle}
                  hint={isEdit ? copy.titleLocked : undefined}
                  required
                >
                  <input
                    id="ad-title"
                    type="text"
                    value={values.adTitle}
                    onChange={(event) => {
                      if (isEdit) return
                      updateValues({ adTitle: event.target.value })
                      clearFieldError('adTitle')
                    }}
                    disabled={isEdit}
                    maxLength={AD_TITLE_MAX}
                    aria-invalid={Boolean(fieldErrors.adTitle) || undefined}
                    aria-describedby={
                      fieldErrors.adTitle ? 'ad-title-error' : isEdit ? 'ad-title-hint' : undefined
                    }
                    className={cn(accountInputClass, isEdit && 'bg-canvas/60 cursor-not-allowed')}
                  />
                </FormField>
                <FormField
                  id="ad-description"
                  label={copy.description}
                  error={fieldErrors.adDescription}
                  hint={`${values.adDescription.length}/${AD_DESCRIPTION_MAX}`}
                  required
                >
                  <textarea
                    id="ad-description"
                    value={values.adDescription}
                    onChange={(event) => {
                      updateValues({ adDescription: event.target.value })
                      clearFieldError('adDescription')
                    }}
                    rows={6}
                    maxLength={AD_DESCRIPTION_MAX}
                    aria-invalid={Boolean(fieldErrors.adDescription) || undefined}
                    aria-describedby={
                      fieldErrors.adDescription ? 'ad-description-error' : undefined
                    }
                    className={accountTextareaClass}
                  />
                </FormField>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                  <FormField id="ad-price" label={copy.price} error={fieldErrors.adPrice} required>
                    <input
                      id="ad-price"
                      type="text"
                      inputMode="decimal"
                      value={values.adPrice}
                      onChange={(event) => {
                        updateValues({ adPrice: event.target.value })
                        clearFieldError('adPrice')
                      }}
                      placeholder="0"
                      maxLength={24}
                      aria-invalid={Boolean(fieldErrors.adPrice) || undefined}
                      aria-describedby={fieldErrors.adPrice ? 'ad-price-error' : undefined}
                      className={cn(accountInputClass, 'tabular-nums')}
                    />
                  </FormField>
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
                          onClick={() => updateValues({ adCurrency: item.code })}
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
                </div>

                <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
                  <legend className="sr-only">{mk ? 'Тип на оглас' : 'Listing type'}</legend>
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
                        onChange={() => updateValues({ adType: item.value })}
                        className="sr-only"
                      />
                      {item.label}
                    </label>
                  ))}
                </fieldset>

                <div className="flex flex-wrap gap-2">
                  <CheckboxPill
                    id="ad-is-new"
                    checked={values.isNew}
                    onChange={(checked) => updateValues({ isNew: checked })}
                    label={copy.isNew}
                  />
                  <CheckboxPill
                    id="ad-is-trade"
                    checked={values.isTrade}
                    onChange={(checked) => updateValues({ isTrade: checked })}
                    label={copy.isTrade}
                  />
                  <CheckboxPill
                    id="ad-is-suggest"
                    checked={values.isSuggestPrice}
                    onChange={(checked) => updateValues({ isSuggestPrice: checked })}
                    label={copy.isSuggestPrice}
                  />
                  <CheckboxPill
                    id="ad-show-ddv"
                    checked={values.showDDV}
                    onChange={(checked) => updateValues({ showDDV: checked })}
                    label={copy.showDDV}
                  />
                  <CheckboxPill
                    id="ad-cargo-ready"
                    checked={values.cargoReady}
                    onChange={(checked) => updateValues({ cargoReady: checked })}
                    label={copy.cargoReady}
                  />
                </div>

                <FormField id="ad-youtube" label={copy.youtube} error={fieldErrors.adYoutubeLink}>
                  <input
                    id="ad-youtube"
                    type="url"
                    inputMode="url"
                    value={values.adYoutubeLink}
                    onChange={(event) => {
                      updateValues({ adYoutubeLink: event.target.value })
                      clearFieldError('adYoutubeLink')
                    }}
                    placeholder="https://"
                    maxLength={500}
                    className={accountInputClass}
                  />
                </FormField>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField id="ad-city" label={copy.city} error={fieldErrors.adCity} required>
                    <select
                      id="ad-city"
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
                  <FormField
                    id="ad-opstina"
                    label={copy.municipality}
                    error={fieldErrors.opstina}
                    required
                  >
                    <select
                      id="ad-opstina"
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
                </div>
              </div>
            </SectionCard>

            {schema.controls.length > 0 && (
              <SectionCard
                id="post-details-heading"
                step={3}
                icon={<Sparkles aria-hidden="true" className="size-5" />}
                title={copy.details}
                subtitle={copy.formSubtitle}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  {schema.controls.map((control) => {
                    const rawValue = values.properties[control.key] ?? ''
                    const options = adFormControlOptions(control, values)
                    const parentValue = control.dependsOn
                      ? (values.properties[control.dependsOn] ?? '')
                      : ''
                    const disabled = Boolean(control.dependsOn && !parentValue)
                    const error = fieldErrors[control.key]
                    const inputId = `ad-prop-${control.key}`
                    return (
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
                        className={control.display === 'combobox' ? 'sm:col-span-2' : undefined}
                      >
                        {control.kind === 'number' ? (
                          <input
                            id={inputId}
                            type="text"
                            inputMode="decimal"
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
                        ) : control.display === 'chips' && options.length <= 8 ? (
                          <div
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
                                    onChange={() => handlePropertyChange(control, option.value)}
                                    className="sr-only"
                                  />
                                  {selected && <Check aria-hidden="true" className="size-3.5" />}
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
                            error={error}
                          />
                        )}
                      </FormField>
                    )
                  })}
                </div>
              </SectionCard>
            )}

            <SectionCard
              id="post-photos-heading"
              step={schema.controls.length > 0 ? 4 : 3}
              icon={<ImagePlus aria-hidden="true" className="size-5" />}
              title={copy.photos}
              subtitle={copy.photoHint}
            >
              <div className="flex flex-col gap-3">
                {imageError && <FormBanner tone="error">{imageError}</FormBanner>}
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={fileInputRef}
                    id="ad-photos-input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={(event) => {
                      void handleFiles(event)
                    }}
                    disabled={uploadsPending || images.length >= AD_MAX_IMAGES}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadsPending || images.length >= AD_MAX_IMAGES}
                    className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
                  >
                    {uploadsPending ? (
                      <>
                        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                        {copy.uploading}
                      </>
                    ) : (
                      <>
                        <ImagePlus aria-hidden="true" className="size-4" />
                        {copy.addPhotos}
                      </>
                    )}
                  </button>
                  <span className="text-muted text-xs font-bold tabular-nums">
                    {images.length}/{AD_MAX_IMAGES}
                  </span>
                </div>

                {displayedImages.length === 0 ? (
                  <p className="border-ink/20 bg-canvas/50 text-muted rounded-2xl border border-dashed px-4 py-6 text-center text-sm font-semibold">
                    {copy.noPhotos}
                  </p>
                ) : (
                  <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {displayedImages.map((image, index) => {
                      const isMain = image.name === activeMain
                      return (
                        <li
                          key={image.name}
                          className={cn(
                            'bg-canvas relative overflow-hidden rounded-2xl border-2',
                            isMain ? 'border-ink shadow-tag' : 'border-line',
                          )}
                        >
                          <div className="relative aspect-[4/3]">
                            <AdThumbnail
                              image={imageSetFromUrl(image.previewUrl)}
                              className="size-full"
                            />
                            {isMain && (
                              <span className="border-ink bg-butter text-ink absolute top-2 left-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold">
                                <Star aria-hidden="true" className="size-3 fill-current" />
                                {copy.mainPhoto}
                              </span>
                            )}
                          </div>
                          <div className="border-line bg-surface/95 flex items-center justify-between gap-1 border-t p-1.5">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => moveImage(index, -1)}
                                disabled={index === 0}
                                aria-label={copy.moveLeft}
                                title={copy.moveLeft}
                                className="text-muted hover:text-ink hover:bg-canvas grid size-7 place-items-center rounded-full transition-colors disabled:opacity-30"
                              >
                                <ChevronLeft aria-hidden="true" className="size-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveImage(index, 1)}
                                disabled={index === displayedImages.length - 1}
                                aria-label={copy.moveRight}
                                title={copy.moveRight}
                                className="text-muted hover:text-ink hover:bg-canvas grid size-7 place-items-center rounded-full transition-colors disabled:opacity-30"
                              >
                                <ChevronRight aria-hidden="true" className="size-4" />
                              </button>
                            </div>
                            <div className="flex items-center gap-0.5">
                              {!isMain && (
                                <button
                                  type="button"
                                  onClick={() => setHeadfile(image.name)}
                                  aria-label={copy.setMain}
                                  title={copy.setMain}
                                  className="text-muted hover:text-ink hover:bg-butter/60 grid size-7 place-items-center rounded-full transition-colors"
                                >
                                  <Star aria-hidden="true" className="size-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => removeImage(index)}
                                aria-label={copy.removePhoto}
                                title={copy.removePhoto}
                                className="text-danger hover:bg-peachblock/60 grid size-7 place-items-center rounded-full transition-colors"
                              >
                                <Trash2 aria-hidden="true" className="size-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            </SectionCard>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p
                className={cn(
                  'inline-flex items-center gap-1.5 text-xs font-semibold',
                  !isEdit && effectiveDraftStatus === 'error' ? 'text-danger' : 'text-muted',
                )}
              >
                <Info aria-hidden="true" className="size-3.5" />
                {!isEdit && effectiveDraftStatus === 'saving'
                  ? copy.draftSaving
                  : !isEdit && effectiveDraftStatus === 'saved'
                    ? copy.draftSaved
                    : !isEdit && effectiveDraftStatus === 'error'
                      ? copy.draftNotSaved
                      : isEdit
                        ? copy.editSubtitle
                        : mk
                          ? 'Нацртот се зачувува локално додека пишуваш.'
                          : 'Saving your draft locally while you type.'}
              </p>
              <button
                type="submit"
                disabled={uploadsPending || images.length > AD_MAX_IMAGES}
                className={cn(accountPrimaryButtonClass, 'min-w-40')}
              >
                {copy.nextPreview}
                <ArrowRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
