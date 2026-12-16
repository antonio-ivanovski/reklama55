/* oxlint-disable jsx-a11y/prefer-tag-over-role -- portaled anchored popover and bottom sheet are custom dialogs with managed focus and Escape handling */
import { X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { useModalBehavior } from '#/lib/use-modal'

const DESKTOP_MAX_WIDTH = 384
const VIEWPORT_GAP = 8

function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(max-width: 639px)').matches
  }
  return window.innerWidth <= 639
}

interface PopoverPosition {
  top: number
  left: number
  width: number
}

function calculatePosition(anchor: HTMLElement | null, panel: HTMLElement | null): PopoverPosition {
  if (typeof window === 'undefined') {
    return { top: VIEWPORT_GAP, left: VIEWPORT_GAP, width: DESKTOP_MAX_WIDTH }
  }
  const viewportWidth = window.innerWidth
  const viewportHeight = window.innerHeight
  const width = Math.min(DESKTOP_MAX_WIDTH, Math.max(240, viewportWidth - VIEWPORT_GAP * 2))
  if (!anchor) return { top: VIEWPORT_GAP, left: VIEWPORT_GAP, width }
  const rect = anchor.getBoundingClientRect()
  const panelHeight = panel?.offsetHeight ?? 0
  const maxLeft = Math.max(VIEWPORT_GAP, viewportWidth - width - VIEWPORT_GAP)
  const left = Math.min(Math.max(VIEWPORT_GAP, rect.right - width), maxLeft)
  const below = rect.bottom + VIEWPORT_GAP
  const above = rect.top - VIEWPORT_GAP - panelHeight
  const availableBelow = viewportHeight - below - VIEWPORT_GAP
  const placeAbove = panelHeight > 0 && availableBelow < panelHeight && above >= VIEWPORT_GAP
  const top = placeAbove
    ? above
    : Math.min(below, Math.max(VIEWPORT_GAP, viewportHeight - panelHeight - VIEWPORT_GAP))
  return { top, left, width }
}

interface AlertPopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  onClose: () => void
  title: string
  locale: Locale
  children: ReactNode
  className?: string
}

function PopoverCloseButton({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const label = locale === 'mk' ? 'Затвори' : 'Close'
  return (
    <button
      type="button"
      data-autofocus="true"
      onClick={onClose}
      aria-label={label}
      title={label}
      className="border-line bg-surface text-ink hover:border-ink focus-visible:outline-ink absolute top-1 right-1 grid size-11 place-items-center rounded-full border transition-colors focus-visible:outline-offset-2"
    >
      <X aria-hidden="true" className="size-4" />
    </button>
  )
}

function AnchoredPopover({
  anchorRef,
  onClose,
  title,
  locale,
  children,
  className,
}: AlertPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const skipRestoreRef = useRef(false)
  const [position, setPosition] = useState<PopoverPosition>(() => calculatePosition(null, null))

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    const update = () => {
      setPosition(calculatePosition(anchorRef.current, panelRef.current))
    }
    update()
    const panel = panelRef.current
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    let observer: ResizeObserver | null = null
    if (panel && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(update)
      observer.observe(panel)
    }
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      observer?.disconnect()
    }
  }, [anchorRef])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const firstFocusable =
      panel?.querySelector<HTMLElement>('[data-autofocus]') ??
      panel?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])',
      )
    if (firstFocusable) firstFocusable.focus()
    else panel?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
      }
    }
    function handlePointerDown(event: PointerEvent) {
      const target = event.target instanceof Node ? event.target : null
      if (!target) return
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return
      skipRestoreRef.current = true
      onCloseRef.current()
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown)
      if (!skipRestoreRef.current && previous?.isConnected) previous.focus()
    }
  }, [anchorRef])

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      style={{
        position: 'fixed',
        top: position.top,
        left: position.left,
        width: position.width,
        maxHeight: `min(32rem, calc(100dvh - ${VIEWPORT_GAP * 2}px))`,
        zIndex: 80,
      }}
      className={cn(
        'border-ink bg-surface shadow-lift overflow-y-auto overscroll-contain rounded-[20px] border-2 p-3.5 focus:outline-none',
        className,
      )}
    >
      <div className="min-w-0 pr-12">{children}</div>
      <PopoverCloseButton locale={locale} onClose={onClose} />
    </div>
  )
}

function MobileSheet({
  onClose,
  title,
  locale,
  children,
  className,
}: Omit<AlertPopoverProps, 'anchorRef'>) {
  const containerRef = useModalBehavior(true, onClose)
  const closeLabel = locale === 'mk' ? 'Затвори' : 'Close'
  return (
    <div className="fixed inset-0 z-[80] flex flex-col justify-end">
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        tabIndex={-1}
        className="bg-ink/45 absolute inset-0 cursor-default backdrop-blur-[1px]"
      />
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          'border-ink bg-surface shadow-lift relative max-h-[88dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] focus:outline-none',
          className,
        )}
      >
        <div className="min-w-0 pr-12">{children}</div>
        <PopoverCloseButton locale={locale} onClose={onClose} />
      </div>
    </div>
  )
}

/**
 * Anchored dialog on desktop, bottom sheet on small screens. Mounted only
 * while open so focus restoration and Escape/outside-dismiss behavior are
 * scoped to one open session.
 */
export function AlertPopover(props: AlertPopoverProps) {
  const [isMobile, setIsMobile] = useState(isMobileViewport)

  useEffect(() => {
    const update = () => {
      setIsMobile(isMobileViewport())
    }
    update()
    const query =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 639px)') : null
    query?.addEventListener?.('change', update)
    window.addEventListener('resize', update)
    return () => {
      query?.removeEventListener?.('change', update)
      window.removeEventListener('resize', update)
    }
  }, [])

  if (typeof document === 'undefined') return null
  return createPortal(
    isMobile ? <MobileSheet {...props} /> : <AnchoredPopover {...props} />,
    document.body,
  )
}
