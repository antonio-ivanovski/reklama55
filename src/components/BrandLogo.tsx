import { brandLogoSlug, brandLogoUrl, brandMonogram } from '#/lib/brand-logos'
import { cn } from '#/lib/cn'

export type BrandLogoSize = 'xs' | 'sm' | 'md' | 'lg'

const SIZE_CLASS: Record<BrandLogoSize, string> = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-7',
  lg: 'size-9',
}

const MONOGRAM_TEXT_CLASS: Record<BrandLogoSize, string> = {
  xs: 'text-[7px]',
  sm: 'text-[8px]',
  md: 'text-[10px]',
  lg: 'text-xs',
}

interface BrandLogoProps {
  /** Upstream option label, e.g. "VW Volkswagen" or "Apple ( iPhone)". */
  name: string
  size?: BrandLogoSize
  className?: string
  /** Decorative by default (label rendered next to it); set false for standalone logo tiles. */
  decorative?: boolean
}

/**
 * Monochrome brand mark tinted with `currentColor` via CSS mask, or a compact
 * monogram tile when the brand has no self-hosted logo.
 */
export function BrandLogo({ name, size = 'md', className, decorative = true }: BrandLogoProps) {
  const slug = brandLogoSlug(name)
  const accessibility = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'img', 'aria-label': name.trim() }

  if (slug) {
    const url = brandLogoUrl(slug)
    return (
      <span
        {...accessibility}
        className={cn('inline-block shrink-0 bg-current', SIZE_CLASS[size], className)}
        style={{
          maskImage: `url(${url})`,
          WebkitMaskImage: `url(${url})`,
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          maskPosition: 'center',
          WebkitMaskPosition: 'center',
          maskSize: 'contain',
          WebkitMaskSize: 'contain',
        }}
      />
    )
  }

  return (
    <span
      {...accessibility}
      className={cn(
        'border-ink/15 bg-surface/70 text-ink font-display inline-grid shrink-0 place-items-center rounded-md border leading-none font-extrabold',
        SIZE_CLASS[size],
        MONOGRAM_TEXT_CLASS[size],
        className,
      )}
    >
      {pruneMonogram(name)}
    </span>
  )
}

function pruneMonogram(name: string): string {
  return brandMonogram(name)
}
