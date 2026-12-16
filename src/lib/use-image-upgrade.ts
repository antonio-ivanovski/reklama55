import { useEffect, useRef, useState } from 'react'

type LoadedImageCache = { current: Set<string> | null }

/**
 * Preloads a full-res image in the background when enabled. Returns true only
 * after that exact URL finished loading (or is already in the optional session
 * cache), so low-res stays visible until then.
 */
export function usePreloadedImage(
  src: string | null,
  enabled: boolean,
  cache?: LoadedImageCache,
): boolean {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)

  useEffect(() => {
    if (!src || !enabled || cache?.current?.has(src)) return undefined
    let cancelled = false
    const image = new Image()
    image.decoding = 'async'
    const onLoad = () => {
      if (cancelled) return
      cache?.current?.add(src)
      setLoadedSrc(src)
    }
    const onError = () => {
      if (!cancelled) setLoadedSrc((current) => (current === src ? null : current))
    }
    image.addEventListener('load', onLoad)
    image.addEventListener('error', onError)
    image.src = src
    return () => {
      cancelled = true
      image.removeEventListener('load', onLoad)
      image.removeEventListener('error', onError)
    }
  }, [src, enabled, cache])

  if (!src || !enabled) return false
  if (cache?.current?.has(src)) return true
  return loadedSrc === src
}

/**
 * Tracks when an element approaches the viewport so offscreen galleries/cards
 * can defer full-res upgrades. Falls back to immediate upgrades without
 * IntersectionObserver.
 */
export function useNearViewport<T extends HTMLElement = HTMLDivElement>(priority = false) {
  const ref = useRef<T | null>(null)
  const [near, setNear] = useState(() => priority || typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (near || typeof IntersectionObserver === 'undefined') return undefined
    const node = ref.current
    if (!node) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setNear(true)
            observer.disconnect()
            break
          }
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [near])

  return { ref, near: near || priority }
}

/** Best-effort save-data preference check (safe on SSR). */
export function isSaveDataEnabled(): boolean {
  if (typeof navigator === 'undefined') return false
  return Boolean(
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData,
  )
}
