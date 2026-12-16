import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '#/lib/cn'

export function GalleryArrow({
  direction,
  onClick,
  label,
  tone = 'light',
  variant = 'default',
  className,
}: {
  direction: 'prev' | 'next'
  onClick: () => void
  label: string
  tone?: 'light' | 'dark'
  /** `card` is the compact hover-revealed overlay used on grid photos. */
  variant?: 'default' | 'card'
  className?: string
}) {
  const Icon = direction === 'prev' ? ChevronLeft : ChevronRight
  const isCard = variant === 'card'
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'absolute top-1/2 z-10 grid -translate-y-1/2 place-items-center rounded-full transition-[opacity,background-color] duration-200 focus-visible:outline-offset-2 motion-reduce:transition-none',
        isCard
          ? cn(
              'size-11 bg-transparent p-0 text-white',
              '[@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0',
              '[@media(hover:hover)]:group-hover/gallery:pointer-events-auto [@media(hover:hover)]:group-hover/gallery:opacity-100',
              '[@media(hover:hover)]:group-focus-within/gallery:pointer-events-auto [@media(hover:hover)]:group-focus-within/gallery:opacity-100',
              direction === 'prev' ? 'left-1' : 'right-1',
            )
          : cn(
              'size-11 backdrop-blur-sm',
              tone === 'light'
                ? 'border-ink/10 bg-surface/92 text-ink shadow-card border hover:bg-surface'
                : 'hover:bg-surface/20 bg-white/10 text-white',
              direction === 'prev' ? 'left-2 sm:left-3' : 'right-2 sm:right-3',
            ),
        className,
      )}
    >
      {isCard ? (
        <span className="group/arrow bg-ink/50 group-hover/arrow:bg-ink/65 grid size-7 place-items-center rounded-full border border-white/20 backdrop-blur-sm transition-colors">
          <Icon aria-hidden="true" className="size-4" />
        </span>
      ) : (
        <Icon aria-hidden="true" className="size-5" />
      )}
    </button>
  )
}

export function GalleryCounter({
  index,
  total,
  className,
}: {
  index: number
  total: number
  className?: string
}) {
  if (total < 2) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        'bg-ink/70 pointer-events-none absolute bottom-2 left-2 z-10 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold text-white tabular-nums backdrop-blur-sm',
        className,
      )}
    >
      {index + 1} / {total}
    </span>
  )
}
