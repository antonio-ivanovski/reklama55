import { useEffect, useState } from 'react'

/**
 * Preloads a full-res image in the background when enabled. Returns true only
 * after that exact URL finished loading, so low-res stays visible until then.
 */
export function usePreloadedImage(src: string | null, enabled: boolean): boolean {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)

  useEffect(() => {
    if (!src || !enabled) return
    let cancelled = false
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => {
      if (!cancelled) setLoadedSrc(src)
    }
    image.onerror = () => {
      if (!cancelled) setLoadedSrc((current) => (current === src ? null : current))
    }
    image.src = src
    return () => {
      cancelled = true
      image.onload = null
      image.onerror = null
    }
  }, [src, enabled])

  if (!src || !enabled) return false
  return loadedSrc === src
}
