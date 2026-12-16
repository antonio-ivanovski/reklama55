import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

interface AdGalleryProps {
  images: string[]
  title: string
  locale: Locale
}

export function AdGallery({ images, title, locale }: AdGalleryProps) {
  const [index, setIndex] = useState(0)
  const safeImages = images.length > 0 ? images : []
  const active = Math.min(index, Math.max(0, safeImages.length - 1))
  const current = safeImages[active]

  if (!current) {
    return (
      <div className="pattern-grid rounded-card border-ink/10 bg-mintblock/50 aspect-[4/3] w-full border sm:aspect-[16/10]">
        <span className="sr-only">{title}</span>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-card border-ink/10 bg-ink/5 relative overflow-hidden border">
        <div className="aspect-[4/3] w-full sm:aspect-[16/10]">
          <img
            key={current}
            src={current}
            alt={safeImages.length > 1 ? `${title} — ${active + 1}` : title}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            className="animate-rise size-full object-cover"
          />
        </div>

        {safeImages.length > 1 && (
          <>
            <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
              <span className="bg-ink/80 rounded-full px-2.5 py-1 text-xs font-bold text-white backdrop-blur-sm">
                {active + 1} / {safeImages.length}
              </span>
            </div>
            <button
              type="button"
              aria-label={locale === 'mk' ? 'Претходна слика' : 'Previous photo'}
              onClick={() =>
                setIndex((value) => (value - 1 + safeImages.length) % safeImages.length)
              }
              className="border-ink/10 bg-surface/92 text-ink shadow-card absolute top-1/2 left-3 grid size-10 -translate-y-1/2 place-items-center rounded-full border transition-transform hover:scale-105"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <button
              type="button"
              aria-label={locale === 'mk' ? 'Следна слика' : 'Next photo'}
              onClick={() => setIndex((value) => (value + 1) % safeImages.length)}
              className="border-ink/10 bg-surface/92 text-ink shadow-card absolute top-1/2 right-3 grid size-10 -translate-y-1/2 place-items-center rounded-full border transition-transform hover:scale-105"
            >
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </>
        )}
      </div>

      {safeImages.length > 1 && (
        <fieldset className="m-0 -mx-1 flex min-w-0 snap-x gap-2 overflow-x-auto border-0 p-0 px-1 pb-1">
          <legend className="sr-only">{locale === 'mk' ? 'Галерија' : 'Gallery'}</legend>
          {safeImages.map((image, imageIndex) => (
            <button
              key={image}
              type="button"
              aria-label={locale === 'mk' ? `Слика ${imageIndex + 1}` : `Photo ${imageIndex + 1}`}
              aria-current={imageIndex === active ? 'true' : undefined}
              onClick={() => setIndex(imageIndex)}
              className={cn(
                'relative h-16 w-24 shrink-0 snap-start overflow-hidden rounded-xl border-2 bg-ink/5 transition-[border-color,opacity]',
                imageIndex === active
                  ? 'border-cobalt opacity-100 ring-2 ring-cobalt/25'
                  : 'border-transparent opacity-70 hover:opacity-100',
              )}
            >
              <img
                src={image}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            </button>
          ))}
        </fieldset>
      )}
    </div>
  )
}
