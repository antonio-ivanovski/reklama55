/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-interactions -- carousel group role and keyboard handler have no native element equivalent here */
import { ZoomIn } from 'lucide-react'
import { useState } from 'react'

import { GalleryLightbox } from '#/components/gallery/GalleryLightbox'
import { GalleryCounter, GalleryArrow } from '#/components/gallery/GalleryParts'
import { GalleryThumbnails } from '#/components/gallery/GalleryThumbnails'
import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { useGalleryState, useSwipeNavigation } from '#/components/gallery/use-gallery'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { isSaveDataEnabled, useNearViewport } from '#/lib/use-image-upgrade'

export function RowGallery({
  images,
  title,
  locale,
  priority = false,
  className,
}: {
  images: AdImageSet[]
  title: string
  locale: Locale
  priority?: boolean
  className?: string
}) {
  const total = images.length
  const { index, setIndex, go, handleKeyDown } = useGalleryState(total)
  const [interacted, setInteracted] = useState(false)
  const { ref: rootRef, near } = useNearViewport(priority)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const activeIndex = Math.min(index, Math.max(0, total - 1))
  const current = images[activeIndex]
  const saveData = isSaveDataEnabled()
  const swipe = useSwipeNavigation((delta) => {
    setInteracted(true)
    go(delta)
  }, total > 1)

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

  const upgradeEnabled = interacted || (near && !saveData)

  function openLightbox() {
    setInteracted(true)
    setLightboxOpen(true)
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
      <div
        className="border-ink/10 bg-line relative aspect-[4/3] w-full overflow-hidden rounded-2xl border"
        style={{ touchAction: total > 1 ? 'pan-y' : undefined }}
        {...swipe.handlers}
      >
        <button
          type="button"
          onClick={() => {
            if (swipe.consumeSwipeClick()) return
            openLightbox()
          }}
          aria-label={viewLabel}
          className="absolute inset-0 block cursor-zoom-in text-left"
        >
          <ProgressiveImage
            key={current.big}
            lowSrc={current.small}
            highSrc={current.big}
            alt={total > 1 ? `${title} — ${activeIndex + 1}` : title}
            enabled={upgradeEnabled}
            priority={priority}
          />
        </button>

        {total > 1 && (
          <>
            <GalleryArrow
              direction="prev"
              onClick={() => {
                setInteracted(true)
                go(-1)
              }}
              label={prevLabel}
              className="left-2 sm:left-2 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
            />
            <GalleryArrow
              direction="next"
              onClick={() => {
                setInteracted(true)
                go(1)
              }}
              label={nextLabel}
              className="right-2 sm:right-2 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
            />
          </>
        )}

        <span
          aria-hidden="true"
          className="border-ink/10 bg-surface/92 text-ink shadow-card pointer-events-none absolute right-2 bottom-2 z-10 hidden size-9 place-items-center rounded-full border opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:grid"
        >
          <ZoomIn className="size-4" />
        </span>

        <GalleryCounter index={activeIndex} total={total} />
      </div>

      {total > 1 && (
        <GalleryThumbnails
          images={images}
          activeIndex={activeIndex}
          onSelect={(next) => {
            setInteracted(true)
            setIndex(next)
          }}
          locale={locale}
          size="sm"
          label={locale === 'mk' ? 'Слики од огласот' : 'Listing photos'}
          className="hidden md:flex"
        />
      )}

      {lightboxOpen && (
        <GalleryLightbox
          images={images}
          index={activeIndex}
          onIndexChange={setIndex}
          title={title}
          locale={locale}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  )
}
