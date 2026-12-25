/* oxlint-disable jsx-a11y/prefer-tag-over-role -- bottom sheet is a custom modal dialog with focus trap */
import { SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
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

/**
 * Pin the mobile sheet to the visual viewport rather than the layout viewport.
 * Pinch/page zoom and browser chrome can make `100dvh`/`fixed inset-0` disagree
 * with what is actually on screen (especially on Android browsers), which
 * leaves the sheet clipped to a fraction of the display.
 */
function applyVisualViewportBox(element: HTMLDivElement) {
  const viewport = window.visualViewport
  const left = viewport?.offsetLeft ?? 0
  const top = viewport?.offsetTop ?? 0
  const width = viewport?.width ?? window.innerWidth
  const height = viewport?.height ?? window.innerHeight
  element.style.inset = 'auto'
  element.style.left = `${left}px`
  element.style.top = `${top}px`
  element.style.width = `${width}px`
  element.style.height = `${height}px`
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
  const overlayRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
    const overlay = overlayRef.current
    if (!overlay) return undefined
    const update = () => applyVisualViewportBox(overlay)
    update()
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [open])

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
    <div ref={overlayRef} className="fixed inset-0 z-[60] flex flex-col lg:hidden">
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
        className="bg-surface text-ink relative flex h-full max-h-full w-full min-w-0 flex-col overflow-hidden focus:outline-none"
      >
        <div className="border-line flex min-w-0 shrink-0 items-center justify-between gap-3 border-b px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
          <h2 className="flex min-w-0 items-center gap-2 text-[17px] font-extrabold tracking-[-0.02em]">
            <SlidersHorizontal aria-hidden="true" className="text-cobalt size-4 shrink-0" />
            <span className="truncate">{title}</span>
          </h2>
          <button
            data-autofocus
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt grid size-11 shrink-0 place-items-center rounded-full border transition-colors"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-5 pt-4">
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
