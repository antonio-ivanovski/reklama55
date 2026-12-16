import { ChevronLeft, ChevronRight } from 'lucide-react'

import { cn } from '#/lib/cn'

export function GalleryArrow({
  direction,
  onClick,
  label,
  tone = 'light',
  className,
}: {
  direction: 'prev' | 'next'
  onClick: () => void
  label: string
  tone?: 'light' | 'dark'
  className?: string
}) {
  const Icon = direction === 'prev' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'absolute top-1/2 z-10 grid size-11 -translate-y-1/2 place-items-center rounded-full backdrop-blur-sm transition-[opacity,background-color]',
        tone === 'light'
          ? 'border-ink/10 bg-surface/92 text-ink shadow-card border hover:bg-surface'
          : 'hover:bg-surface/20 bg-white/10 text-white',
        direction === 'prev' ? 'left-2 sm:left-3' : 'right-2 sm:right-3',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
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
        'bg-ink/75 pointer-events-none absolute bottom-2 left-2 z-10 rounded-full px-2 py-1 text-[11px] font-semibold text-white tabular-nums backdrop-blur-sm',
        className,
      )}
    >
      {index + 1} / {total}
    </span>
  )
}
