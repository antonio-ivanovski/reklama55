import type { Locale } from '#/lib/domain'

export function discardProfileChangesMessage(locale: Locale): string {
  return locale === 'mk'
    ? 'Имаш незачувани промени во профилот. Сакаш ли да ја напуштиш страницата без да ги зачуваш?'
    : 'You have unsaved profile changes. Leave without saving them?'
}

/** Asks before leaving a dirty profile tab; defaults to a no-op when confirm is unavailable. */
export function confirmDiscardProfileChanges(
  locale: Locale,
  confirmFn?: (message: string) => boolean,
): boolean {
  const message = discardProfileChangesMessage(locale)
  if (confirmFn) return confirmFn(message)
  if (typeof window === 'undefined' || typeof window.confirm !== 'function') return true
  return window.confirm(message)
}
