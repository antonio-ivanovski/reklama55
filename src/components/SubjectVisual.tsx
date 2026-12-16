import { cn } from '#/lib/cn'
import { subjectIconUrl, type SubjectIconSlug } from '#/lib/subject-icons'

export type SubjectVisualSize = '2xs' | 'xs' | 'sm' | 'md' | 'lg' | 'xl'

const SIZE_CLASS: Record<SubjectVisualSize, string> = {
  '2xs': 'size-4',
  xs: 'size-5',
  sm: 'size-6',
  md: 'size-8',
  lg: 'size-10',
  xl: 'size-12',
}

interface SubjectVisualProps {
  slug: SubjectIconSlug
  size?: SubjectVisualSize
  className?: string
  priority?: boolean
}

/**
 * Renders a custom subject glyph (filter control, spec, hero option) from the
 * shared illustration family. Always decorative: a text label accompanies it.
 */
export function SubjectVisual({
  slug,
  size = 'sm',
  className,
  priority = false,
}: SubjectVisualProps) {
  return (
    <img
      src={subjectIconUrl(slug)}
      alt=""
      aria-hidden="true"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      className={cn(SIZE_CLASS[size], 'shrink-0 object-contain select-none', className)}
    />
  )
}
