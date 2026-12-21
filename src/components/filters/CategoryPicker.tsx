/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- custom searchable category tree listbox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import {
  buildCategoryIndex,
  categoryBreadcrumb,
  categoryChildren,
  categoryOptionLabel,
  searchCategoryIndex,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'

import { AnchoredPopover } from './AnchoredPopover'

interface CategoryPickerProps {
  locale: Locale
  taxonomy: Taxonomy
  activeId: number | null
  onSelect: (categoryId: number | null) => void
  variant?: 'popover' | 'inline'
  idPrefix: string
}

interface PickerRow {
  key: string
  label: string
  subtitle?: string
  selected: boolean
  drill?: boolean
  visual: { kind: 'all-categories' } | { kind: 'category'; categoryId: number; title: string }
  activate: () => void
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
  const [branchId, setBranchId] = useState<number | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listId = `${idPrefix}-category-listbox`

  const index = useMemo(
    () => buildCategoryIndex(taxonomy.categories, locale),
    [taxonomy.categories, locale],
  )
  const activePath = activeId ? categoryBreadcrumb(taxonomy.categories, activeId) : []
  const activeCategory = activePath[activePath.length - 1] ?? null
  const triggerLabel = activeCategory
    ? categoryOptionLabel(locale, activeCategory)
    : locale === 'mk'
      ? 'Сите категории'
      : 'All categories'

  const trimmedQuery = query.trim()
  const searching = trimmedQuery.length > 0
  const searchResults = useMemo(
    () => (searching ? searchCategoryIndex(index, query, 60) : []),
    [index, query, searching],
  )
  const branchPath = useMemo(
    () => (branchId != null ? categoryBreadcrumb(taxonomy.categories, branchId) : []),
    [taxonomy.categories, branchId],
  )
  const branchCategory = branchPath[branchPath.length - 1] ?? null
  const branchChildren = useMemo(
    () => categoryChildren(taxonomy.categories, branchId),
    [taxonomy.categories, branchId],
  )

  function branchForActive(): number | null {
    if (activeId == null) return null
    const path = categoryBreadcrumb(taxonomy.categories, activeId)
    const active = path[path.length - 1]
    return active?.parentId ?? null
  }

  function close() {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
  }

  function choose(categoryId: number | null) {
    close()
    onSelect(categoryId)
  }

  function activateRow(row: PickerRow | undefined) {
    if (!row) return
    if (!row.drill) triggerRef.current?.focus()
    row.activate()
  }

  function goToBranch(id: number | null) {
    setBranchId(id)
    setQuery('')
    setActiveIndex(0)
    inputRef.current?.focus()
  }

  const rows: PickerRow[] = []
  if (searching) {
    for (const entry of searchResults) {
      const parentPath = entry.path.includes('›')
        ? entry.path.split(' › ').slice(0, -1).join(' › ')
        : undefined
      rows.push({
        key: `search-${entry.id}`,
        label: entry.title,
        ...(parentPath ? { subtitle: parentPath } : {}),
        selected: entry.id === activeId,
        visual: {
          kind: 'category',
          categoryId: entry.id,
          title: `${entry.title} ${entry.path}`,
        },
        activate: () => choose(entry.id),
      })
    }
  } else {
    if (branchId == null) {
      rows.push({
        key: 'all-categories',
        label: locale === 'mk' ? 'Сите категории' : 'All categories',
        selected: activeId === null,
        visual: { kind: 'all-categories' },
        activate: () => choose(null),
      })
    } else if (branchCategory) {
      rows.push({
        key: `all-${branchCategory.id}`,
        label: locale === 'mk' ? 'Сите' : 'All',
        subtitle: categoryOptionLabel(locale, branchCategory),
        selected: activeId === branchCategory.id,
        visual: {
          kind: 'category',
          categoryId: branchCategory.id,
          title: branchCategory.title,
        },
        activate: () => choose(branchCategory.id),
      })
    }
    for (const category of branchChildren) {
      const hasChildren = categoryChildren(taxonomy.categories, category.id).length > 0
      rows.push({
        key: `category-${category.id}`,
        label: categoryOptionLabel(locale, category),
        selected: category.id === activeId,
        drill: hasChildren,
        visual: {
          kind: 'category',
          categoryId: category.id,
          title: category.title,
        },
        activate: () => {
          if (hasChildren) {
            setBranchId(category.id)
            setQuery('')
            setActiveIndex(0)
          } else {
            choose(category.id)
          }
        },
      })
    }
  }

  const activeRowIndex =
    rows.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), rows.length - 1)
  const activeOptionId =
    activeRowIndex >= 0 ? `${idPrefix}-category-row-${activeRowIndex}` : undefined
  const breadcrumbItems: Array<{ id: number | null; label: string }> = [
    { id: null, label: locale === 'mk' ? 'Сите' : 'All' },
    ...branchPath.map((item) => ({ id: item.id, label: categoryOptionLabel(locale, item) })),
  ]

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return
    function handlePointer(event: MouseEvent) {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      ) {
        setOpen(false)
      }
    }
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((value) => Math.min(Math.max(rows.length - 1, 0), value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((value) => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      activateRow(rows[activeRowIndex])
    }
  }

  const emptyLabel = searching
    ? locale === 'mk'
      ? 'Нема категорија за тој поим. Пробај поинаку.'
      : 'No category matches that. Try another term.'
    : locale === 'mk'
      ? 'Нема достапни категории.'
      : 'No categories available.'

  const panelContent = (
    <>
      <div className="border-line focus-within:border-cobalt flex items-center gap-2 rounded-xl border px-2.5">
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
              setActiveIndex(0)
              inputRef.current?.focus()
            }}
            aria-label={locale === 'mk' ? 'Исчисти пребарување' : 'Clear search'}
            className="text-muted hover:text-cobalt"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>

      {!searching && breadcrumbItems.length > 1 && (
        <nav
          aria-label={locale === 'mk' ? 'Патека на категории' : 'Category path'}
          className="text-muted mt-2 flex items-center gap-1 overflow-x-auto px-1 text-[11px] font-semibold whitespace-nowrap"
        >
          {breadcrumbItems.map((item, itemIndex) => {
            const isLast = itemIndex === breadcrumbItems.length - 1
            return (
              <span key={item.id ?? 'root'} className="inline-flex shrink-0 items-center gap-1">
                {itemIndex > 0 && (
                  <ChevronRight aria-hidden="true" className="size-3 shrink-0 opacity-60" />
                )}
                {isLast ? (
                  <span aria-current="page" className="text-ink">
                    {item.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => goToBranch(item.id)}
                    className="hover:text-cobalt transition-colors"
                  >
                    {item.label}
                  </button>
                )}
              </span>
            )
          })}
        </nav>
      )}

      <ul
        id={listId}
        role="listbox"
        aria-label={locale === 'mk' ? 'Категории' : 'Categories'}
        className="mt-2 max-h-72 overflow-y-auto"
      >
        {rows.map((row, rowIndex) => {
          const isActive = rowIndex === activeRowIndex
          return (
            <li
              key={row.key}
              id={`${idPrefix}-category-row-${rowIndex}`}
              role="option"
              aria-selected={row.selected}
              onMouseEnter={() => setActiveIndex(rowIndex)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => activateRow(row)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                isActive && 'bg-canvas',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                {row.visual.kind === 'all-categories' ? (
                  <SubjectVisual slug="all-categories" size="xs" className="shrink-0" />
                ) : (
                  <CategoryVisual
                    categoryId={row.visual.categoryId}
                    title={row.visual.title}
                    size="xs"
                    className="shrink-0"
                  />
                )}
                <span className="min-w-0">
                  <span
                    className={cn(
                      'text-ink block truncate',
                      row.selected ? 'font-extrabold' : 'font-semibold',
                    )}
                  >
                    {row.label}
                  </span>
                  {row.subtitle && (
                    <span className="text-muted mt-0.5 block truncate text-[11px] font-medium">
                      {row.subtitle}
                    </span>
                  )}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 self-center">
                {row.selected && (
                  <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                )}
                {row.drill && (
                  <ChevronRight aria-hidden="true" className="text-muted size-4 shrink-0" />
                )}
              </span>
            </li>
          )
        })}
        {rows.length === 0 && (
          <li className="text-muted flex items-center justify-center gap-2 px-3 py-6 text-center text-sm">
            <Search aria-hidden="true" className="size-4 shrink-0" />
            {emptyLabel}
          </li>
        )}
      </ul>
    </>
  )

  const panelClass = 'border-line bg-surface shadow-lift rounded-card border p-2.5'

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
            setBranchId(branchForActive())
          }
          setOpen(!open)
        }}
        className="border-line bg-surface text-ink hover:border-cobalt focus:border-cobalt flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left text-[13px] font-semibold transition-colors"
      >
        {activeCategory ? (
          <CategoryVisual
            categoryId={activeCategory.id}
            title={activeCategory.title}
            size="xs"
            className="shrink-0"
          />
        ) : (
          <SubjectVisual slug="all-categories" size="xs" className="shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{triggerLabel}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted size-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open && variant === 'popover' && (
        <AnchoredPopover anchorRef={triggerRef} panelRef={panelRef} className={panelClass}>
          {panelContent}
        </AnchoredPopover>
      )}
      {open && variant !== 'popover' && (
        <div className={cn(panelClass, 'mt-2')}>{panelContent}</div>
      )}
    </div>
  )
}
