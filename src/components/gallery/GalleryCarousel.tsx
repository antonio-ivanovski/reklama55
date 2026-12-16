/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-interactions -- carousel group role and keyboard handler have no native element equivalent here */
import { Link } from '@tanstack/react-router'
import { ZoomIn } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { GalleryLightbox } from '#/components/gallery/GalleryLightbox'
import { GalleryArrow, GalleryCounter } from '#/components/gallery/GalleryParts'
import { GallerySlideStack } from '#/components/gallery/GallerySlide'
import { GalleryThumbnails } from '#/components/gallery/GalleryThumbnails'
import {
  useGalleryState,
  useSwipeNavigation,
  type GalleryDirection,
} from '#/components/gallery/use-gallery'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { imageVariantUrl } from '#/lib/images'
import { isSaveDataEnabled, useNearViewport, usePreloadImages } from '#/lib/use-image-upgrade'

const LIGHTBOX_BUTTON_CLASS = 'absolute inset-0 z-[1] block cursor-zoom-in text-left'

/**
 * Shared carousel used by search rows, ad cards and the ad detail gallery.
 * Every slide paints the fast `medium` preview first and lazily crossfades in
 * the best available `big` variant once it nears the viewport and finishes
 * loading. Adjacent previews are preloaded, and the detail/lightbox surfaces
 * also preload adjacent full-res slides so next/prev paints without a flash.
 */
export function GalleryCarousel({
  images,
  title,
  locale,
  priority = false,
  preloadNeighbors = false,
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
  children,
}: {
  images: AdImageSet[]
  title: string
  locale: Locale
  priority?: boolean
  /** Also preload adjacent full-res slides (used by the ad detail gallery). */
  preloadNeighbors?: boolean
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
  children?: ReactNode
}) {
  const total = images.length
  const { index, previousIndex, direction, setIndex, go, handleKeyDown, resetTransition } =
    useGalleryState(total)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const loadedBigRef = useRef<Set<string>>(new Set())
  const { ref: rootRef, near } = useNearViewport(priority)
  const activeIndex = Math.min(index, Math.max(0, total - 1))
  const current = images[activeIndex]
  const upgradeEnabled = near && !isSaveDataEnabled()
  const swipe = useSwipeNavigation((delta) => {
    go(delta)
  }, total > 1)

  const neighborUrls: string[] = []
  if (upgradeEnabled && current && total > 1) {
    for (const offset of [1, -1]) {
      const neighbor = images[(activeIndex + offset + total) % total]
      if (!neighbor || neighbor.big === current.big) continue
      neighborUrls.push(imageVariantUrl(neighbor, 'medium'))
      if (preloadNeighbors) neighborUrls.push(neighbor.big)
    }
  }
  usePreloadImages(neighborUrls, upgradeEnabled, loadedBigRef)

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

  function select(next: number, nextDirection?: GalleryDirection) {
    setIndex(next, nextDirection)
  }

  function step(delta: number) {
    go(delta)
  }

  function onRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    handleKeyDown(event)
  }

  function openLightbox() {
    resetTransition()
    setLightboxOpen(true)
  }

  function closeLightbox() {
    resetTransition()
    setLightboxOpen(false)
  }

  const slideAlt = total > 1 ? `${title} — ${activeIndex + 1}` : title
  const slide = (
    <GallerySlideStack
      images={images}
      activeIndex={activeIndex}
      previousIndex={previousIndex}
      direction={direction}
      alt={slideAlt}
      enabled={upgradeEnabled}
      fit={fit}
      priority={priority}
      cache={loadedBigRef}
      imgClassName={imageClassName}
    />
  )

  return (
    <div
      ref={rootRef}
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
            onClick={openLightbox}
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
          previousIndex={previousIndex}
          direction={direction}
          cache={loadedBigRef}
          onIndexChange={select}
          title={title}
          locale={locale}
          onClose={closeLightbox}
        />
      )}
    </div>
  )
}
