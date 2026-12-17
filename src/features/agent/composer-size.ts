const FALLBACK_MAX_HEIGHT = 144

/** Grows the composer textarea with its content, capped by its CSS `max-height`. */
export function resizeComposerTextarea(textarea: HTMLTextAreaElement | null): void {
  if (!textarea) return
  textarea.style.height = 'auto'
  const cap = Number.parseFloat(window.getComputedStyle(textarea).maxHeight)
  const max = Number.isFinite(cap) && cap > 0 ? cap : FALLBACK_MAX_HEIGHT
  textarea.style.height = `${Math.min(textarea.scrollHeight, max)}px`
}
