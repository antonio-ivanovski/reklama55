import { ImagePlus, LoaderCircle, PenSquare, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { accountErrorCode } from '#/lib/account-client'
import type { AdDraftSuggestion, AdProgress, AdDraftRequest } from '#/lib/ad-drafting'
import type { AdFormImage } from '#/lib/ad-form'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { imageSetFromUrl } from '#/lib/images'

import {
  FormBanner,
  FormField,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
  accountTextareaClass,
} from './AccountUi'
import { AdClarification } from './AdClarification'

const NOTE_MAX = 2000
const MAX_PHOTOS = 3

interface DraftStartCopy {
  heading: string
  intro: string
  noteLabel: string
  notePlaceholder: string
  usePhotos: string
  photosHeading: string
  photosOff: string
  noSendablePhotos: string
  noPhotos: string
  noLocalCopy: string
  restoredMissing: string
  selectPhoto: string
  maxPhotosHint: string
  disclosure: string
  draftAction: string
  drafting: string
  sendingStatus: string
  cancel: string
  manual: string
  error: string
}

function copyFor(locale: Locale): DraftStartCopy {
  if (locale === 'en') {
    return {
      heading: 'Create an ad with AI',
      intro: 'A few words are enough.',
      noteLabel: 'What are you selling?',
      notePlaceholder:
        'E.g. Selling a 2018 Toyota Corolla, 120,000 km, petrol, great condition, Skopje…',
      usePhotos: 'Use photos to autofill the ad',
      photosHeading: 'Selected photos',
      photosOff: 'Only your description will be used.',
      noSendablePhotos: 'You can continue with your description alone.',
      noPhotos: 'Add a photo or a short description.',
      noLocalCopy: 'Not selected',
      restoredMissing: 'Add earlier photos again to use them with AI.',
      selectPhoto: 'Select photo',
      maxPhotosHint: `You can select up to ${MAX_PHOTOS} photos. Uncheck one to choose another.`,
      disclosure: 'You can review and change everything before publishing.',
      draftAction: 'Create with AI',
      drafting: 'Preparing your ad…',
      sendingStatus: 'Checking the details…',
      cancel: 'Cancel',
      manual: 'Fill in manually',
      error: 'We could not prepare your ad. Try again or fill it in manually.',
    }
  }
  return {
    heading: 'Креирај оглас со AI',
    intro: 'Опиши накратко, со свои зборови.',
    noteLabel: 'Што продаваш?',
    notePlaceholder:
      'Пр. Продавам Toyota Corolla 2018, 120.000 км, бензин, одлична состојба, Скопје…',
    usePhotos: 'Користи ги фотографиите за автоматско пополнување на огласот',
    photosHeading: 'Избрани фотографии',
    photosOff: 'Ќе се користи само описот.',
    noSendablePhotos: 'Можеш да продолжиш само со описот.',
    noPhotos: 'Додај фотографија или напиши краток опис.',
    noLocalCopy: 'Не е избрана',
    restoredMissing: 'Додај ги повторно претходните фотографии за да ги користиш со AI.',
    selectPhoto: 'Избери фотографија',
    maxPhotosHint: `Можеш да избереш најмногу ${MAX_PHOTOS} слики. Отштиклирај една за да избереш друга.`,
    disclosure: 'Пред објавување можеш да провериш и измениш сè.',
    draftAction: 'Креирај со AI',
    drafting: 'Го подготвуваме огласот…',
    sendingStatus: 'Ги разгледуваме деталите…',
    cancel: 'Откажи',
    manual: 'Пополни рачно',
    error: 'Не успеавме да го подготвиме огласот. Пробај повторно или пополни рачно.',
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

export type AdDraftRequestInput = AdDraftRequest

export type AdDraftRequester = (input: AdDraftRequestInput) => Promise<AdDraftSuggestion>

async function requestDraftFromClient(input: AdDraftRequestInput): Promise<AdDraftSuggestion> {
  const { requestAdDraft } = await import('#/lib/ad-drafting')
  return requestAdDraft(input)
}

export interface AdDraftStartProps {
  locale: Locale
  note: string
  onNote: (note: string) => void
  images: AdFormImage[]
  thumbnails: ReadonlyMap<string, File>
  disabled: boolean
  onManual: () => void
  onDraft: (suggestion: AdDraftSuggestion) => void
  /** Optional injection point for tests or alternate draft transports. */
  requestDraft?: AdDraftRequester
  /** Notifies the parent when a draft request starts or stops. */
  onGeneratingChange?: (generating: boolean) => void
  /** Disables only draft/manual actions (e.g. while photos upload), not the note. */
  actionsDisabled?: boolean
}

export function AdDraftStart({
  locale,
  note,
  onNote,
  images,
  thumbnails,
  disabled,
  onManual,
  onDraft,
  requestDraft = requestDraftFromClient,
  onGeneratingChange,
  actionsDisabled = false,
}: AdDraftStartProps) {
  const copy = copyFor(locale)
  const visibleNote = note.slice(0, NOTE_MAX)
  const availableNames = images
    .filter((image) => thumbnails.has(image.name))
    .map((image) => image.name)

  const [photosEnabled, setPhotosEnabled] = useState(true)
  const [selectedNames, setSelectedNames] = useState<Set<string>>(
    () => new Set(availableNames.slice(0, MAX_PHOTOS)),
  )
  const [generating, setGenerating] = useState(false)
  const [stage, setStage] = useState<AdProgress>('identify')
  const [pending, setPending] = useState<AdDraftSuggestion | null>(null)
  const [error, setError] = useState('')
  const knownAvailableRef = useRef<Set<string>>(new Set(availableNames))
  const requestIdRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const generatingRef = useRef(false)
  const onGeneratingChangeRef = useRef(onGeneratingChange)

  useEffect(() => {
    onGeneratingChangeRef.current = onGeneratingChange
  }, [onGeneratingChange])

  useEffect(() => {
    const available = images
      .filter((image) => thumbnails.has(image.name))
      .map((image) => image.name)
    const known = knownAvailableRef.current
    knownAvailableRef.current = new Set(available)
    setSelectedNames((previous) => {
      const next = new Set<string>()
      for (const name of available) {
        if (previous.has(name) && next.size < MAX_PHOTOS) next.add(name)
      }
      if (next.size < MAX_PHOTOS) {
        for (const name of available) {
          if (next.size >= MAX_PHOTOS) break
          if (!known.has(name) && !next.has(name)) next.add(name)
        }
      }
      if (next.size === previous.size && [...next].every((name) => previous.has(name))) {
        return previous
      }
      return next
    })
  }, [images, thumbnails])

  useEffect(
    () => () => {
      requestIdRef.current += 1
      controllerRef.current?.abort()
      generatingRef.current = false
      onGeneratingChangeRef.current?.(false)
    },
    [],
  )

  const selectedFiles: File[] = []
  if (photosEnabled) {
    for (const image of images) {
      if (selectedFiles.length >= MAX_PHOTOS) break
      if (!selectedNames.has(image.name)) continue
      const file = thumbnails.get(image.name)
      if (file) selectedFiles.push(file)
    }
  }
  const availableSelectedCount = availableNames.filter((name) => selectedNames.has(name)).length
  const visibleSelectedCount = photosEnabled ? selectedFiles.length : 0
  const atLimit = availableSelectedCount >= MAX_PHOTOS
  const hasAvailablePhotos = availableNames.length > 0
  const hasUnavailablePhotos = images.some((image) => !thumbnails.has(image.name))
  const trimmedNote = visibleNote.trim()
  const controlsLocked = disabled || generating
  const canDraft =
    !disabled &&
    !actionsDisabled &&
    !generating &&
    (trimmedNote.length > 0 || selectedFiles.length > 0)
  const photoStatus = !photosEnabled
    ? copy.photosOff
    : images.length === 0
      ? null
      : hasAvailablePhotos
        ? null
        : copy.noSendablePhotos

  function togglePhoto(name: string) {
    setSelectedNames((previous) => {
      if (previous.has(name)) {
        const next = new Set(previous)
        next.delete(name)
        return next
      }
      const next = new Set<string>()
      for (const item of availableNames) {
        if (previous.has(item)) next.add(item)
      }
      if (next.size >= MAX_PHOTOS) return previous
      next.add(name)
      return next
    })
  }

  function updateGenerating(next: boolean) {
    if (generatingRef.current === next) return
    generatingRef.current = next
    setGenerating(next)
    onGeneratingChangeRef.current?.(next)
  }

  function handleCancel() {
    requestIdRef.current += 1
    controllerRef.current?.abort()
    controllerRef.current = null
    updateGenerating(false)
    setPending(null)
    setError('')
  }

  async function handleDraft(answers?: string) {
    if (!canDraft || generatingRef.current) return
    setStage('identify')
    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    updateGenerating(true)
    setError('')
    let suggestion: AdDraftSuggestion
    try {
      suggestion = await requestDraft({
        locale,
        note: trimmedNote,
        photos: selectedFiles,
        signal: controller.signal,
        answers,
        onProgress: (next) => {
          if (requestIdRef.current === requestId) setStage(next)
        },
      })
    } catch (caught) {
      if (requestIdRef.current !== requestId || controller.signal.aborted) return
      controllerRef.current = null
      if (pending) {
        generatingRef.current = false
        setGenerating(false)
      } else updateGenerating(false)
      if (!isAbortError(caught)) {
        const code = accountErrorCode(caught)
        const mk = locale === 'mk'
        if (code === 'FORM_NOT_FOUND') {
          setError(
            mk
              ? 'Додај повеќе детали или избери категорија рачно.'
              : 'Add more details or choose a category manually.',
          )
        } else if (code === 'RATE_LIMITED') {
          setError(
            mk
              ? 'Пробај повторно за една минута или пополни рачно.'
              : 'Try again in a minute or fill in manually.',
          )
        } else setError(copy.error)
      }
      return
    }
    if (requestIdRef.current !== requestId || controller.signal.aborted) return
    controllerRef.current = null
    if (!answers && suggestion.questions?.length) {
      setPending(suggestion)
      setGenerating(false)
      generatingRef.current = false
      return
    }
    updateGenerating(false)
    setPending(null)
    onDraft(suggestion)
  }

  const mk = locale === 'mk'
  const progress = generating && (
    <output className="bg-skyblock/40 text-cobalt flex flex-col gap-1 rounded-xl px-4 py-3 text-sm font-bold">
      {stage !== 'identify' && (
        <span className="text-muted text-xs">
          {mk ? 'Категоријата е избрана' : 'Category identified'}
        </span>
      )}
      <span className="inline-flex items-center gap-2">
        <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
        {stage === 'research'
          ? mk
            ? 'Го проверуваме моделот…'
            : 'Checking the model…'
          : stage === 'compose'
            ? mk
              ? 'Ги подготвуваме насловот и описот…'
              : 'Writing the title and description…'
            : copy.sendingStatus}
      </span>
    </output>
  )
  if (pending?.questions)
    return (
      <div className="space-y-3">
        <AdClarification
          locale={locale}
          questions={pending.questions}
          disabled={controlsLocked || actionsDisabled}
          onContinue={(answers) => {
            const question = pending.questions?.[0]
            const model = answers.model?.[1]
            if (
              pending.categoryId === 24 &&
              question?.kind === 'model' &&
              question.brand &&
              model &&
              Object.keys(answers).length === 1
            ) {
              const index = question.models?.indexOf(model) ?? -1
              const id = question.carModelIds?.[index]
              if (id) {
                setPending(null)
                onGeneratingChangeRef.current?.(false)
                onDraft({
                  ...pending,
                  questions: undefined,
                  values: {
                    ...pending.values,
                    adTitle: `${question.brand} ${model}`,
                    properties: { ...pending.values.properties, f32: id },
                  },
                })
                return
              }
            }
            void handleDraft(JSON.stringify(answers))
          }}
          onSkip={() => {
            setPending(null)
            onGeneratingChangeRef.current?.(false)
            onDraft(pending)
          }}
        />
        {progress}
        {error && <FormBanner tone="error">{error}</FormBanner>}
        <button
          type="button"
          className={accountSecondaryButtonClass}
          onClick={() => {
            if (generating) {
              handleCancel()
              return
            }
            setPending(null)
            onGeneratingChangeRef.current?.(false)
            setError('')
          }}
        >
          {generating ? copy.cancel : mk ? 'Назад' : 'Back'}
        </button>
      </div>
    )

  return (
    <section
      aria-labelledby="ad-draft-heading"
      className="border-ink/10 bg-surface shadow-card rounded-[24px] border p-5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="border-ink bg-butter shadow-tag grid size-11 shrink-0 -rotate-1 place-items-center rounded-2xl border-2"
        >
          <Sparkles className="size-5" />
        </span>
        <div className="min-w-0">
          <h2
            id="ad-draft-heading"
            className="font-display mt-1 text-lg font-extrabold tracking-[-0.02em] sm:text-xl"
          >
            {copy.heading}
          </h2>
          <p className="text-muted mt-1.5 text-xs leading-relaxed font-semibold sm:text-sm">
            {copy.intro}
          </p>
        </div>
      </div>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void handleDraft()
        }}
        className="mt-5 flex flex-col gap-4"
      >
        <FormField
          id="ad-draft-note"
          label={copy.noteLabel}
          hint={`${visibleNote.length}/${NOTE_MAX}`}
        >
          <textarea
            id="ad-draft-note"
            name="ad-draft-note"
            autoComplete="off"
            value={visibleNote}
            onChange={(event) => onNote(event.target.value.slice(0, NOTE_MAX))}
            disabled={controlsLocked}
            rows={4}
            maxLength={NOTE_MAX}
            placeholder={copy.notePlaceholder}
            aria-describedby="ad-draft-note-hint"
            className={accountTextareaClass}
          />
        </FormField>

        <div className="border-line bg-canvas/50 rounded-2xl border p-3.5 sm:p-4">
          <label
            htmlFor="ad-draft-use-photos"
            className={cn(
              'border-line bg-surface flex items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-colors',
              controlsLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-ink',
            )}
          >
            <input
              id="ad-draft-use-photos"
              name="ad-draft-use-photos"
              type="checkbox"
              checked={photosEnabled}
              onChange={(event) => setPhotosEnabled(event.target.checked)}
              disabled={controlsLocked}
              className="accent-ink mt-0.5 size-4 shrink-0"
            />
            <span className="text-ink flex min-w-0 items-start gap-2 text-sm leading-snug font-bold">
              <ImagePlus aria-hidden="true" className="text-cobalt mt-0.5 size-4 shrink-0" />
              <span>{copy.usePhotos}</span>
            </span>
          </label>

          {images.length > 0 && (
            <div className="mt-3.5 flex items-center justify-between gap-2">
              <h3 className="text-ink text-xs font-extrabold tracking-[0.08em] uppercase">
                {copy.photosHeading}
              </h3>
              <span
                aria-live="polite"
                className="border-line bg-surface text-muted rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums"
              >
                {visibleSelectedCount}/{MAX_PHOTOS}
              </span>
            </div>
          )}
          {photoStatus && (
            <p className="text-muted mt-1 text-xs leading-relaxed font-semibold">{photoStatus}</p>
          )}

          {images.length > 0 && (
            <ul
              className={cn(
                'm-0 mt-3 grid list-none grid-cols-3 gap-2 p-0',
                !photosEnabled && 'opacity-60',
              )}
            >
              {images.map((image, index) => {
                const available = thumbnails.has(image.name)
                if (!available) {
                  return (
                    <li
                      key={image.name}
                      className="border-line bg-canvas relative overflow-hidden rounded-xl border-2 border-dashed opacity-75"
                    >
                      <AdThumbnail
                        image={imageSetFromUrl(image.previewUrl)}
                        className="aspect-[4/3] w-full"
                        sizes="140px"
                      />
                      <span className="bg-surface/95 text-muted absolute inset-x-1 bottom-1 rounded-md px-1.5 py-0.5 text-center text-[10px] leading-tight font-bold">
                        {copy.noLocalCopy}
                      </span>
                    </li>
                  )
                }
                const checked = photosEnabled && selectedNames.has(image.name)
                return (
                  <li key={image.name}>
                    <label
                      className={cn(
                        'relative block overflow-hidden rounded-xl border-2 transition-colors',
                        checked ? 'border-ink bg-butter/40' : 'border-line bg-canvas',
                        photosEnabled && !controlsLocked
                          ? 'cursor-pointer hover:border-ink/60'
                          : 'cursor-not-allowed',
                      )}
                      title={photosEnabled && !checked && atLimit ? copy.maxPhotosHint : undefined}
                    >
                      <AdThumbnail
                        image={imageSetFromUrl(image.previewUrl)}
                        className="aspect-[4/3] w-full"
                        sizes="140px"
                      />
                      <span className="border-ink bg-surface shadow-tag-sm absolute top-1.5 left-1.5 z-10 grid size-6 place-items-center rounded-md border-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePhoto(image.name)}
                          disabled={controlsLocked || !photosEnabled || (!checked && atLimit)}
                          aria-label={`${copy.selectPhoto} ${index + 1}`}
                          className="accent-ink size-4 cursor-pointer disabled:cursor-not-allowed"
                        />
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}

          {hasUnavailablePhotos && (
            <p className="text-muted mt-2 text-[11px] leading-relaxed font-semibold">
              {copy.restoredMissing}
            </p>
          )}
        </div>

        <p className="text-muted text-xs font-semibold">{copy.disclosure}</p>

        {error && <FormBanner tone="error">{error}</FormBanner>}

        {progress}

        {!canDraft && !generating && !disabled && !actionsDisabled && !photoStatus && (
          <p className="text-muted m-0 text-xs font-semibold">{copy.noPhotos}</p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={onManual}
            disabled={controlsLocked || actionsDisabled}
            className={accountSecondaryButtonClass}
          >
            <PenSquare aria-hidden="true" className="size-4" />
            {copy.manual}
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {generating && (
              <button type="button" onClick={handleCancel} className={accountSecondaryButtonClass}>
                <X aria-hidden="true" className="size-4" />
                {copy.cancel}
              </button>
            )}
            <button
              type="submit"
              disabled={!canDraft}
              aria-busy={generating || undefined}
              className={cn(accountPrimaryButtonClass, 'min-w-40')}
            >
              {generating ? (
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Sparkles aria-hidden="true" className="size-4" />
              )}
              {generating ? copy.drafting : copy.draftAction}
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}
