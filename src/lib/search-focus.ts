/** Hash the header search shortcut appends when it navigates to the search page. */
export const KEYWORD_FOCUS_HASH = 'keyword'

/** Window event the header dispatches when it is already on the search page. */
export const KEYWORD_FOCUS_EVENT = 'reklama55:focus-keyword'

export function requestKeywordFocus(): void {
  window.dispatchEvent(new Event(KEYWORD_FOCUS_EVENT))
}
