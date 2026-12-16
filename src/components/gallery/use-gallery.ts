import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

export type GalleryDirection = 'next' | 'prev' | 'none'

export function clampGalleryIndex(index: number, total: number): number {
  if (total < 1) return 0
  return Math.max(0, Math.min(index, total - 1))
}

/**
 * Shared carousel state: clamped index, wrap-around navigation and keyboard
 * arrow handling. Keeps the active index consistent when images change and
 * records the outgoing slide + direction for a flash-free transition.
 */
export function useGalleryState(total: number, initialIndex = 0) {
  const [rawIndex, setRawIndex] = useState(() => clampGalleryIndex(initialIndex, total))
  const [transition, setTransition] = useState<{
    previousIndex: number | null
    direction: GalleryDirection
  }>({ previousIndex: null, direction: 'none' })
  const index = clampGalleryIndex(rawIndex, total)

  const setIndex = useCallback(
    (next: number, direction?: GalleryDirection) => {
      const target = clampGalleryIndex(next, total)
      if (target === index) return
      setTransition({
        previousIndex: index,
        direction: direction ?? (target > index ? 'next' : 'prev'),
      })
      setRawIndex(target)
    },
    [index, total],
  )

  const go = useCallback(
    (delta: number) => {
      if (total < 2) return
      const target = (Math.min(index, total - 1) + delta + total) % total
      if (target === index) return
      setTransition({
        previousIndex: index,
        direction: delta > 0 ? 'next' : 'prev',
      })
      setRawIndex(target)
    },
    [index, total],
  )

  const resetTransition = useCallback(() => {
    setTransition({ previousIndex: null, direction: 'none' })
  }, [])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (total < 2) return
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      go(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      go(1)
    }
  }

  return {
    index,
    previousIndex: transition.previousIndex,
    direction: transition.direction,
    setIndex,
    go,
    handleKeyDown,
    resetTransition,
  }
}

/**
 * Horizontal pointer swipe navigation with a click-suppression helper so a
 * drag across a clickable image does not also open the lightbox.
 */
export function useSwipeNavigation(onStep: (delta: number) => void, enabled: boolean) {
  const startRef = useRef<{ x: number; y: number; pointerId: number } | null>(null)
  const swipedRef = useRef(false)

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    swipedRef.current = false
    if (!enabled || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) {
      startRef.current = null
      return
    }
    startRef.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
  }

  function onPointerUp(event: PointerEvent<HTMLElement>) {
    const start = startRef.current
    startRef.current = null
    if (!start || !enabled || start.pointerId !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true
      onStep(dx < 0 ? 1 : -1)
    }
  }

  function onPointerCancel() {
    startRef.current = null
  }

  function consumeSwipeClick(): boolean {
    if (!swipedRef.current) return false
    swipedRef.current = false
    return true
  }

  return {
    handlers: { onPointerDown, onPointerUp, onPointerCancel },
    consumeSwipeClick,
  }
}
