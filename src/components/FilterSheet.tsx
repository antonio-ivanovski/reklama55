/* oxlint-disable jsx-a11y/prefer-tag-over-role -- bottom sheet is a custom modal dialog with focus trap */
import { SlidersHorizontal, X } from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { FilterForm } from '#/components/FilterForm'
import type { Locale, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import { buildSearchQueryString, type SearchUrlState } from '#/lib/search-params'
import { useModalBehavior } from '#/lib/use-modal'

interface FilterSheetProps {
  open: boolean
  onClose: () => void
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
  schema: FilterSchema
  /** Focus the keyword field instead of the close button when the sheet opens. */
  focusKeyword?: boolean
}

export function FilterSheet({
  open,
  onClose,
  locale,
  taxonomy,
  state,
  schema,
  focusKeyword = false,
}: FilterSheetProps) {
  const containerRef = useModalBehavior(open, onClose)
  // Runs after the modal's initial focus, so it wins over the close button.
  useEffect(() => {
    if (!open || !focusKeyword) return
    const input = containerRef.current?.querySelector<HTMLInputElement>('#sheet-q')
    input?.focus()
    input?.scrollIntoView({ block: 'center' })
  }, [containerRef, focusKeyword, open])
  if (!open) return null

  const title = locale === 'mk' ? 'Филтри' : 'Filters'
  const closeLabel = locale === 'mk' ? 'Затвори филтри' : 'Close filters'

  const content = (
    <div className="fixed inset-0 z-[60] flex flex-col justify-end lg:hidden">
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="bg-ink/45 absolute inset-0 cursor-default backdrop-blur-[1px]"
        tabIndex={-1}
      />
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="bg-surface shadow-lift relative flex h-[94dvh] max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl focus:outline-none"
      >
        <div className="border-line/80 flex items-center justify-between gap-3 border-b px-5 py-4">
          <h2 className="font-display flex items-center gap-2 text-lg font-extrabold tracking-[-0.03em]">
            <span className="border-line bg-canvas grid size-8 shrink-0 place-items-center rounded-lg border">
              <SlidersHorizontal aria-hidden="true" className="size-4" />
            </span>
            {title}
          </h2>
          <button
            data-autofocus
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="border-line bg-surface text-ink hover:border-ink grid size-11 place-items-center rounded-full border transition-colors"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          <FilterForm
            key={buildSearchQueryString(state)}
            locale={locale}
            taxonomy={taxonomy}
            state={state}
            schema={schema}
            idPrefix="sheet"
            variant="sheet"
            onApplied={onClose}
          />
        </div>
      </div>
    </div>
  )

  if (typeof document === 'undefined') return null
  return createPortal(content, document.body)
}
