import { useQueryClient } from '@tanstack/react-query'
import { Bookmark, BookmarkCheck, Check, CircleAlert, GitCompareArrows, Share2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useAccountSession } from '#/features/account/use-account'
import { accountKeys, addFavoriteRequest, removeFavoriteRequest } from '#/lib/account-client'
import { cn } from '#/lib/cn'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import {
  addSavedAd,
  MAX_COMPARE,
  removeSavedAd,
  setSavedAdCollections,
  setSavedAdNote,
  toggleCompare,
  toggleSavedAd,
} from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

export type AdActionVariant = 'row' | 'card' | 'detail' | 'icon'

interface ActionButtonProps {
  ad: AdSummary
  locale: Locale
  variant?: AdActionVariant
  showLabel?: boolean
  className?: string
}

function compactSizeClass(variant: AdActionVariant): string {
  if (variant === 'row') return 'size-9'
  return 'size-10'
}

/** Converts a full ad detail record into the summary shape stored locally. */
export function adDetailToSummary(ad: AdDetail): AdSummary {
  return {
    id: ad.id,
    title: ad.title,
    price: ad.price,
    imageUrl: ad.imageUrl,
    imageCount: ad.imageCount,
    images: ad.images.slice(0, 12).map((url) => ({ small: url, big: url })),
    cityId: ad.cityId,
    cityName: ad.cityName,
    categoryId: ad.categoryId,
    categoryName: ad.categoryName,
    publishedAt: ad.publishedAt,
    dateLabel: ad.dateLabel,
    specs: ad.specs
      .map((spec) => {
        const label = spec.label.trim()
        const value = spec.value.trim()
        if (label && value) return `${label}: ${value}`
        return value || label
      })
      .filter(Boolean)
      .slice(0, 40),
    badges: ad.badges,
  }
}

export function SaveButton({
  ad,
  locale,
  variant = 'row',
  showLabel,
  className,
}: ActionButtonProps) {
  const store = useLocalStore()
  const session = useAccountSession()
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const saved = Boolean(store.savedAds[String(ad.id)])
  const authenticated = Boolean(session.data?.authenticated)
  const withText = showLabel ?? variant === 'detail'
  const text = saved ? t(locale, 'ad.saved') : t(locale, 'ad.save')
  const removeLabel = locale === 'mk' ? 'Отстрани од зачувани' : 'Remove from saved'
  const addLabel = locale === 'mk' ? 'Зачувај оглас' : 'Save listing'

  async function handleClick() {
    if (!store.hydrated || pending) return
    const wasSaved = saved
    const previous = store.savedAds[String(ad.id)]
    setSyncMessage('')
    toggleSavedAd(ad)
    if (!authenticated) return
    setPending(true)
    try {
      if (wasSaved) await removeFavoriteRequest(ad.id)
      else await addFavoriteRequest(ad.id)
      void queryClient.invalidateQueries({ queryKey: accountKeys.favorites, exact: true })
    } catch {
      if (wasSaved) {
        addSavedAd(ad)
        if (previous) {
          if (previous.note) setSavedAdNote(ad.id, previous.note)
          if (previous.collectionIds.length > 0) {
            setSavedAdCollections(ad.id, previous.collectionIds)
          }
        }
      } else {
        removeSavedAd(ad.id)
      }
      setSyncMessage(
        locale === 'mk'
          ? 'Не може да се синхронизира со сметката. Обидот е вратен.'
          : 'Could not sync with your account. Change reverted.',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`${saved ? removeLabel : addLabel}: ${ad.title}`}
        title={syncMessage || text}
        disabled={!store.hydrated || pending}
        onClick={() => {
          void handleClick()
        }}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full border font-bold transition-[transform,background-color,border-color,color] duration-200 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          withText ? 'h-10 gap-2 px-4 text-sm' : compactSizeClass(variant),
          saved
            ? 'border-ink bg-butter text-ink shadow-tag -translate-y-0.5'
            : 'border-ink/15 bg-surface/95 text-ink hover:border-ink hover:bg-butter/50',
          className,
        )}
      >
        {saved ? (
          <BookmarkCheck aria-hidden="true" className="size-4 shrink-0" />
        ) : (
          <Bookmark aria-hidden="true" className="size-4 shrink-0" />
        )}
        {withText && <span>{text}</span>}
      </button>
      <output aria-live="polite" className="sr-only">
        {syncMessage}
      </output>
    </span>
  )
}

