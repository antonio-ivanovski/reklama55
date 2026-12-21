import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '#/lib/cn'

interface AnchoredPopoverProps {
  anchorRef: RefObject<HTMLElement | null>
  panelRef?: RefObject<HTMLDivElement | null>
  className?: string
  children: ReactNode
}

const VIEWPORT_MARGIN = 8
const ANCHOR_GAP = 8

/**
 * Fixed-position popover rendered in a portal so scrollable filter containers
 * cannot clip dropdowns. Inside the full-screen dialog keep the fixed
 * panel beside its trigger so the focus trap follows the visual tab order.
 */
export function AnchoredPopover({
  anchorRef,
  panelRef,
  className,
  children,
}: AnchoredPopoverProps) {
  const ownRef = useRef<HTMLDivElement | null>(null)
  const resolvedRef = panelRef ?? ownRef
  const [placement, setPlacement] = useState<'inline' | 'portal' | null>(null)

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    setPlacement(anchor.closest('[role="dialog"]') ? 'inline' : 'portal')
  }, [anchorRef])

  useLayoutEffect(() => {
    if (!placement) return undefined
    const anchor = anchorRef.current
    const panel = resolvedRef.current
    if (!anchor || !panel) return undefined

    const update = () => {
      const rect = anchor.getBoundingClientRect()
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const availableWidth = Math.max(160, viewportWidth - VIEWPORT_MARGIN * 2)
      const width = Math.min(Math.max(rect.width, 200), availableWidth)
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rect.left, viewportWidth - width - VIEWPORT_MARGIN),
      )
      panel.style.left = `${Math.round(left)}px`
      panel.style.width = `${Math.round(width)}px`
      const panelHeight = panel.offsetHeight
      const spaceBelow = viewportHeight - rect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN
      const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_MARGIN
      const openAbove = spaceBelow < Math.min(panelHeight, 260) && spaceAbove > spaceBelow
      const availableHeight = Math.max(160, openAbove ? spaceAbove : spaceBelow)
      panel.style.maxHeight = `${Math.round(availableHeight)}px`
      if (openAbove) {
        panel.style.top = ''
        panel.style.bottom = `${Math.round(viewportHeight - rect.top + ANCHOR_GAP)}px`
      } else {
        panel.style.bottom = ''
        panel.style.top = `${Math.round(rect.bottom + ANCHOR_GAP)}px`
      }
      panel.style.visibility = 'visible'
    }

    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchorRef, resolvedRef, placement])

  if (!placement) return null
  const content = (
    <div
      ref={resolvedRef}
      style={{ position: 'fixed', top: 0, left: 0, visibility: 'hidden', zIndex: 70 }}
      className={cn('flex flex-col overflow-y-auto overscroll-contain', className)}
    >
      {children}
    </div>
  )
  return placement === 'inline' ? content : createPortal(content, document.body)
}
