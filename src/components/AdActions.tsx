import {
  Bookmark,
  BookmarkCheck,
  Check,
  CircleAlert,
  Ellipsis,
  GitCompareArrows,
  Share2,
} from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'

import { AlertPopover } from '#/components/AlertPopover'
import { AdPriceAlertBell } from '#/features/account/AlertControls'
import { AdSaveAlertOffer } from '#/features/account/AlertOffers'
import { useSavedItemActions } from '#/features/account/saved-actions'
import { useAccountSession } from '#/features/account/use-account'
import { cn } from '#/lib/cn'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { MAX_COMPARE, toggleCompare } from '#/lib/local-store'
import { useIsAdInCompare, useIsAdSaved, useLocalStoreHydrated } from '#/lib/use-local-store'

export type AdActionVariant = 'row' | 'card' | 'detail' | 'icon'

interface ActionButtonProps {
  ad: AdSummary
  locale: Locale
  variant?: AdActionVariant
  showLabel?: boolean
  className?: string
}

function compactSizeClass(variant: AdActionVariant): string {
  if (variant === 'row') return 'size-11 [@media(hover:hover)]:size-9'
  return 'size-11'
}

/** Converts a full ad detail record into the summary shape stored locally. */
export function adDetailToSummary(ad: AdDetail): AdSummary {
  return {
    id: ad.id,
    title: ad.title,
    price: ad.price,
    imageUrl: ad.imageUrl,
    imageCount: ad.imageCount,
    images: ad.images.slice(0, 12),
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
  const hydrated = useLocalStoreHydrated()
  const saved = useIsAdSaved(ad.id)
  const actions = useSavedItemActions(locale)
  const anchorRef = useRef<HTMLSpanElement | null>(null)
  const [pending, setPending] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [offerOpen, setOfferOpen] = useState(false)
  const withText = showLabel ?? variant === 'detail'
  const isCard = variant === 'card' && !withText
  const text = saved ? t(locale, 'ad.saved') : t(locale, 'ad.save')
  const removeLabel = locale === 'mk' ? 'Отстрани од зачувани' : 'Remove from saved'
  const addLabel = locale === 'mk' ? 'Зачувај оглас' : 'Save listing'

  async function handleClick() {
    if (!hydrated || pending) return
    const wasSaved = saved
    setSyncMessage('')
    setNotice('')
    setOfferOpen(false)
    if (!actions.authenticated) {
      void actions.setFavorite(ad, !wasSaved)
      if (!wasSaved) setOfferOpen(true)
      return
    }
    setPending(true)
    const result = await actions.setFavorite(ad, !wasSaved)
    if (!result.ok) {
      if (!wasSaved) setOfferOpen(false)
      setSyncMessage(
        locale === 'mk'
          ? 'Не може да се синхронизира со сметката. Обидот е вратен.'
          : 'Could not sync with your account. Change reverted.',
      )
    } else if (!wasSaved) {
      setOfferOpen(true)
    } else if (result.alertRemoved) {
      setNotice(
        locale === 'mk'
          ? 'Огласот е отстранет од зачувани, а известувањето за цената е исклучено.'
          : 'Listing removed from saved and its price alert turned off.',
      )
    }
    setPending(false)
  }

  return (
    <span ref={anchorRef} className="relative inline-flex">
      <button
        type="button"
        aria-pressed={saved}
        aria-haspopup="dialog"
        aria-expanded={offerOpen}
        aria-label={`${saved ? removeLabel : addLabel}: ${ad.title}`}
        title={syncMessage || text}
        disabled={!hydrated || pending}
        onClick={() => {
          void handleClick()
        }}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full font-bold transition-[transform,background-color,border-color,color] duration-200 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          isCard
            ? cn(
                'size-11 border [@media(hover:hover)]:size-9',
                saved
                  ? 'border-cobalt/30 bg-cobalt/5 text-cobalt'
                  : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
              )
            : cn(
                'border',
                withText ? 'h-10 gap-2 px-4 text-sm' : compactSizeClass(variant),
                saved
                  ? 'border-cobalt/30 bg-cobalt/5 text-cobalt'
                  : 'border-line bg-surface/95 text-ink hover:border-ink hover:bg-canvas',
              ),
          className,
        )}
      >
        {saved ? (
          <BookmarkCheck
            aria-hidden="true"
            className={cn('shrink-0', isCard ? 'size-[15px]' : 'size-4')}
          />
        ) : (
          <Bookmark
            aria-hidden="true"
            className={cn('shrink-0', isCard ? 'size-[15px]' : 'size-4')}
          />
        )}
        {withText && <span>{text}</span>}
      </button>
      {offerOpen && (
        <AlertPopover
          anchorRef={anchorRef}
          onClose={() => {
            setOfferOpen(false)
          }}
          title={locale === 'mk' ? 'Известување за цена' : 'Price alert'}
          locale={locale}
        >
          <AdSaveAlertOffer
            adId={ad.id}
            title={ad.title}
            priceKind={ad.price.kind}
            currency={ad.price.currency === 'UNKNOWN' ? null : ad.price.currency}
            locale={locale}
            onClose={() => {
              setOfferOpen(false)
            }}
            onNotice={setNotice}
          />
        </AlertPopover>
      )}
      <output aria-live="polite" className="sr-only">
        {notice || syncMessage}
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
  const hydrated = useLocalStoreHydrated()
  const inCompare = useIsAdInCompare(ad.id)
  const [limitHit, setLimitHit] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const withText = showLabel ?? variant === 'detail'
  const isCard = variant === 'card' && !withText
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
    if (!hydrated) return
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
        disabled={!hydrated}
        onClick={handleClick}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full font-bold transition-[transform,background-color,border-color,color] duration-200 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          isCard
            ? cn(
                'size-11 border [@media(hover:hover)]:size-9',
                inCompare
                  ? 'border-ink bg-ink text-surface'
                  : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
              )
            : cn(
                'border',
                withText ? 'h-10 gap-2 px-4 text-sm' : compactSizeClass(variant),
                inCompare
                  ? 'border-ink bg-ink text-surface'
                  : 'border-line bg-surface/95 text-ink hover:border-ink hover:bg-canvas',
              ),
          className,
        )}
      >
        <GitCompareArrows
          aria-hidden="true"
          className={cn('shrink-0', isCard ? 'size-[15px]' : 'size-4')}
        />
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

