/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- custom searchable brand/model combobox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { FilterIcon } from '#/components/FilterIcon'
import { SubjectVisual } from '#/components/SubjectVisual'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { filterOptionLabel, type FilterOption, type SelectFilterControl } from '#/lib/filters'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

import { AnchoredPopover } from './AnchoredPopover'

interface BrandModelFieldProps {
  brand: SelectFilterControl
  model: SelectFilterControl
  values: Record<string, string>
  locale: Locale
  idPrefix: string
  onChange: (brandValue: string, modelValue: string) => void
}

interface BrandEntry {
  option: FilterOption
  label: string
  haystack: string
  modelCount: number
}

interface PairEntry {
  brand: FilterOption
  brandLabel: string
  model: FilterOption
  modelLabel: string
  haystack: string
}

type Suggestion =
  | { kind: 'all-brands'; key: string }
  | { kind: 'all-models'; key: string }
  | { kind: 'brand'; key: string; entry: BrandEntry }
  | { kind: 'pair'; key: string; entry: PairEntry }

const MAX_VISIBLE = 80

export function BrandModelField({
  brand,
  model,
  values,
  locale,
  idPrefix,
  onChange,
}: BrandModelFieldProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const triggerId = `${idPrefix}-trigger`
  const listId = `${idPrefix}-listbox`
  const brandValue = values[brand.key] ?? ''
  const modelValue = values[model.key] ?? ''

  const catalog = useMemo(() => {
    const brands: BrandEntry[] = brand.options.map((option) => ({
      option,
      label: filterOptionLabel(option, locale).text,
      haystack: foldText(`${option.label} ${option.labelEn ?? ''}`),
      modelCount: 0,
    }))
    const modelsByParent = new Map<string, FilterOption[]>()
    const sharedModels: FilterOption[] = []
    for (const option of model.options) {
      if (!option.parentValue) {
        sharedModels.push(option)
        continue
      }
      const list = modelsByParent.get(option.parentValue)
      if (list) list.push(option)
      else modelsByParent.set(option.parentValue, [option])
    }
    const brandsByValue = new Map<string, BrandEntry>()
    const pairsByBrand = new Map<string, PairEntry[]>()
    const allPairs: PairEntry[] = []
    for (const entry of brands) {
      brandsByValue.set(entry.option.value, entry)
      const parented = modelsByParent.get(entry.option.value) ?? []
      const entries: PairEntry[] = []
      for (const modelOption of [...parented, ...sharedModels]) {
        const pair: PairEntry = {
          brand: entry.option,
          brandLabel: entry.label,
          model: modelOption,
          modelLabel: filterOptionLabel(modelOption, locale).text,
          haystack: foldText(
            `${entry.option.label} ${entry.option.labelEn ?? ''} ${modelOption.label} ${modelOption.labelEn ?? ''}`,
          ),
        }
        entries.push(pair)
        allPairs.push(pair)
      }
      entry.modelCount = entries.length
      pairsByBrand.set(entry.option.value, entries)
    }
    return { brands, brandsByValue, pairsByBrand, allPairs }
  }, [brand.options, model.options, locale])

  const selectedBrand = brandValue ? (catalog.brandsByValue.get(brandValue) ?? null) : null
  const selectedBrandLabel = selectedBrand?.label ?? ''
  const selectedModel = modelValue
    ? (model.options.find((option) => option.value === modelValue) ?? null)
    : null
  const selectedModelLabel = selectedModel ? filterOptionLabel(selectedModel, locale).text : ''

  const { suggestions, totalSuggestions } = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) {
      if (selectedBrand) {
        const brandPairs = catalog.pairsByBrand.get(selectedBrand.option.value) ?? []
        const list: Suggestion[] = [
          { kind: 'all-brands', key: 'all-brands' },
          { kind: 'all-models', key: 'all-models' },
          ...brandPairs.map((entry) => ({
            kind: 'pair' as const,
            key: `pair-${entry.model.value}`,
            entry,
          })),
        ]
        return { suggestions: list, totalSuggestions: list.length }
      }
      const list: Suggestion[] = catalog.brands.map((entry) => ({
        kind: 'brand' as const,
        key: `brand-${entry.option.value}`,
        entry,
      }))
      return { suggestions: list, totalSuggestions: list.length }
    }
    const brandMatches = catalog.brands.filter((entry) =>
      matchesFoldedQuery(entry.haystack, trimmed),
    )
    const pairMatches = catalog.allPairs.filter((entry) =>
      matchesFoldedQuery(entry.haystack, trimmed),
    )
    const list: Suggestion[] = [
      ...brandMatches.map((entry) => ({
        kind: 'brand' as const,
        key: `brand-${entry.option.value}`,
        entry,
      })),
      ...pairMatches.map((entry) => ({
        kind: 'pair' as const,
        key: `pair-${entry.brand.value}-${entry.model.value}`,
        entry,
      })),
    ]
    return { suggestions: list, totalSuggestions: list.length }
  }, [catalog, query, selectedBrand])

  const visibleSuggestions = suggestions.slice(0, MAX_VISIBLE)
  const hiddenCount = totalSuggestions - visibleSuggestions.length
  const activeOptionIndex =
    visibleSuggestions.length === 0
      ? -1
      : Math.min(Math.max(activeIndex, 0), visibleSuggestions.length - 1)

  const fieldLabel = locale === 'mk' ? 'Марка и модел' : 'Brand and model'
  const triggerPlaceholder = locale === 'mk' ? 'Избери марка и модел' : 'Choose brand and model'
  const searchPlaceholder = locale === 'mk' ? 'Пр. Volkswagen Golf' : 'E.g. Volkswagen Golf'
  const allBrandsLabel = locale === 'mk' ? 'Сите марки' : 'All brands'
  const allModelsLabel = locale === 'mk' ? 'Сите модели' : 'All models'
  const emptyLabel = locale === 'mk' ? 'Нема резултати за тој поим.' : 'No matches for that search.'
  const triggerText = selectedBrand
    ? selectedModel
      ? `${selectedBrandLabel} ${selectedModelLabel}`
      : selectedBrandLabel
    : ''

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

  function closeAndFocusTrigger() {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
    triggerRef.current?.focus()
  }

  function chooseSuggestion(suggestion: Suggestion) {
    if (suggestion.kind === 'all-brands') {
      onChange('', '')
      setQuery('')
      setActiveIndex(0)
      inputRef.current?.focus()
      return
    }
    if (suggestion.kind === 'all-models') {
      if (selectedBrand) onChange(selectedBrand.option.value, '')
      closeAndFocusTrigger()
      return
    }
    if (suggestion.kind === 'brand') {
      onChange(suggestion.entry.option.value, '')
      setQuery('')
      setActiveIndex(0)
      inputRef.current?.focus()
      return
    }
    onChange(suggestion.entry.brand.value, suggestion.entry.model.value)
    closeAndFocusTrigger()
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(Math.max(visibleSuggestions.length - 1, 0), index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const suggestion = visibleSuggestions[activeOptionIndex]
      if (suggestion) chooseSuggestion(suggestion)
    }
  }

  const activeOptionId = activeOptionIndex >= 0 ? `${idPrefix}-opt-${activeOptionIndex}` : undefined
  const searching = query.trim().length > 0

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={triggerId}
        className="text-ink inline-flex items-center gap-2 text-[13px] font-bold"
      >
        <FilterIcon control={brand} className="text-muted" />
        <span>{fieldLabel}</span>
      </label>
      <div ref={rootRef} className="relative">
        <button
          ref={triggerRef}
          id={triggerId}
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
          className={cn(
            'border-line bg-surface text-ink hover:border-cobalt flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-[13px] font-semibold transition-colors',
            open && 'border-cobalt',
            (brandValue || modelValue) && 'pr-14',
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selectedBrand ? (
              <BrandLogo name={selectedBrand.option.label} size="sm" className="text-ink" />
            ) : (
              <SubjectVisual slug="brand" size="2xs" className="shrink-0" />
            )}
            <span className={cn('truncate', !selectedBrand && 'text-muted/80 font-medium')}>
              {triggerText || triggerPlaceholder}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn('text-muted size-4 shrink-0 transition-transform', open && 'rotate-180')}
          />
        </button>
        {(brandValue || modelValue) && (
          <button
            type="button"
            aria-label={locale === 'mk' ? 'Исчисти марка и модел' : 'Clear brand and model'}
            onClick={() => {
              onChange('', '')
              setQuery('')
              setActiveIndex(0)
            }}
            className="text-muted hover:text-cobalt absolute top-1/2 right-8 grid size-6 -translate-y-1/2 place-items-center"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        )}

        {open && (
          <AnchoredPopover
            anchorRef={triggerRef}
            panelRef={panelRef}
            className="border-line bg-surface shadow-lift rounded-card border p-2"
          >
            <div className="border-line focus-within:border-cobalt flex items-center gap-2 rounded-xl border px-2.5">
              <Search aria-hidden="true" className="text-muted size-3.5 shrink-0" />
              <input
                ref={inputRef}
                type="search"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-label={locale === 'mk' ? 'Пребарај марка или модел' : 'Search brand or model'}
                aria-activedescendant={activeOptionId}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActiveIndex(0)
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={searchPlaceholder}
                autoComplete="off"
                className="text-ink placeholder:text-muted/70 h-9 w-full min-w-0 appearance-none bg-transparent text-[13px] font-medium outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  aria-label={locale === 'mk' ? 'Исчисти пребарување' : 'Clear search'}
                  onClick={() => {
                    setQuery('')
                    setActiveIndex(0)
                    inputRef.current?.focus()
                  }}
                  className="text-muted hover:text-cobalt shrink-0"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              )}
            </div>
            <ul
              id={listId}
              role="listbox"
              aria-label={locale === 'mk' ? 'Марки и модели' : 'Brands and models'}
              className="mt-1.5 max-h-72 overflow-y-auto"
            >
              {visibleSuggestions.map((suggestion, index) => {
                const isActive = index === activeOptionIndex
                let visual = null
                let label = ''
                let selected = false
                let drill = false
                if (suggestion.kind === 'all-brands') {
                  visual = <ChevronLeft aria-hidden="true" className="text-muted size-4 shrink-0" />
                  label = allBrandsLabel
                } else if (suggestion.kind === 'all-models') {
                  visual = selectedBrand ? (
                    <BrandLogo name={selectedBrand.option.label} size="sm" className="text-ink" />
                  ) : null
                  label = allModelsLabel
                  selected = Boolean(selectedBrand) && !modelValue
                } else if (suggestion.kind === 'brand') {
                  visual = (
                    <BrandLogo
                      name={suggestion.entry.option.label}
                      size="sm"
                      className="text-ink"
                    />
                  )
                  label = suggestion.entry.label
                  selected = selectedBrand?.option.value === suggestion.entry.option.value
                  drill = suggestion.entry.modelCount > 0
                } else {
                  visual = (
                    <BrandLogo name={suggestion.entry.brand.label} size="sm" className="text-ink" />
                  )
                  label = searching
                    ? `${suggestion.entry.brandLabel} ${suggestion.entry.modelLabel}`
                    : suggestion.entry.modelLabel
                  selected =
                    selectedBrand?.option.value === suggestion.entry.brand.value &&
                    modelValue === suggestion.entry.model.value
                }
                return (
                  <li
                    key={suggestion.key}
                    id={`${idPrefix}-opt-${index}`}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseSuggestion(suggestion)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors',
                      isActive && 'bg-canvas',
                      selected && 'font-extrabold',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {visual}
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {selected && (
                        <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                      )}
                      {drill && (
                        <ChevronRight aria-hidden="true" className="text-muted size-4 shrink-0" />
                      )}
                    </span>
                  </li>
                )
              })}
              {visibleSuggestions.length === 0 && (
                <li className="text-muted px-2.5 py-5 text-center text-[13px]">{emptyLabel}</li>
              )}
            </ul>
            {hiddenCount > 0 && (
              <p className="text-muted border-line border-t px-2.5 pt-2 text-[11px] font-medium">
                {locale === 'mk'
                  ? `Прикажани првите ${visibleSuggestions.length} од ${totalSuggestions}. Напиши за да прецизираш.`
                  : `Showing the first ${visibleSuggestions.length} of ${totalSuggestions}. Type to narrow down.`}
              </p>
            )}
          </AnchoredPopover>
        )}
      </div>
    </div>
  )
}
