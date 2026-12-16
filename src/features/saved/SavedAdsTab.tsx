import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Banknote,
  Bookmark,
  CalendarDays,
  Check,
  Clock,
  Folder,
  FolderHeart,
  FolderPlus,
  MapPin,
  NotebookPen,
  Search,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { AdActions } from '#/components/AdActions'
import { CategoryVisual } from '#/components/CategoryVisual'
import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { FormBanner } from '#/features/account/AccountUi'
import { useSavedItemActions } from '#/features/account/saved-actions'
import { curatedCategoryTitle, getCuratedCategory } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { formatAdAge, formatDate } from '#/lib/format'
import { adPrimaryImageSet } from '#/lib/images'
import type { Collection, SavedAd } from '#/lib/local-store'
import {
  setSavedAdCollections,
  setSavedAdNote,
  waitForLocalStorePersistence,
} from '#/lib/local-store'
import { useLocalPersistenceStatus } from '#/lib/use-local-store'

type NoteWriteState = 'idle' | 'saving' | 'saved' | 'error'

function SavedAdCard({
  savedAd,
  locale,
  collections,
  pending,
  onRemove,
}: {
  savedAd: SavedAd
  locale: Locale
  collections: Collection[]
  pending: boolean
  onRemove: () => void
}) {
  const displayCurrency = useDisplayCurrency()
  const mk = locale === 'mk'
  const ad = savedAd.ad
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const age = formatAdAge(ad, locale)
  const image = adPrimaryImageSet(ad)
  const [draft, setDraft] = useState<string | null>(null)
  const [noteWrite, setNoteWrite] = useState<NoteWriteState>('idle')
  const persistence = useLocalPersistenceStatus()
  const persistTokenRef = useRef(0)
  const note = draft ?? savedAd.note
  const trimmedDraft = draft === null ? savedAd.note : draft.trim().slice(0, 1000)
  const saving = (draft !== null && trimmedDraft !== savedAd.note) || noteWrite === 'saving'
  const recoveredError =
    noteWrite === 'error' && persistence.status === 'saved' && !persistence.pending
  const failed = !saving && noteWrite === 'error' && !recoveredError
  const showSaved =
    !saving &&
    !failed &&
    (noteWrite === 'saved' || recoveredError
      ? true
      : draft === null && trimmedDraft === savedAd.note && savedAd.note.length > 0)

  useEffect(() => {
    return () => {
      persistTokenRef.current += 1
    }
  }, [])

  const persistNote = useCallback(
    (value: string) => {
      const trimmed = value.trim().slice(0, 1000)
      if (trimmed === savedAd.note) return
      const token = persistTokenRef.current + 1
      persistTokenRef.current = token
      setNoteWrite('saving')
      setSavedAdNote(savedAd.ad.id, value)
      void waitForLocalStorePersistence().then((snapshot) => {
        if (persistTokenRef.current === token) {
          setNoteWrite(snapshot.status === 'error' ? 'error' : 'saved')
        }
        return undefined
      })
    },
    [savedAd.ad.id, savedAd.note],
  )

  useEffect(() => {
    if (draft === null) return undefined
    const timer = setTimeout(() => {
      persistNote(draft)
      setDraft(null)
    }, 400)
    return () => {
      clearTimeout(timer)
    }
  }, [draft, persistNote])

  const noteId = `saved-note-${ad.id}`

  function flushNote() {
    if (draft === null) return
    persistNote(draft)
    setDraft(null)
  }

  function toggleCollection(collectionId: string) {
    const next = savedAd.collectionIds.includes(collectionId)
      ? savedAd.collectionIds.filter((id) => id !== collectionId)
      : [...savedAd.collectionIds, collectionId]
    setSavedAdCollections(savedAd.ad.id, next)
  }

  const openLabel = `${mk ? 'Отвори оглас' : 'Open listing'}: ${ad.title}`

  return (
    <article className="rounded-card border-ink/10 bg-surface shadow-card flex flex-col gap-4 border p-4 sm:p-5">
      <div className="group relative flex flex-col gap-4 sm:flex-row">
        <Link
          to="/$locale/ad/$adId"
          params={{ locale, adId: String(ad.id) }}
          aria-label={openLabel}
          className="rounded-card absolute inset-0 focus-visible:outline-offset-2"
        >
          <span className="sr-only">{openLabel}</span>
        </Link>
        <div className="block w-full shrink-0 sm:w-44">
          <AdThumbnail
            image={image}
            className="border-ink/10 bg-line aspect-[4/3] w-full rounded-xl border"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="group-hover:text-cobalt min-w-0 text-[16px] leading-snug font-extrabold tracking-[-0.01em] transition-colors">
              <span className="line-clamp-2">{ad.title}</span>
            </h2>
            <div className="relative z-10 flex shrink-0 items-center gap-1.5">
              <AdActions ad={ad} locale={locale} variant="row" />
              <button
                type="button"
                onClick={onRemove}
                disabled={pending}
                aria-label={`${mk ? 'Избриши од зачувани' : 'Remove from saved'}: ${ad.title}`}
                title={mk ? 'Избриши од зачувани' : 'Remove from saved'}
                className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {pending ? (
                  <span
                    aria-hidden="true"
                    className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                  />
                ) : (
                  <Trash2 aria-hidden="true" className="size-4" />
                )}
              </button>
            </div>
          </div>

          <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] font-semibold">
            <span className="rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex items-center gap-1 border-2 px-2.5 py-0.5 text-xs font-extrabold tabular-nums">
              <Banknote aria-hidden="true" className="size-3.5" />
              {formatPriceInCurrency(ad.price, locale, displayCurrency)}
            </span>
            {categoryLabel && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <CategoryVisual
                  categoryId={ad.categoryId}
                  title={ad.categoryName ?? categoryLabel ?? ''}
                  size="2xs"
                  className="shrink-0"
                />
                <span className="truncate">{categoryLabel}</span>
              </span>
            )}
            {ad.cityName && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                <span className="truncate">{ad.cityName}</span>
              </span>
            )}
            {age && (
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                {age}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Зачувано' : 'Saved'} {formatDate(savedAd.savedAt, locale)}
            </span>
          </div>

          {ad.specs.length > 0 && (
            <p className="text-muted mt-1.5 line-clamp-1 text-xs font-medium">
              {ad.specs.join(' · ')}
            </p>
          )}
        </div>
      </div>

      <div className="border-line/70 grid gap-4 border-t pt-4 lg:grid-cols-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={noteId}
              className="text-muted inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] uppercase"
            >
              <NotebookPen aria-hidden="true" className="size-3.5" />
              {mk ? 'Белешка' : 'Note'}
            </label>
            <output
              aria-live="polite"
              className={cn(
                'inline-flex items-center gap-1 text-[11px] font-bold',
                failed ? 'text-danger' : showSaved ? 'text-success' : 'text-muted',
              )}
            >
              {saving ? (
                <>
                  <Clock aria-hidden="true" className="size-3" />
                  {mk ? 'Се зачувува…' : 'Saving…'}
                </>
              ) : failed ? (
                <>
                  <TriangleAlert aria-hidden="true" className="size-3" />
                  {mk ? 'Не е зачувано на уредов' : 'Not saved on this device'}
                </>
              ) : showSaved ? (
                <>
                  <Check aria-hidden="true" className="size-3" />
                  {mk ? 'Зачувано' : 'Saved'}
                </>
              ) : null}
            </output>
          </div>
          <textarea
            id={noteId}
            value={note}
            onChange={(event) => {
              setDraft(event.target.value)
            }}
            onBlur={flushNote}
            maxLength={1000}
            rows={3}
            placeholder={
              mk
                ? 'Пр. Договори цена, провери сервисна книшка…'
                : 'E.g. negotiate price, check service history…'
            }
            className="border-line bg-canvas/50 text-ink placeholder:text-muted/70 focus:border-cobalt mt-2 w-full resize-y rounded-xl border px-3 py-2 text-sm leading-relaxed transition-colors"
          />
          <p className="text-muted/80 mt-1 text-right text-[11px] font-semibold tabular-nums">
            {note.length} / 1000
          </p>
        </div>

        <div className="min-w-0">
          <span className="text-muted inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] uppercase">
            <FolderHeart aria-hidden="true" className="size-3.5" />
            {mk ? 'Колекции' : 'Collections'}
          </span>
          {collections.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {collections.map((collection) => {
                const active = savedAd.collectionIds.includes(collection.id)
                return (
                  <button
                    key={collection.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      toggleCollection(collection.id)
                    }}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors focus-visible:outline-offset-2',
                      active
                        ? 'border-ink bg-lilacblock/70 text-ink shadow-tag'
                        : 'border-line bg-canvas/60 text-ink/80 hover:border-ink hover:bg-lilacblock/30',
                    )}
                  >
                    {active ? (
                      <Check aria-hidden="true" className="size-3.5 shrink-0" />
                    ) : (
                      <Folder aria-hidden="true" className="size-3.5 shrink-0" />
                    )}
                    <span className="truncate">{collection.name}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="text-muted mt-2 text-xs leading-relaxed font-medium">
              {mk ? 'Сè уште нема колекции.' : 'No collections yet.'}{' '}
              <Link
                to="/$locale/saved"
                params={{ locale }}
                search={{ tab: 'collections' }}
                className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1 font-bold underline underline-offset-2"
              >
                <FolderPlus aria-hidden="true" className="size-3.5" />
                {mk ? 'Направи колекција' : 'Create a collection'}
              </Link>
            </p>
          )}
        </div>
      </div>
    </article>
  )
}

