/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-interactions -- carousel group role and keyboard handler have no native element equivalent here */
import { Link } from '@tanstack/react-router'
import { ZoomIn } from 'lucide-react'
import { useState, type KeyboardEvent, type ReactNode } from 'react'

import { GalleryLightbox } from '#/components/gallery/GalleryLightbox'
import { GalleryArrow, GalleryCounter } from '#/components/gallery/GalleryParts'
import { GalleryThumbnails } from '#/components/gallery/GalleryThumbnails'
import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { useGalleryState, useSwipeNavigation } from '#/components/gallery/use-gallery'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { imageSrcSet, imageVariantUrl } from '#/lib/images'

const LIGHTBOX_BUTTON_CLASS = 'absolute inset-0 z-[1] block cursor-zoom-in text-left'

/**
 * Shared carousel used by search rows, ad cards and the ad detail gallery.
 * Rows and cards render responsive `small`/`medium` sources natively (one
 * request per photo); the detail gallery can include `big`, and the lightbox
 * loads `big` only when the user explicitly opens it.
 */
export function GalleryCarousel({
  images,
  title,
  locale,
  priority = false,
  adId,
  className,
  frameClassName,
  fit = 'cover',
  backdrop = false,
  zoomHint = false,
  zoomHintClassName,
  thumbnails = false,
  thumbnailSize = 'sm',
  thumbnailsClassName,
  arrowVariant = 'default',
  arrowClassName,
  counterClassName,
  imageClassName,
  sizes = '(min-width: 640px) 320px, 100vw',
  highRes = false,
  children,
}: {
  images: AdImageSet[]
  title: string
  locale: Locale
  priority?: boolean
  /** When set, the main slide links to the ad instead of opening the lightbox. */
  adId?: number
  className?: string
  frameClassName?: string
  fit?: 'cover' | 'contain'
  backdrop?: boolean
  zoomHint?: boolean
  zoomHintClassName?: string
  thumbnails?: boolean
  thumbnailSize?: 'sm' | 'md'
  thumbnailsClassName?: string
  arrowVariant?: 'default' | 'card'
  arrowClassName?: string
  counterClassName?: string
  imageClassName?: string
  sizes?: string
  /** Include the wide `big` variant in the responsive source set (detail page). */
  highRes?: boolean
  children?: ReactNode
}) {
  const total = images.length
  const { index, setIndex, go, handleKeyDown } = useGalleryState(total)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const activeIndex = Math.min(index, Math.max(0, total - 1))
  const current = images[activeIndex]
  const swipe = useSwipeNavigation((delta) => {
    go(delta)
  }, total > 1)

  if (!current) return null

  const opensLightbox = adId == null
  const prevLabel = locale === 'mk' ? 'Претходна слика' : 'Previous photo'
  const nextLabel = locale === 'mk' ? 'Следна слика' : 'Next photo'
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

  function select(next: number) {
    setIndex(next)
  }

  function step(delta: number) {
    go(delta)
  }

  function onRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    handleKeyDown(event)
  }

  const slideSrcSet = imageSrcSet(current, highRes ? ['small', 'medium', 'big'] : undefined)
  const slide = (
    <ProgressiveImage
      key={current.big}
      lowSrc={imageVariantUrl(current, 'medium')}
      srcSet={slideSrcSet}
      sizes={slideSrcSet ? sizes : undefined}
      alt={total > 1 ? `${title} — ${activeIndex + 1}` : title}
      enabled={false}
      fit={fit}
      priority={priority}
      imgClassName={imageClassName}
    />
  )

  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label={title}
      onKeyDown={onRootKeyDown}
      className={cn('group group/gallery flex min-w-0 flex-col', className)}
    >
      <div
        className={cn('relative w-full overflow-hidden', frameClassName)}
        style={{ touchAction: total > 1 ? 'pan-y' : undefined }}
        {...swipe.handlers}
        onClickCapture={(event) => {
          if (!swipe.consumeSwipeClick()) return
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        {backdrop && (
          <img
            src={current.small}
            alt=""
            aria-hidden="true"
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority="low"
            decoding="async"
            className="pointer-events-none absolute inset-0 z-0 size-full scale-110 object-cover opacity-60 blur-2xl"
          />
        )}

        {adId != null ? (
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(adId) }}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 z-[1] block"
          >
            {slide}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => {
              setLightboxOpen(true)
            }}
            aria-label={viewLabel}
            className={LIGHTBOX_BUTTON_CLASS}
          >
            {slide}
          </button>
        )}

        {zoomHint && (
          <span
            aria-hidden="true"
            className={cn(
              'border-ink/10 bg-surface/92 text-ink shadow-card pointer-events-none absolute z-10 hidden size-9 place-items-center rounded-full border md:grid',
              zoomHintClassName,
            )}
          >
            <ZoomIn className="size-4" />
          </span>
        )}

        <GalleryCounter index={activeIndex} total={total} className={counterClassName} />

        {total > 1 && (
          <>
            <GalleryArrow
              direction="prev"
              onClick={() => step(-1)}
              label={prevLabel}
              variant={arrowVariant}
              className={arrowClassName}
            />
            <GalleryArrow
              direction="next"
              onClick={() => step(1)}
              label={nextLabel}
              variant={arrowVariant}
              className={arrowClassName}
            />
          </>
        )}

        {children}
      </div>

      {thumbnails && total > 1 && (
        <GalleryThumbnails
          images={images}
          activeIndex={activeIndex}
          onSelect={select}
          locale={locale}
          size={thumbnailSize}
          label={locale === 'mk' ? 'Слики од огласот' : 'Listing photos'}
          className={thumbnailsClassName}
        />
      )}

      {opensLightbox && lightboxOpen && (
        <GalleryLightbox
          images={images}
          index={activeIndex}
          onIndexChange={select}
          title={title}
          locale={locale}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  )
}
