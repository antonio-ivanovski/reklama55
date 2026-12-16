/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- searchable combobox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import type { AdFormOption } from '#/lib/ad-form'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

const MAX_RENDERED_OPTIONS = 80

/**
 * Searchable single-select used for large dynamic ad-form option lists
 * (e.g. thousands of car models dependent on the chosen brand).
 */
export function AdFormSelect({
  id,
  locale,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  disabledHint,
  error,
}: {
  id: string
  locale: Locale
  options: readonly AdFormOption[]
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled?: boolean
  disabledHint?: string
  error?: string | undefined
}) {
  const mk = locale === 'mk'
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listId = `${id}-listbox`

  const selected = options.find((option) => option.value === value) ?? null

  const rendered = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return options.slice(0, MAX_RENDERED_OPTIONS)
    const folded = foldText(trimmed)
    return options
      .filter((option) => matchesFoldedQuery(foldText(option.label), folded))
      .slice(0, MAX_RENDERED_OPTIONS)
  }, [options, query])

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  function choose(nextValue: string) {
    onChange(nextValue)
    setOpen(false)
    setQuery('')
    triggerRef.current?.focus()
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(Math.max(0, rendered.length - 1), index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = rendered[activeIndex]
      if (option) choose(option.value)
    }
  }

  if (disabled) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="border-line bg-canvas/60 text-muted/80 flex h-11 w-full cursor-not-allowed items-center justify-between gap-2 rounded-xl border px-3.5 text-sm font-semibold">
          <span className="truncate">{placeholder}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </div>
        {disabledHint && <p className="text-muted text-xs font-medium">{disabledHint}</p>}
      </div>
    )
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-describedby={error ? `${id}-error` : undefined}
        onClick={() => {
          if (!open) {
            setQuery('')
            setActiveIndex(0)
          }
          setOpen((current) => !current)
        }}
        className={cn(
          'border-line bg-surface text-ink hover:border-ink focus-visible:border-cobalt flex h-11 w-full items-center justify-between gap-2 rounded-xl border px-3.5 text-left text-sm font-semibold transition-colors',
          open && 'border-cobalt',
          error && 'border-danger',
          value && 'pr-14',
        )}
      >
        <span className={cn('truncate', !selected && 'text-muted/80 font-medium')}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted size-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {value && (
        <button
          type="button"
          aria-label={mk ? 'Исчисти избор' : 'Clear selection'}
          onClick={() => onChange('')}
          className="text-muted hover:text-ink absolute top-1/2 right-8 grid size-6 -translate-y-1/2 place-items-center rounded-full transition-colors"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}

      {open && (
        <div className="border-ink/15 bg-surface shadow-lift absolute inset-x-0 top-full z-30 mt-2 rounded-2xl border p-2">
          <div className="border-line focus-within:border-cobalt flex items-center gap-2 rounded-xl border px-3">
            <Search aria-hidden="true" className="text-muted size-4 shrink-0" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label={mk ? 'Пребарај опции' : 'Search options'}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={mk ? 'Пиши за пребарување…' : 'Type to search…'}
              autoComplete="off"
              className="text-ink placeholder:text-muted/70 h-11 w-full min-w-0 bg-transparent text-sm font-medium outline-none"
            />
          </div>
          <ul
            id={listId}
            role="listbox"
            aria-label={mk ? 'Опции' : 'Options'}
            className="mt-1.5 max-h-64 overflow-y-auto"
          >
            {rendered.map((option, index) => {
              const isSelected = option.value === value
              const isActive = index === activeIndex
              return (
                <li
                  key={option.value}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.value)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
                    isActive && 'bg-canvas',
                    isSelected && 'font-extrabold',
                  )}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected && (
                    <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                  )}
                </li>
              )
            })}
            {rendered.length === 0 && (
              <li className="text-muted px-3 py-6 text-center text-sm">
                {mk ? 'Нема резултати за тој поим.' : 'No matches for that search.'}
              </li>
            )}
          </ul>
          {options.length > MAX_RENDERED_OPTIONS && (
            <p className="text-muted border-line/70 border-t px-3 pt-2 text-[11px] font-medium">
              {mk
                ? `Прикажани првите ${MAX_RENDERED_OPTIONS} од ${options.length}. Напиши за да прецизираш.`
                : `Showing the first ${MAX_RENDERED_OPTIONS} of ${options.length}. Type to narrow down.`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