export type AdOverflowSimilarAction = (closeMenu: () => void) => ReactNode

function ListingAlertRow({ ad, locale }: { ad: AdSummary; locale: Locale }) {
  const session = useAccountSession()
  if (!session.data?.authenticated) return null
  const alertLabel = locale === 'mk' ? 'Известување за цена' : 'Price alert'
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1">
      <span className="text-ink text-xs leading-tight font-bold">{alertLabel}</span>
      <AdPriceAlertBell
        adId={ad.id}
        title={ad.title}
        priceKind={ad.price.kind}
        currency={ad.price.currency === 'UNKNOWN' ? null : ad.price.currency}
        locale={locale}
        variant="row"
      />
    </div>
  )
}

function ListingActions({
  ad,
  locale,
  variant,
  className,
  similarAction,
}: {
  ad: AdSummary
  locale: Locale
  variant: Exclude<AdActionVariant, 'detail'>
  className?: string
  similarAction?: AdOverflowSimilarAction
}) {
  const [open, setOpen] = useState(false)
  const [triggerElement, setTriggerElement] = useState<HTMLButtonElement | null>(null)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const moreLabel = locale === 'mk' ? 'Повеќе дејства' : 'More actions'

  const closeMenu = useCallback(() => {
    setOpen(false)
    triggerElement?.focus()
  }, [triggerElement])

  useEffect(() => {
    if (!open) return undefined
    function handlePointerDown(event: PointerEvent) {
      const target = event.target instanceof Node ? event.target : null
      if (!target) return
      if (rootRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('[role="dialog"]')) return
      setOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const active = document.activeElement
      if (!(active instanceof Node)) return
      if (active instanceof Element && active.closest('[role="dialog"]')) return
      if (!rootRef.current?.contains(active)) return
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [closeMenu, open])

  return (
    <div
      ref={rootRef}
      data-listing-actions-open={open ? 'true' : undefined}
      className={cn('relative inline-flex items-center gap-1.5', className)}
    >
      <SaveButton ad={ad} locale={locale} variant={variant} showLabel={false} />
      <button
        ref={setTriggerElement}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${moreLabel}: ${ad.title}`}
        title={moreLabel}
        onClick={() => {
          setOpen((current) => !current)
        }}
        className={cn(
          'inline-flex size-11 shrink-0 items-center justify-center rounded-full border font-bold transition-colors focus-visible:outline-offset-2 [@media(hover:hover)]:size-9',
          open
            ? 'border-ink bg-canvas text-ink'
            : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
        )}
      >
        <Ellipsis aria-hidden="true" className="size-4 shrink-0" />
      </button>
      {open && (
        <div
          id={menuId}
          className="border-line bg-surface shadow-lift absolute top-full right-0 z-40 mt-1.5 flex w-60 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-xl border p-1.5"
        >
          <ListingAlertRow ad={ad} locale={locale} />
          <CompareButton
            ad={ad}
            locale={locale}
            variant={variant}
            showLabel
            className="h-11 w-full justify-start rounded-lg px-3 text-xs"
          />
          {similarAction?.(closeMenu)}
        </div>
      )}
    </div>
  )
}

export function AdActions({
  ad,
  locale,
  variant = 'row',
  className,
  similarAction,
}: {
  ad: AdSummary
  locale: Locale
  variant?: AdActionVariant
  className?: string
  /** Extra overflow action supplied by a listing shell (for example the lazy Similar trigger). */
  similarAction?: AdOverflowSimilarAction
}) {
  if (variant === 'detail') {
    return (
      <div className={cn('inline-flex items-center gap-1.5', className)}>
        <SaveButton ad={ad} locale={locale} variant="detail" showLabel />
        <CompareButton ad={ad} locale={locale} variant="detail" showLabel />
      </div>
    )
  }
  return (
    <ListingActions
      ad={ad}
      locale={locale}
      variant={variant}
      className={className}
      similarAction={similarAction}
    />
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
