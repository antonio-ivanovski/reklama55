/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-element-interactions -- carousel/dialog/backdrop roles and focus handlers have no native element equivalent here */
import { ChevronLeft, ChevronRight, Images, X, ZoomIn } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { usePreloadedImage } from '#/lib/use-image-upgrade'
import { useModalBehavior } from '#/lib/use-modal'

export function UpgradedImage({
  imageSet,
  alt,
  enabled,
  fit = 'cover',
  priority = false,
}: {
  imageSet: AdImageSet
  alt: string
  enabled: boolean
  fit?: 'cover' | 'contain'
  priority?: boolean
}) {
  const loaded = usePreloadedImage(imageSet.big, enabled)
  const fitClass = fit === 'cover' ? 'object-cover' : 'object-contain'
  return (
    <span role="img" aria-label={alt} className="absolute inset-0 block">
      <img
        src={imageSet.small}
        alt=""
        aria-hidden="true"
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        className={cn('absolute inset-0 size-full', fitClass)}
      />
      {loaded && (
        <img
          src={imageSet.big}
          alt=""
          decoding="async"
          fetchPriority="low"
          className={cn('animate-image-in absolute inset-0 size-full', fitClass)}
        />
      )}
    </span>
  )
}

export function Lightbox({
  images,
  startIndex,
  title,
  locale,
  onClose,
}: {
  images: AdImageSet[]
  startIndex: number
  title: string
  locale: Locale
  onClose: () => void
}) {
  const [index, setIndex] = useState(() =>
    Math.max(0, Math.min(startIndex, Math.max(0, images.length - 1))),
  )
  const containerRef = useModalBehavior(true, onClose)
  const total = images.length
  const active = images[Math.min(index, Math.max(0, total - 1))]

  if (!active) return null

  function go(delta: number) {
    if (total < 2) return
    setIndex((value) => (value + delta + total) % total)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      go(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      go(1)
    }
  }

  const closeLabel = locale === 'mk' ? 'Затвори галерија' : 'Close gallery'
  const prevLabel = locale === 'mk' ? 'Претходна слика' : 'Previous photo'
  const nextLabel = locale === 'mk' ? 'Следна слика' : 'Next photo'
  const photoLabel = (position: number) =>
    locale === 'mk' ? `Слика ${position}` : `Photo ${position}`

  const content = (
    <div
      role="presentation"
      className="bg-ink/90 fixed inset-0 z-[80] flex items-stretch justify-center backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={locale === 'mk' ? `Галерија — ${title}` : `Gallery — ${title}`}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="bg-ink text-surface rounded-card relative flex h-full w-full flex-col overflow-hidden focus:outline-none sm:max-h-[92dvh] sm:max-w-6xl"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="text-xs font-bold tracking-wider text-white/80 tabular-nums">
            {index + 1} / {total}
          </span>
          <button
            data-autofocus
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="hover:bg-surface/15 grid size-11 place-items-center rounded-full text-white transition-colors"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-2 sm:px-6">
          {total > 1 && (
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={prevLabel}
              className="hover:bg-surface/20 absolute left-2 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors sm:left-4"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
          )}
          <div className="relative aspect-[4/3] max-h-full w-full max-w-5xl overflow-hidden rounded-xl bg-black/40">
            <UpgradedImage
              key={active.big}
              imageSet={active}
              alt={total > 1 ? `${title} — ${index + 1}` : title}
              enabled
              fit="contain"
              priority
            />
          </div>
          {total > 1 && (
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={nextLabel}
              className="hover:bg-surface/20 absolute right-2 z-10 grid size-11 place-items-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors sm:right-4"
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>

        {total > 1 && (
          <div
            role="group"
            aria-label={locale === 'mk' ? 'Слики' : 'Photos'}
            className="flex gap-2 overflow-x-auto px-4 pb-4 sm:px-5"
          >
            {images.map((image, imageIndex) => (
              <button
                key={image.big}
                type="button"
                aria-label={photoLabel(imageIndex + 1)}
                aria-current={imageIndex === index ? 'true' : undefined}
                onClick={() => setIndex(imageIndex)}
                className={cn(
                  'relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 bg-white/10 transition-[border-color,opacity]',
                  imageIndex === index
                    ? 'border-butter opacity-100'
                    : 'border-transparent opacity-60 hover:opacity-100',
                )}
              >
                <img
                  src={image.small}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )

  if (typeof document === 'undefined') return null
  return createPortal(content, document.body)
}

export function RowGallery({
  images,
  imageCount,
  title,
  locale,
  priority = false,
  className,
}: {
  images: AdImageSet[]
  imageCount?: number
  title: string
  locale: Locale
  priority?: boolean
  className?: string
}) {
  const [index, setIndex] = useState(0)
  const [interacted, setInteracted] = useState(false)
  const [nearViewport, setNearViewport] = useState(priority)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const total = images.length
  const activeIndex = Math.min(index, Math.max(0, total - 1))
  const current = images[activeIndex]
  const count = Math.max(imageCount ?? total, total)

  const saveData =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)

  useEffect(() => {
    if (nearViewport) return undefined
    if (typeof IntersectionObserver === 'undefined') return undefined
    const node = rootRef.current
    if (!node) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setNearViewport(true)
            observer.disconnect()
            break
          }
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [nearViewport])

  if (total === 0 || !current) {
    return (
      <div
        ref={rootRef}
        className={cn(
          'pattern-grid bg-mintblock/50 border-ink/10 relative aspect-[4/3] w-full overflow-hidden rounded-2xl border',
          className,
        )}
      >
        <span className="sr-only">{title}</span>
      </div>
    )
  }

  const upgradeEnabled = interacted || (nearViewport && !saveData)

  function go(delta: number) {
    if (total < 2) return
    setInteracted(true)
    setIndex((value) => (Math.min(value, total - 1) + delta + total) % total)
  }

  function openLightbox() {
    setInteracted(true)
    setLightboxOpen(true)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      go(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      go(1)
    }
  }

  const photoPosition =
    locale === 'mk' ? `${activeIndex + 1} од ${total}` : `${activeIndex + 1} of ${total}`
  const viewLabel =
    total > 1
      ? locale === 'mk'
        ? `Отвори галерија (${photoPosition})`
        : `Open gallery (${photoPosition})`
      : locale === 'mk'
        ? `Отвори слика: ${title}`
        : `Open photo: ${title}`
  const prevLabel = locale === 'mk' ? 'Претходна слика' : 'Previous photo'
  const nextLabel = locale === 'mk' ? 'Следна слика' : 'Next photo'

  return (
    <div
      ref={rootRef}
      role="group"
      aria-roledescription="carousel"
      aria-label={title}
      onKeyDown={handleKeyDown}
      className={cn('group flex min-w-0 flex-col gap-2', className)}
    >
      <div className="border-ink/10 bg-line relative aspect-[4/3] w-full overflow-hidden rounded-2xl border">
        <button
          type="button"
          onClick={openLightbox}
          aria-label={viewLabel}
          className="absolute inset-0 block cursor-zoom-in text-left"
        >
          <UpgradedImage
            key={current.big}
            imageSet={current}
            alt={total > 1 ? `${title} — ${activeIndex + 1}` : title}
            enabled={upgradeEnabled}
            priority={priority}
          />
        </button>

        {total > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={prevLabel}
              className="border-ink/10 bg-surface/92 text-ink shadow-card absolute top-1/2 left-2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full border transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={nextLabel}
              className="border-ink/10 bg-surface/92 text-ink shadow-card absolute top-1/2 right-2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full border transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </>
        )}

        <span
          aria-hidden="true"
          className="border-ink/10 bg-surface/92 text-ink shadow-card pointer-events-none absolute right-2 bottom-2 z-10 hidden size-9 place-items-center rounded-full border opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:grid"
        >
          <ZoomIn className="size-4" />
        </span>

        {total > 1 && (
          <span className="bg-ink/75 pointer-events-none absolute bottom-2 left-2 z-10 rounded-full px-2 py-1 text-[11px] font-semibold text-white tabular-nums backdrop-blur-sm">
            {activeIndex + 1} / {total}
          </span>
        )}
        {count > 1 && (
          <span className="bg-ink/75 pointer-events-none absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
            <Images aria-hidden="true" className="size-3.5" />
            {count}
          </span>
        )}
      </div>

      {total > 1 && (
        <div
          role="group"
          aria-label={locale === 'mk' ? 'Слики од огласот' : 'Listing photos'}
          className="flex gap-1.5 overflow-x-auto pb-0.5"
        >
          {images.slice(0, 5).map((image, imageIndex) => (
            <button
              key={image.big}
              type="button"
              onClick={() => {
                setInteracted(true)
                setIndex(imageIndex)
              }}
              aria-label={locale === 'mk' ? `Слика ${imageIndex + 1}` : `Photo ${imageIndex + 1}`}
              aria-current={imageIndex === activeIndex ? 'true' : undefined}
              className={cn(
                'relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 bg-ink/5 transition-[border-color,opacity]',
                imageIndex === activeIndex
                  ? 'border-cobalt opacity-100'
                  : 'border-transparent opacity-70 hover:opacity-100',
              )}
            >
              <img
                src={image.small}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </button>
          ))}
          {total > 5 && (
            <button
              type="button"
              onClick={openLightbox}
              aria-label={locale === 'mk' ? `Види сите ${total} слики` : `View all ${total} photos`}
              className="border-line bg-canvas text-ink hover:border-ink grid h-12 w-16 shrink-0 place-items-center rounded-lg border text-xs font-extrabold tabular-nums transition-colors"
            >
              +{total - 5}
            </button>
          )}
        </div>
      )}

      {lightboxOpen && (
        <Lightbox
          images={images}
          startIndex={activeIndex}
          title={title}
          locale={locale}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  )
}
