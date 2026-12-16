/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- custom searchable category listbox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { CategoryVisualTile } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { categoryIconFor } from '#/lib/catalog'
import {
  buildCategoryIndex,
  categoryBreadcrumb,
  categoryOptionLabel,
  searchCategoryIndex,
  type CategoryIndexEntry,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'

interface CategoryPickerProps {
  locale: Locale
  taxonomy: Taxonomy
  activeId: number | null
  onSelect: (categoryId: number | null) => void
  variant?: 'popover' | 'inline'
  idPrefix: string
}

export function CategoryPicker({
  locale,
  taxonomy,
  activeId,
  onSelect,
  variant = 'popover',
  idPrefix,
}: CategoryPickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listId = `${idPrefix}-category-listbox`

  const index = useMemo(
    () => buildCategoryIndex(taxonomy.categories, locale),
    [taxonomy.categories, locale],
  )
  const activePath = activeId ? categoryBreadcrumb(taxonomy.categories, activeId) : []
  const activeCategory = activePath[activePath.length - 1] ?? null
  const triggerLabel = activeCategory
    ? activePath.map((item) => categoryOptionLabel(locale, item)).join(' › ')
    : locale === 'mk'
      ? 'Сите категории'
      : 'All categories'
  const triggerTone = activeCategory
    ? categoryIconFor(activeCategory.id, activeCategory.title).tone
    : 'butter'

  const results = useMemo(() => searchCategoryIndex(index, query, 60), [index, query])
  const options: Array<CategoryIndexEntry | null> = useMemo(() => [null, ...results], [results])

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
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

  function choose(categoryId: number | null) {
    setOpen(false)
    setQuery('')
    onSelect(categoryId)
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((value) => Math.min(options.length - 1, value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((value) => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const selected = options[activeIndex]
      if (selected === undefined) return
      choose(selected ? selected.id : null)
    }
  }

  const activeOptionId =
    activeIndex === 0
      ? `${idPrefix}-category-all`
      : options[activeIndex]
        ? `${idPrefix}-category-${options[activeIndex]?.id}`
        : undefined

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            setQuery('')
            setActiveIndex(0)
          }
          setOpen(!open)
        }}
        className="border-line bg-surface text-ink hover:border-ink focus:border-cobalt flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-[13px] font-semibold transition-colors"
      >
        {activeCategory ? (
          <CategoryVisualTile
            categoryId={activeCategory.id}
            title={activeCategory.title}
            tone={triggerTone}
            className="size-8 rounded-lg"
          />
        ) : (
          <span
            aria-hidden="true"
            className="border-ink/10 bg-butter/35 grid size-8 shrink-0 place-items-center rounded-lg border"
          >
            <SubjectVisual slug="all-categories" size="xs" />
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">
          {activeCategory ? (
            <span className="flex min-w-0 flex-col">
              <span className="text-muted text-[10px] font-bold tracking-[0.1em] uppercase">
                {locale === 'mk' ? 'Категорија' : 'Category'}
              </span>
              <span className="truncate">{triggerLabel}</span>
            </span>
          ) : (
            triggerLabel
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted size-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          className={cn(
            'border-ink/15 bg-surface shadow-lift z-30 rounded-xl border p-2.5',
            variant === 'popover' ? 'absolute inset-x-0 top-full mt-2' : 'mt-2',
          )}
        >
          <div className="border-line focus-within:border-cobalt flex items-center gap-2 rounded-xl border px-3">
            <Search aria-hidden="true" className="text-muted size-4 shrink-0" />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label={locale === 'mk' ? 'Пребарај категорија' : 'Search categories'}
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={
                locale === 'mk' ? 'Пр. автомобили, гуми, станови…' : 'E.g. cars, tyres, apartments…'
              }
              autoComplete="off"
              className="text-ink placeholder:text-muted/70 h-10 w-full min-w-0 appearance-none bg-transparent text-[13px] font-medium outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus()
                }}
                aria-label={locale === 'mk' ? 'Исчисти пребарување' : 'Clear search'}
                className="text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>

          <ul
            id={listId}
            role="listbox"
            aria-label={locale === 'mk' ? 'Категории' : 'Categories'}
            className="mt-2 max-h-72 overflow-y-auto"
          >
            {options.map((entry, optionIndex) => {
              const isActive = optionIndex === activeIndex
              const isSelected = entry ? entry.id === activeId : activeId === null
              const optionId = entry
                ? `${idPrefix}-category-${entry.id}`
                : `${idPrefix}-category-all`
              const meta = entry
                ? categoryIconFor(entry.id, `${entry.title} ${entry.path}`)
                : { tone: 'butter' as const }
              return (
                <li
                  key={entry?.id ?? 'all'}
                  id={optionId}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(optionIndex)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(entry ? entry.id : null)}
                  className={cn(
                    'flex cursor-pointer items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                    isActive && 'bg-canvas',
                  )}
                >
                  <span className="flex min-w-0 items-start gap-2.5">
                    {entry ? (
                      <CategoryVisualTile
                        categoryId={entry.id}
                        title={`${entry.title} ${entry.path}`}
                        tone={meta.tone}
                        className="size-7 rounded-lg"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="border-ink/10 bg-butter/35 grid size-7 shrink-0 place-items-center rounded-lg border"
                      >
                        <SubjectVisual slug="all-categories" size="2xs" />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="text-ink block truncate font-semibold">
                        {entry
                          ? entry.title
                          : locale === 'mk'
                            ? 'Сите категории'
                            : 'All categories'}
                      </span>
                      {entry && entry.path.includes('›') && (
                        <span className="text-muted mt-0.5 block truncate text-[11px] font-medium">
                          {entry.path.split(' › ').slice(0, -1).join(' › ')}
                        </span>
                      )}
                    </span>
                  </span>
                  {isSelected && (
                    <Check aria-hidden="true" className="text-cobalt mt-1.5 size-4 shrink-0" />
                  )}
                </li>
              )
            })}
            {results.length === 0 && (
              <li className="text-muted flex items-center justify-center gap-2 px-3 py-6 text-center text-sm">
                <Search aria-hidden="true" className="size-4 shrink-0" />
                {locale === 'mk'
                  ? 'Нема категорија за тој поим. Пробај поинаку.'
                  : 'No category matches that. Try another term.'}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
