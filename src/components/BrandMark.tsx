import { Link } from '@tanstack/react-router'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

export function BrandGlyph({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'border-ink bg-cobalt text-surface shadow-tag relative grid size-10 -rotate-2 place-items-center rounded-[11px] border-2 transition-transform duration-300 group-hover:rotate-0',
        className,
      )}
    >
      <span className="bg-canvas absolute top-1.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full" />
      <span className="font-display pt-1 text-[11px] leading-none font-extrabold">55</span>
    </span>
  )
}

export function BrandMark({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <Link
      to="/$locale"
      params={{ locale }}
      aria-label="reklama55 — почетна"
      className={cn('group inline-flex items-center gap-2.5', className)}
    >
      <BrandGlyph />
      <span className="font-display text-[17px] leading-none font-extrabold tracking-[-0.03em]">
        reklama<span className="text-cobalt">55</span>
      </span>
    </Link>
  )
}