export function SavedAdsTab({
  locale,
  savedAds,
  collections,
}: {
  locale: Locale
  savedAds: Record<string, SavedAd>
  collections: Record<string, Collection>
}) {
  const mk = locale === 'mk'
  const actions = useSavedItemActions(locale)
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const items = Object.values(savedAds).toSorted((a, b) => b.savedAt.localeCompare(a.savedAt))
  const collectionList = Object.values(collections).toSorted((a, b) =>
    a.name.localeCompare(b.name, 'mk'),
  )

  async function handleRemove(savedAd: SavedAd) {
    if (pendingId !== null) return
    setError('')
    setNotice('')
    setPendingId(savedAd.ad.id)
    const result = await actions.removeFavorite(savedAd.ad.id)
    if (result.ok) {
      setNotice(
        result.alertRemoved
          ? mk
            ? 'Огласот е отстранет од зачувани, а известувањето за цената е исклучено.'
            : 'Listing removed from saved and its price alert turned off.'
          : mk
            ? 'Огласот е отстранет од зачувани.'
            : 'Listing removed from saved.',
      )
    } else {
      setError(
        mk
          ? 'Не може да се отстрани огласот. Пробај повторно.'
          : 'Could not remove the saved listing. Try again.',
      )
    }
    setPendingId(null)
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {error && <FormBanner tone="error">{error}</FormBanner>}
        {notice && <FormBanner tone="success">{notice}</FormBanner>}
        <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
          <span className="border-ink bg-butter shadow-tag grid size-14 -rotate-2 place-items-center rounded-2xl border-2">
            <Bookmark aria-hidden="true" className="size-6" />
          </span>
          <div className="max-w-md">
            <h2 className="text-xl font-extrabold tracking-[-0.02em]">
              {mk ? 'Сè уште нема зачувани огласи.' : 'No saved listings yet.'}
            </h2>
            <p className="text-muted mt-2 text-sm leading-relaxed">
              {mk
                ? 'Притисни на иконата за зачувување на кој било оглас за да го најдеш овде — со белешки и колекции.'
                : 'Tap the save icon on any listing to find it here — with notes and collections.'}
            </p>
          </div>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{}}
            className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
          >
            <Search aria-hidden="true" className="size-4" />
            {mk ? 'Пребарај огласи' : 'Browse listings'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <FormBanner tone="error">{error}</FormBanner>}
      {notice && <FormBanner tone="success">{notice}</FormBanner>}
      {items.map((savedAd) => (
        <SavedAdCard
          key={savedAd.ad.id}
          savedAd={savedAd}
          locale={locale}
          collections={collectionList}
          pending={pendingId === savedAd.ad.id}
          onRemove={() => {
            void handleRemove(savedAd)
          }}
        />
      ))}
    </div>
  )
}
