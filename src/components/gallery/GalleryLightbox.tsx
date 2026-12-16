/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-element-interactions -- dialog/backdrop roles and focus handlers have no native element equivalent here */
import { X } from 'lucide-react'
import { useRef, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'

import { GalleryArrow } from '#/components/gallery/GalleryParts'
import { GalleryThumbnails } from '#/components/gallery/GalleryThumbnails'
import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { clampGalleryIndex, useSwipeNavigation } from '#/components/gallery/use-gallery'
import type { AdImageSet, Locale } from '#/lib/domain'
import { useModalBehavior } from '#/lib/use-modal'

export function GalleryLightbox({
  images,
  index,
  onIndexChange,
  title,
  locale,
  onClose,
}: {
  images: AdImageSet[]
  index: number
  onIndexChange: (index: number) => void
  title: string
  locale: Locale
  onClose: () => void
}) {
  const containerRef = useModalBehavior(true, onClose)
  const loadedBigRef = useRef<Set<string>>(new Set())
  const total = images.length
  const safeIndex = clampGalleryIndex(index, total)
  const active = images[safeIndex]

  function go(delta: number) {
    if (total < 2) return
    onIndexChange((safeIndex + delta + total) % total)
  }

  const swipe = useSwipeNavigation(go, total > 1)

  if (!active) return null

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (total < 2) return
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
        className="bg-ink text-surface relative flex h-full w-full flex-col overflow-hidden focus:outline-none sm:max-h-[92dvh] sm:max-w-6xl sm:rounded-[var(--radius-card)]"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="text-xs font-bold tracking-wider text-white/80 tabular-nums">
            {safeIndex + 1} / {total}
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

        <div
          className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-2 sm:px-6"
          style={{ touchAction: total > 1 ? 'pan-y' : undefined }}
          {...swipe.handlers}
        >
          {total > 1 && (
            <GalleryArrow
              direction="prev"
              tone="dark"
              onClick={() => go(-1)}
              label={prevLabel}
              className="left-3 sm:left-5"
            />
          )}
          <div className="relative h-full w-full overflow-hidden rounded-xl bg-black/40">
            <ProgressiveImage
              key={active.big}
              lowSrc={active.small}
              highSrc={active.big}
              alt={total > 1 ? `${title} — ${safeIndex + 1}` : title}
              enabled
              fit="contain"
              priority
              cache={loadedBigRef}
            />
          </div>
          {total > 1 && (
            <GalleryArrow
              direction="next"
              tone="dark"
              onClick={() => go(1)}
              label={nextLabel}
              className="right-3 sm:right-5"
            />
          )}
        </div>

        {total > 1 && (
          <div className="px-4 pb-4 sm:px-5">
            <GalleryThumbnails
              images={images}
              activeIndex={safeIndex}
              onSelect={onIndexChange}
              locale={locale}
              tone="dark"
              size="md"
              label={locale === 'mk' ? 'Слики' : 'Photos'}
              priority
            />
          </div>
        )}
      </div>
    </div>
  )

  if (typeof document === 'undefined') return null
  return createPortal(content, document.body)
}
