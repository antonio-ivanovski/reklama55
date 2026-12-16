/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-interactions -- carousel group role and keyboard handler have no native element equivalent here */
import { ZoomIn } from 'lucide-react'
import { useState } from 'react'

import { GalleryLightbox } from '#/components/gallery/GalleryLightbox'
import { GalleryArrow, GalleryCounter } from '#/components/gallery/GalleryParts'
import { GalleryThumbnails } from '#/components/gallery/GalleryThumbnails'
import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { useGalleryState, useSwipeNavigation } from '#/components/gallery/use-gallery'
import type { AdImageSet, Locale } from '#/lib/domain'
import { isSaveDataEnabled } from '#/lib/use-image-upgrade'

interface AdGalleryProps {
  images: AdImageSet[]
  title: string
  locale: Locale
}

export function AdGallery({ images, title, locale }: AdGalleryProps) {
  const total = images.length
  const { index, setIndex, go, handleKeyDown } = useGalleryState(total)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const saveData = isSaveDataEnabled()
  const activeIndex = Math.min(index, Math.max(0, total - 1))
  const current = images[activeIndex]
  const swipe = useSwipeNavigation((delta) => {
    go(delta)
  }, total > 1)

  if (!current) {
    return (
      <div className="pattern-grid rounded-card border-ink/10 bg-mintblock/50 aspect-[4/3] w-full border sm:aspect-[16/10]">
        <span className="sr-only">{title}</span>
      </div>
    )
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
      role="group"
      aria-roledescription="carousel"
      aria-label={title}
      onKeyDown={handleKeyDown}
      className="flex min-w-0 flex-col gap-3"
    >
      <div
        className="rounded-card border-ink/10 bg-ink relative aspect-[4/3] w-full overflow-hidden border sm:aspect-[16/10]"
        style={{ touchAction: total > 1 ? 'pan-y' : undefined }}
        {...swipe.handlers}
      >
        <img
          src={current.small}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl"
        />
        <button
          type="button"
          onClick={() => {
            if (swipe.consumeSwipeClick()) return
            setLightboxOpen(true)
          }}
          aria-label={viewLabel}
          className="absolute inset-0 z-[1] block cursor-zoom-in text-left"
        >
          <ProgressiveImage
            key={current.big}
            lowSrc={current.small}
            highSrc={current.big}
            alt={total > 1 ? `${title} — ${activeIndex + 1}` : title}
            enabled={!saveData}
            fit="contain"
            priority
          />
        </button>

        {total > 1 && (
          <>
            <GalleryArrow
              direction="prev"
              onClick={() => go(-1)}
              label={prevLabel}
              className="border-ink/10 bg-surface/92 text-ink shadow-card hover:bg-surface"
            />
            <GalleryArrow
              direction="next"
              onClick={() => go(1)}
              label={nextLabel}
              className="border-ink/10 bg-surface/92 text-ink shadow-card hover:bg-surface"
            />
          </>
        )}

        <span
          aria-hidden="true"
          className="border-ink/10 bg-surface/92 text-ink shadow-card pointer-events-none absolute right-3 bottom-3 z-10 hidden size-9 place-items-center rounded-full border md:grid"
        >
          <ZoomIn className="size-4" />
        </span>

        <GalleryCounter index={activeIndex} total={total} className="bottom-3 left-3" />
      </div>

      {total > 1 && (
        <GalleryThumbnails
          images={images}
          activeIndex={activeIndex}
          onSelect={setIndex}
          locale={locale}
          size="md"
          label={locale === 'mk' ? 'Слики од огласот' : 'Listing photos'}
          className="gap-2 pb-1"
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