export function CompareButton({
  ad,
  locale,
  variant = 'row',
  showLabel,
  className,
}: ActionButtonProps) {
  const store = useLocalStore()
  const [limitHit, setLimitHit] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inCompare = store.compare.some((entry) => entry.id === ad.id)
  const withText = showLabel ?? variant === 'detail'
  const text = inCompare
    ? locale === 'mk'
      ? 'Во споредба'
      : 'In compare'
    : t(locale, 'ad.compare')
  const removeLabel = locale === 'mk' ? 'Отстрани од споредба' : 'Remove from compare'
  const addLabel = locale === 'mk' ? 'Додај во споредба' : 'Add to compare'

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    },
    [],
  )

  function handleClick() {
    if (!store.hydrated) return
    const result = toggleCompare(ad)
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (result.full) {
      setLimitHit(true)
      timerRef.current = setTimeout(() => {
        setLimitHit(false)
        timerRef.current = null
      }, 2600)
      return
    }
    setLimitHit(false)
  }

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-pressed={inCompare}
        aria-label={`${inCompare ? removeLabel : addLabel}: ${ad.title}`}
        title={text}
        disabled={!store.hydrated}
        onClick={handleClick}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full border font-bold transition-[transform,background-color,border-color,color] duration-200 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          withText ? 'h-10 gap-2 px-4 text-sm' : compactSizeClass(variant),
          inCompare
            ? 'border-ink bg-cobalt text-surface shadow-tag -translate-y-0.5'
            : 'border-ink/15 bg-surface/95 text-ink hover:border-ink hover:bg-skyblock/50',
          className,
        )}
      >
        <GitCompareArrows aria-hidden="true" className="size-4 shrink-0" />
        {withText && <span>{text}</span>}
      </button>
      {limitHit && (
        <output
          aria-live="polite"
          className="border-ink bg-ink text-surface shadow-lift fixed inset-x-4 bottom-24 z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border-2 px-4 py-2.5 text-sm font-bold"
        >
          <CircleAlert aria-hidden="true" className="text-butter size-4 shrink-0" />
          {locale === 'mk'
            ? `Максимум ${MAX_COMPARE} огласи за споредба.`
            : `Up to ${MAX_COMPARE} ads can be compared.`}
        </output>
      )}
    </span>
  )
}

export function AdActions({
  ad,
  locale,
  variant = 'row',
  className,
}: {
  ad: AdSummary
  locale: Locale
  variant?: AdActionVariant
  className?: string
}) {
  const showLabel = variant === 'detail'
  return (
    <div className={cn('inline-flex items-center gap-1.5', className)}>
      <SaveButton ad={ad} locale={locale} variant={variant} showLabel={showLabel} />
      <CompareButton ad={ad} locale={locale} variant={variant} showLabel={showLabel} />
    </div>
  )
}

export function ShareButton({
  locale,
  label,
  url,
  showLabel = true,
  className,
}: {
  locale: Locale
  label?: string
  url?: string
  showLabel?: boolean
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const shareLabel = t(locale, 'ad.share')
  const copiedLabel = t(locale, 'ad.linkCopied')

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    },
    [],
  )

  async function copyLink() {
    const target = url ?? (typeof window !== 'undefined' ? window.location.href : '')
    let ok = false
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(target)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok && typeof document !== 'undefined') {
      try {
        const area = document.createElement('textarea')
        area.value = target
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        ok = document.execCommand('copy')
        document.body.removeChild(area)
      } catch {
        ok = false
      }
    }
    if (!ok) return
    setCopied(true)
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      setCopied(false)
      timerRef.current = null
    }, 2400)
  }

  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <button
        type="button"
        onClick={() => {
          void copyLink()
        }}
        aria-label={`${shareLabel}${label ? `: ${label}` : ''}`}
        title={shareLabel}
        className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-skyblock/50 inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors focus-visible:outline-offset-2"
      >
        {copied ? (
          <Check aria-hidden="true" className="text-success size-4 shrink-0" />
        ) : (
          <Share2 aria-hidden="true" className="size-4 shrink-0" />
        )}
        {showLabel && <span>{shareLabel}</span>}
      </button>
      <output
        aria-live="polite"
        className={cn(
          'text-success items-center gap-1 text-xs font-bold',
          copied ? 'inline-flex' : 'sr-only',
        )}
      >
        {copied ? (
          <>
            <Check aria-hidden="true" className="size-3.5 shrink-0" />
            {copiedLabel}
          </>
        ) : (
          ''
        )}
      </output>
    </span>
  )
}
