/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-interactions -- bottom sheet is a custom modal dialog with a focus trap, and Escape closes the inline region when focus is inside it */
import { Sparkles, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { useModalBehavior } from '#/lib/use-modal'

const DESKTOP_ROW_QUERY = '(min-width: 768px)'

type SimilarPanelComponent = ComponentType<{ adId: number; locale: Locale }>
type SimilarOpenMode = 'closed' | 'inline' | 'sheet'

function isDesktopRowViewport(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof window.matchMedia === 'function') return window.matchMedia(DESKTOP_ROW_QUERY).matches
  return window.innerWidth >= 768
}

function copyFor(locale: Locale) {
  if (locale === 'mk') {
    return {
      trigger: 'Слични',
      title: 'Слични огласи',
      close: 'Затвори слични огласи',
      loading: 'Се вчитуваат слични огласи…',
      error: 'Сличните огласи не можат да се вчитаат.',
      retry: 'Пробај повторно',
    }
  }
  return {
    trigger: 'Similar',
    title: 'Similar listings',
    close: 'Close similar listings',
    loading: 'Loading similar listings…',
    error: 'Similar listings could not be loaded.',
    retry: 'Try again',
  }
}

export type SimilarActionTrigger = (closeMenu: () => void) => ReactNode

interface SimilarResultsProps {
  adId: number
  locale: Locale
  /** Rows expand inline on desktop and open a sheet on mobile; cards always use a sheet. */
  layout: 'row' | 'card'
  children: (similarAction: SimilarActionTrigger) => ReactNode
}

/**
 * Lazy on-demand similar-results action for search results. The panel module
 * and its data are only loaded after the user opens it. Desktop rows expand
 * inline beneath the row; mobile rows and grid cards open a bottom sheet.
 */
export function SimilarResults({ adId, locale, layout, children }: SimilarResultsProps) {
  const [openMode, setOpenMode] = useState<SimilarOpenMode>('closed')
  const [panelComponent, setPanelComponent] = useState<SimilarPanelComponent | null>(null)
  const [failed, setFailed] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const panelId = useId()
  const open = openMode !== 'closed'
  const inline = openMode === 'inline'
  const sheetOpen = openMode === 'sheet'
  const close = useCallback(() => {
    setOpenMode('closed')
  }, [])
  const closeInline = useCallback(() => {
    setOpenMode('closed')
    const target = returnFocusRef.current?.isConnected ? returnFocusRef.current : triggerRef.current
    returnFocusRef.current = null
    target?.focus()
  }, [])
  const sheetRef = useModalBehavior(sheetOpen, close)
  const copy = copyFor(locale)

  useEffect(() => {
    if (!open || panelComponent || failed) return undefined
    let cancelled = false
    async function loadPanel() {
      try {
        const module = await import('#/features/ads/SimilarPanel')
        if (!cancelled) setPanelComponent(() => module.SimilarPanel)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }
    void loadPanel()
    return () => {
      cancelled = true
    }
  }, [open, panelComponent, failed])

  const similarAction: SimilarActionTrigger = (closeMenu) => (
    <button
      ref={triggerRef}
      type="button"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onClick={() => {
        closeMenu()
        if (openMode !== 'closed') {
          if (inline) closeInline()
          else setOpenMode('closed')
          return
        }
        returnFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        setOpenMode(layout === 'row' && isDesktopRowViewport() ? 'inline' : 'sheet')
      }}
      onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key === 'Escape' && inline) {
          event.preventDefault()
          event.stopPropagation()
          closeMenu()
          closeInline()
        }
      }}
      className={cn(
        'inline-flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-bold transition-colors focus-visible:outline-offset-2 md:h-9',
        open
          ? 'border-ink bg-ink text-surface'
          : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
      )}
    >
      <Sparkles aria-hidden="true" className="size-3.5 shrink-0" />
      <span>{copy.trigger}</span>
    </button>
  )

  let panelBody: ReactNode
  if (panelComponent) {
    const Panel = panelComponent
    panelBody = <Panel key={adId} adId={adId} locale={locale} />
  } else if (failed) {
    panelBody = (
      <div role="alert" className="flex flex-col items-start gap-2 pr-12 text-sm">
        <p className="text-muted font-semibold">{copy.error}</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false)
          }}
          className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border px-3 text-[12.5px] font-bold transition-colors focus-visible:outline-offset-2"
        >
          {copy.retry}
        </button>
      </div>
    )
  } else {
    panelBody = (
      <p role="status" aria-live="polite" className="text-muted pr-12 text-sm font-semibold">
        {copy.loading}
      </p>
    )
  }

  const inlinePanel = inline ? (
    <section
      id={panelId}
      aria-label={copy.title}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== 'Escape') return
        const target = event.target instanceof Element ? event.target : null
        if (target?.closest('[role="dialog"]')) return
        event.preventDefault()
        event.stopPropagation()
        closeInline()
      }}
      className="rounded-card border-line bg-surface shadow-card relative border p-4 sm:p-5"
    >
      <button
        type="button"
        onClick={closeInline}
        aria-label={copy.close}
        className="border-line bg-surface text-ink hover:border-ink absolute top-3 right-3 z-10 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border transition-colors focus-visible:outline-offset-2"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
      {panelBody}
    </section>
  ) : null

  const sheet =
    sheetOpen && typeof document !== 'undefined'
      ? createPortal(
          <div className="fixed inset-0 z-[60] flex flex-col justify-end">
            <button
              type="button"
              aria-label={copy.close}
              onClick={close}
              className="bg-ink/45 absolute inset-0 cursor-default backdrop-blur-[1px]"
              tabIndex={-1}
            />
            <div
              ref={sheetRef}
              id={panelId}
              role="dialog"
              aria-modal="true"
              aria-label={copy.title}
              tabIndex={-1}
              className="bg-surface shadow-lift relative mx-auto flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl focus:outline-none"
            >
              <button
                data-autofocus
                type="button"
                onClick={close}
                aria-label={copy.close}
                className="border-line bg-surface text-ink hover:border-ink absolute top-3 right-3 z-10 grid size-11 cursor-pointer place-items-center rounded-full border transition-colors focus-visible:outline-offset-2"
              >
                <X aria-hidden="true" className="size-5" />
              </button>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {panelBody}
              </div>
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <>
      {children(similarAction)}
      {inlinePanel}
      {sheet}
    </>
  )
}
