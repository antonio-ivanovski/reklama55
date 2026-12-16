import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  FolderHeart,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  Images,
  NotebookPen,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { formatDate } from '#/lib/format'
import type { Collection, SavedAd } from '#/lib/local-store'
import {
  createCollection,
  deleteCollection,
  renameCollection,
  setSavedAdCollections,
} from '#/lib/local-store'

function nameError(locale: Locale): string {
  return locale === 'mk'
    ? 'Името мора да има меѓу 2 и 60 знаци.'
    : 'Name must be between 2 and 60 characters.'
}

function CollectionCard({
  collection,
  locale,
  ads,
}: {
  collection: Collection
  locale: Locale
  ads: SavedAd[]
}) {
  const displayCurrency = useDisplayCurrency()
  const mk = locale === 'mk'
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(collection.name)
  const [renameError, setRenameError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const count = ads.length
  const renameInputId = `rename-collection-${collection.id}`

  function startEditing() {
    setName(collection.name)
    setRenameError('')
    setEditing(true)
  }

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed.length < 2 || trimmed.length > 60) {
      setRenameError(nameError(locale))
      return
    }
    try {
      renameCollection(collection.id, trimmed)
      setEditing(false)
      setRenameError('')
    } catch {
      setRenameError(nameError(locale))
    }
  }

  return (
    <article className="rounded-card border-ink/10 bg-surface shadow-card border p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="border-ink bg-lilacblock/70 shadow-tag grid size-10 shrink-0 -rotate-1 place-items-center rounded-xl border-2">
            <FolderHeart aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            {editing ? (
              <form onSubmit={submitRename} className="flex flex-wrap items-center gap-1.5">
                <label htmlFor={renameInputId} className="sr-only">
                  {mk ? 'Ново име на колекцијата' : 'New collection name'}
                </label>
                <input
                  id={renameInputId}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value)
                    setRenameError('')
                  }}
                  maxLength={60}
                  className="border-line bg-canvas/50 text-ink focus:border-cobalt h-9 min-w-0 flex-1 rounded-full border px-3.5 text-sm font-bold transition-colors"
                />
                <button
                  type="submit"
                  aria-label={mk ? 'Зачувај име' : 'Save name'}
                  title={mk ? 'Зачувај' : 'Save'}
                  className="bg-ink text-surface hover:bg-cobalt inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-offset-2"
                >
                  <Check aria-hidden="true" className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false)
                    setRenameError('')
                  }}
                  aria-label={mk ? 'Откажи' : 'Cancel'}
                  title={mk ? 'Откажи' : 'Cancel'}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
                {renameError && (
                  <p role="alert" className="text-danger basis-full text-xs font-bold">
                    {renameError}
                  </p>
                )}
              </form>
            ) : (
              <h2 className="text-[17px] leading-snug font-extrabold tracking-[-0.01em] break-words">
                {collection.name}
              </h2>
            )}
            <p className="text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
              <span className="inline-flex items-center gap-1">
                <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
                {formatDate(collection.createdAt, locale)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Images aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                {count}{' '}
                {mk ? (count === 1 ? 'оглас' : 'огласи') : count === 1 ? 'listing' : 'listings'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {!editing && (
            <button
              type="button"
              onClick={startEditing}
              aria-label={`${mk ? 'Преименувај колекција' : 'Rename collection'}: ${collection.name}`}
              title={mk ? 'Преименувај' : 'Rename'}
              className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/40 inline-flex size-9 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(true)
              }}
              aria-label={`${mk ? 'Избриши колекција' : 'Delete collection'}: ${collection.name}`}
              title={mk ? 'Избриши колекција' : 'Delete collection'}
              className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-9 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          ) : (
            <span className="border-danger/40 bg-peachblock/50 inline-flex items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-2.5">
              <span className="text-ink text-xs font-bold">
                {mk ? 'Избриши колекција?' : 'Delete collection?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  deleteCollection(collection.id)
                }}
                className="bg-danger inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold text-white transition-opacity hover:opacity-90 focus-visible:outline-offset-2"
              >
                <Check aria-hidden="true" className="size-3.5" />
                {mk ? 'Избриши' : 'Delete'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDelete(false)
                }}
                aria-label={mk ? 'Откажи' : 'Cancel'}
                title={mk ? 'Откажи' : 'Cancel'}
                className="text-ink hover:bg-surface inline-flex size-8 items-center justify-center rounded-full transition-colors focus-visible:outline-offset-2"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </span>
          )}
        </div>
      </div>

      {ads.length === 0 ? (
        <div className="border-line bg-canvas/40 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-4 py-3">
          <p className="text-muted inline-flex items-center gap-2 text-xs font-semibold">
            <FolderOpen aria-hidden="true" className="size-4 shrink-0" />
            {mk ? 'Сè уште нема огласи во оваа колекција.' : 'No listings in this collection yet.'}
          </p>
          <Link
            to="/$locale/saved"
            params={{ locale }}
            search={{ tab: 'ads' }}
            className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1 text-xs font-bold underline underline-offset-2"
          >
            {mk ? 'Додај од зачувани огласи' : 'Add from saved listings'}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {ads.map((saved) => {
            const ad = saved.ad
            return (
              <li
                key={ad.id}
                className="border-line/80 bg-canvas/40 flex items-center gap-3 rounded-xl border p-2.5"
              >
                <Link
                  to="/$locale/ad/$adId"
                  params={{ locale, adId: String(ad.id) }}
                  className="border-ink/10 bg-line block size-14 shrink-0 overflow-hidden rounded-lg border"
                >
                  {ad.imageUrl ? (
                    <img
                      src={ad.imageUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <span className="pattern-grid bg-mintblock/50 block size-full" />
                  )}
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    to="/$locale/ad/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    className="hover:text-cobalt block truncate text-sm font-bold transition-colors"
                  >
                    {ad.title}
                  </Link>
                  <div className="text-muted mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Banknote aria-hidden="true" className="size-3.5 shrink-0" />
                      {formatPriceInCurrency(ad.price, locale, displayCurrency)}
                    </span>
                    {saved.note && (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <NotebookPen aria-hidden="true" className="size-3.5 shrink-0" />
                        <span className="truncate">{saved.note}</span>
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSavedAdCollections(
                      ad.id,
                      saved.collectionIds.filter((id) => id !== collection.id),
                    )
                  }}
                  aria-label={`${mk ? 'Отстрани од колекција' : 'Remove from collection'}: ${ad.title}`}
                  title={mk ? 'Отстрани од колекција' : 'Remove from collection'}
                  className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
                >
                  <FolderMinus aria-hidden="true" className="size-4" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </article>
  )
}

export function SavedCollectionsTab({
  locale,
  collections,
  savedAds,
}: {
  locale: Locale
  collections: Record<string, Collection>
  savedAds: Record<string, SavedAd>
}) {
  const mk = locale === 'mk'
  const [newName, setNewName] = useState('')
  const [createError, setCreateError] = useState('')
  const items = Object.values(collections).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
  const allSaved = Object.values(savedAds).toSorted((a, b) => b.savedAt.localeCompare(a.savedAt))

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = newName.trim()
    if (trimmed.length < 2 || trimmed.length > 60) {
      setCreateError(nameError(locale))
      return
    }
    try {
      createCollection(trimmed)
      setNewName('')
      setCreateError('')
    } catch {
      setCreateError(nameError(locale))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        onSubmit={handleCreate}
        className="rounded-card border-ink/10 bg-surface shadow-card flex flex-wrap items-end gap-3 border p-4 sm:p-5"
      >
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <label
            htmlFor="new-collection-name"
            className="text-muted inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] uppercase"
          >
            <FolderPlus aria-hidden="true" className="size-3.5" />
            {mk ? 'Нова колекција' : 'New collection'}
          </label>
          <input
            id="new-collection-name"
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value)
              setCreateError('')
            }}
            maxLength={60}
            placeholder={mk ? 'Пр. Викенд во Охрид' : 'E.g. Weekend in Ohrid'}
            aria-invalid={createError ? true : undefined}
            aria-describedby={createError ? 'new-collection-error' : undefined}
            className="border-line bg-canvas/50 text-ink placeholder:text-muted/70 focus:border-cobalt mt-2 h-11 w-full rounded-full border px-4 text-sm font-semibold transition-colors"
          />
        </div>
        <button
          type="submit"
          className="bg-ink text-surface hover:bg-cobalt inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors focus-visible:outline-offset-2"
        >
          <FolderPlus aria-hidden="true" className="size-4" />
          {mk ? 'Создај колекција' : 'Create collection'}
        </button>
        {createError && (
          <p
            id="new-collection-error"
            role="alert"
            className="text-danger basis-full text-xs font-bold"
          >
            {createError}
          </p>
        )}
      </form>

      {items.length === 0 ? (
        <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-4 border border-dashed px-6 py-12 text-center">
          <span className="border-ink bg-butter shadow-tag grid size-14 -rotate-2 place-items-center rounded-2xl border-2">
            <FolderOpen aria-hidden="true" className="size-6" />
          </span>
          <div className="max-w-md">
            <h2 className="text-xl font-extrabold tracking-[-0.02em]">
              {mk ? 'Нема колекции.' : 'No collections yet.'}
            </h2>
            <p className="text-muted mt-2 text-sm leading-relaxed">
              {mk
                ? 'Групирај зачувани огласи во колекции како „Викенд во Охрид“ или „Кандидати за кола“.'
                : 'Group saved listings into collections like “Weekend in Ohrid” or “Car shortlist”.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((collection) => (
            <CollectionCard
              key={collection.id}
              collection={collection}
              locale={locale}
              ads={allSaved.filter((saved) => saved.collectionIds.includes(collection.id))}
            />
          ))}
        </div>
      )}
    </div>
  )
}
