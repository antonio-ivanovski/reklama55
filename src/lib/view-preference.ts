import type { SearchView } from './domain'

const VIEW_STORAGE_KEY = 'reklama55:view'

export function readStoredView(): SearchView | null {
  if (typeof window === 'undefined') return null
  try {
    const value = window.localStorage.getItem(VIEW_STORAGE_KEY)
    return value === 'grid' || value === 'rows' ? value : null
  } catch {
    return null
  }
}

export function writeStoredView(view: SearchView): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VIEW_STORAGE_KEY, view)
  } catch {
    // Storage can be unavailable in private modes; the URL param still works.
  }
}
