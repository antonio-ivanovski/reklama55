/* oxlint-disable jsx-a11y/prefer-tag-over-role -- thumbnail strip group has no native element equivalent here */
import { useEffect, useSyncExternalStore, type KeyboardEvent } from 'react'

import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { imageSrcSet } from '#/lib/images'
import { useNearViewport } from '#/lib/use-image-upgrade'

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const subscribeNoop = () => () => {}

/** False on SSR/hydration, true on the client; avoids hydration mismatches. */
function useMounted(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  )
}

export function GalleryThumbnails({
  images,
  activeIndex,
  onSelect,
  locale,
  tone = 'light',
  size = 'md',
  label,
  className,
  priority = false,
}: {
  images: AdImageSet[]
  activeIndex: number
  onSelect: (index: number) => void
  locale: Locale
  tone?: 'light' | 'dark'
  size?: 'sm' | 'md'
  label: string
  className?: string
  priority?: boolean
}) {
  const { ref: containerRef, near } = useNearViewport(priority)
  const mounted = useMounted()
  const total = images.length

  useEffect(() => {
    const container = containerRef.current
    if (!container || total < 2) return
    const thumb = container.querySelector<HTMLElement>(`[data-gallery-thumb="${activeIndex}"]`)
    if (!thumb) return
    const target = thumb.offsetLeft - (container.clientWidth - thumb.clientWidth) / 2
    const max = container.scrollWidth - container.clientWidth
    const left = Math.min(Math.max(target, 0), Math.max(max, 0))
    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        left,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      })
    } else {
      container.scrollLeft = left
    }
  }, [activeIndex, containerRef, total])

  function focusThumb(index: number) {
    const container = containerRef.current
    if (!container) return
    container.querySelector<HTMLElement>(`[data-gallery-thumb="${index}"]`)?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, imageIndex: number) {
    if (total < 2) return
    let next: number | null = null
    if (event.key === 'ArrowRight') next = (imageIndex + 1) % total
    else if (event.key === 'ArrowLeft') next = (imageIndex - 1 + total) % total
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = total - 1
    if (next === null) return
    event.preventDefault()
    onSelect(next)
    requestAnimationFrame(() => {
      focusThumb(next)
    })
  }

  if (total < 2) return null

  const photoLabel = (position: number) =>
    locale === 'mk' ? `Слика ${position}` : `Photo ${position}`
  const loadImages = mounted && near

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={label}
      className={cn(
        'flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {images.map((image, imageIndex) => {
        const srcSet = imageSrcSet(image, ['small', 'medium'])
        return (
          <button
            key={image.big}
            type="button"
            data-gallery-thumb={imageIndex}
            tabIndex={imageIndex === activeIndex ? 0 : -1}
            aria-label={photoLabel(imageIndex + 1)}
            aria-current={imageIndex === activeIndex ? 'true' : undefined}
            onClick={() => onSelect(imageIndex)}
            onKeyDown={(event) => handleKeyDown(event, imageIndex)}
            className={cn(
              'relative shrink-0 overflow-hidden border-2 transition-[border-color,opacity]',
              size === 'sm' ? 'h-12 w-16 rounded-lg' : 'h-14 w-20 rounded-xl sm:h-16 sm:w-24',
              tone === 'dark'
                ? imageIndex === activeIndex
                  ? 'border-butter opacity-100'
                  : 'border-transparent opacity-60 hover:opacity-100'
                : imageIndex === activeIndex
                  ? 'border-cobalt opacity-100 ring-2 ring-cobalt/25'
                  : 'border-transparent opacity-70 hover:opacity-100',
              tone === 'dark' ? 'bg-white/10' : 'bg-ink/5',
            )}
          >
            <img
              src={loadImages ? image.small : undefined}
              srcSet={loadImages && srcSet ? srcSet : undefined}
              sizes={loadImages && srcSet ? (size === 'sm' ? '64px' : '96px') : undefined}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
          </button>
        )
      })}
    </div>
  )
}
