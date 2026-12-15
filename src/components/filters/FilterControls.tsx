/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- custom searchable combobox listbox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'

import { FilterIconTile, type FilterIconSubject } from '#/components/FilterIcon'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import {
  filterControlLabel,
  filterOptionLabel,
  parseFilterNumber,
  quickRangePresets,
  type FilterControl,
  type FilterOption,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

function FieldLabel({
  label,
  locale,
  className,
}: {
  label: { text: string; fallback: boolean }
  locale: Locale
  className?: string
}) {
  return (
    <span lang={label.fallback && locale === 'en' ? 'mk' : undefined} className={className}>
      {label.text}
    </span>
  )
}

function LabelWithIcon({
  control,
  label,
  locale,
}: {
  control: FilterIconSubject
  label: { text: string; fallback: boolean }
  locale: Locale
}) {
  return (
    <>
      <FilterIconTile control={control} size="sm" />
      <FieldLabel label={label} locale={locale} />
    </>
  )
}

interface ComboboxProps {
  id: string
  locale: Locale
  options: FilterOption[]
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled?: boolean
  disabledHint?: string
  maxVisible?: number
}

function SearchableCombobox({
  id,
  locale,
  options,
  value,
  onChange,
  placeholder,
  disabled = false,
  disabledHint,
  maxVisible = 80,
}: ComboboxProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listId = `${id}-listbox`

  const selected = options.find((option) => option.value === value) ?? null
  const selectedLabel = selected ? filterOptionLabel(selected, locale) : null

  const renderedOptions = useMemo(() => {
    const filtered = query.trim()
      ? options.filter((option) => {
          const haystack = foldText(`${option.label} ${option.labelEn ?? ''}`)
          return matchesFoldedQuery(haystack, query)
        })
      : options
    return filtered.slice(0, maxVisible)
  }, [options, query, maxVisible])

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

  if (disabled) {
    return (
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          disabled
          className="border-line bg-canvas text-muted/70 flex h-11 w-full cursor-not-allowed items-center justify-between gap-2 rounded-xl border px-3.5 text-sm font-semibold"
        >
          <span className="truncate">{placeholder}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
        </button>
        {disabledHint && <p className="text-muted text-xs font-medium">{disabledHint}</p>}
      </div>
    )
  }

  function choose(nextValue: string) {
    onChange(nextValue)
    setOpen(false)
    triggerRef.current?.focus()
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(Math.max(0, renderedOptions.length - 1), index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const option = renderedOptions[activeIndex]
      if (option) choose(option.value)
    }
  }

  const anyLabel = locale === 'mk' ? 'Сите' : 'Any'
  const clearLabel = locale === 'mk' ? 'Исчисти избор' : 'Clear selection'

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        id={id}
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
          'border-line bg-surface text-ink hover:border-ink flex h-11 w-full items-center justify-between gap-2 rounded-xl border px-3.5 text-left text-sm font-semibold transition-colors',
          open && 'border-cobalt',
          value && 'pr-14',
        )}
      >
        <span
          lang={selectedLabel?.fallback && locale === 'en' ? 'mk' : undefined}
          className={cn('truncate', !selectedLabel && 'text-muted/80 font-medium')}
        >
          {selectedLabel ? selectedLabel.text : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted size-4 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {value && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => onChange('')}
          className="text-muted hover:text-ink absolute top-1/2 right-8 grid size-6 -translate-y-1/2 place-items-center"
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
              aria-label={locale === 'mk' ? 'Пребарај опции' : 'Search options'}
              aria-activedescendant={
                renderedOptions[activeIndex] ? `${id}-opt-${activeIndex}` : undefined
              }
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={locale === 'mk' ? 'Пиши за пребарување…' : 'Type to search…'}
              autoComplete="off"
              className="text-ink placeholder:text-muted/70 h-11 w-full min-w-0 bg-transparent text-sm font-medium outline-none"
            />
          </div>
          <ul
            id={listId}
            role="listbox"
            aria-label={locale === 'mk' ? 'Опции' : 'Options'}
            className="mt-1.5 max-h-64 overflow-y-auto"
          >
            {query.trim() === '' && value === '' && (
              <li className="text-muted px-3 py-2 text-xs font-medium">{anyLabel}</li>
            )}
            {value !== '' && (
              <li
                role="option"
                aria-selected={false}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose('')}
                className="text-muted hover:bg-canvas hover:text-ink flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold"
              >
                <X aria-hidden="true" className="size-3.5" />
                {clearLabel}
              </li>
            )}
            {renderedOptions.map((option, optionIndex) => {
              const label = filterOptionLabel(option, locale)
              const isSelected = option.value === value
              const isActive = optionIndex === activeIndex
              return (
                <li
                  key={option.value}
                  id={`${id}-opt-${optionIndex}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(optionIndex)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.value)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors',
                    isActive && 'bg-canvas',
                    isSelected && 'font-extrabold',
                  )}
                >
                  <span
                    lang={label.fallback && locale === 'en' ? 'mk' : undefined}
                    className="truncate"
                  >
                    {label.text}
                  </span>
                  {isSelected && (
                    <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                  )}
                </li>
              )
            })}
            {renderedOptions.length === 0 && (
              <li className="text-muted px-3 py-6 text-center text-sm">
                {locale === 'mk' ? 'Нема резултати за тој поим.' : 'No matches for that search.'}
              </li>
            )}
          </ul>
          {options.length > maxVisible && (
            <p className="text-muted border-line/70 border-t px-3 pt-2 text-[11px] font-medium">
              {locale === 'mk'
                ? `Прикажани првите ${maxVisible} од ${options.length}. Напиши за да прецизираш.`
                : `Showing the first ${maxVisible} of ${options.length}. Type to narrow down.`}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function ChipsSelect({
  control,
  value,
  locale,
  idPrefix,
  onChange,
}: {
  control: SelectFilterControl
  value: string
  locale: Locale
  idPrefix: string
  onChange: (value: string) => void
}) {
  const anyLabel = locale === 'mk' ? 'Сите' : 'Any'
  const groupName = `${idPrefix}-${control.key}`
  const chipClass = (selected: boolean) =>
    cn(
      'focus-within:ring-cobalt/40 inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors focus-within:ring-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt',
      selected
        ? 'border-ink bg-ink text-surface shadow-tag'
        : 'border-line bg-surface text-ink hover:border-ink',
    )

  return (
    <div className="flex flex-wrap gap-1.5">
      <label className={chipClass(value === '')}>
        <input
          type="radio"
          name={groupName}
          value=""
          checked={value === ''}
          onChange={() => onChange('')}
          className="sr-only"
        />
        {anyLabel}
      </label>
      {control.options.map((option) => {
        const selected = value === option.value
        const label = filterOptionLabel(option, locale)
        return (
          <label key={option.value} className={chipClass(selected)}>
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={selected}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {selected && <Check aria-hidden="true" className="size-3.5" />}
            <span lang={label.fallback && locale === 'en' ? 'mk' : undefined}>{label.text}</span>
          </label>
        )
      })}
    </div>
  )
}

function RangeControlField({
  control,
  values,
  locale,
  idPrefix,
  onChange,
}: {
  control: RangeFilterControl
  values: Record<string, string>
  locale: Locale
  idPrefix: string
  onChange: (key: string, value: string) => void
}) {
  const label = filterControlLabel(control, locale)
  const presets = quickRangePresets(control, locale)
  const fromValue = values[control.fromKey] ?? ''
  const toValue = values[control.toKey] ?? ''
  const showUnit = Boolean(control.unit && control.unit.toLowerCase() !== label.text.toLowerCase())
  const unitSuffix = showUnit && control.unit ? control.unit : ''
  const fromLabel = locale === 'mk' ? 'Од' : 'From'
  const toLabel = locale === 'mk' ? 'До' : 'To'

  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="text-ink mb-2 text-sm font-bold">
        <span className="inline-flex items-center gap-2">
          <LabelWithIcon control={control} label={label} locale={locale} />
          {unitSuffix && <span className="text-muted text-xs font-semibold">({unitSuffix})</span>}
        </span>
      </legend>
      <div className="grid grid-cols-2 gap-2">
        <label className="relative">
          <span className="sr-only">
            {label.text} — {fromLabel}
          </span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[11px] font-bold tracking-wide uppercase"
          >
            {fromLabel}
          </span>
          <input
            id={`${idPrefix}-${control.fromKey}`}
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            value={fromValue}
            onChange={(event) => onChange(control.fromKey, event.target.value)}
            placeholder="—"
            className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-11 w-full rounded-xl border pr-2.5 pl-11 text-sm font-semibold tabular-nums transition-colors outline-none"
          />
        </label>
        <label className="relative">
          <span className="sr-only">
            {label.text} — {toLabel}
          </span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[11px] font-bold tracking-wide uppercase"
          >
            {toLabel}
          </span>
          <input
            id={`${idPrefix}-${control.toKey}`}
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            value={toValue}
            onChange={(event) => onChange(control.toKey, event.target.value)}
            placeholder="—"
            className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-11 w-full rounded-xl border pr-2.5 pl-11 text-sm font-semibold tabular-nums transition-colors outline-none"
          />
        </label>
      </div>
      {presets.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {presets.map((preset) => {
            const key = preset.bound === 'from' ? control.fromKey : control.toKey
            const current = values[key] ?? ''
            const isActive = parseFilterNumber(current) === preset.value
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onChange(key, isActive ? '' : String(preset.value))}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors',
                  isActive
                    ? 'border-ink bg-ink text-surface'
                    : 'border-line bg-surface text-ink/80 hover:border-ink hover:text-ink',
                )}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}

export function FilterControlField({
  control,
  controls,
  values,
  locale,
  idPrefix,
  onChange,
}: {
  control: FilterControl
  controls: FilterControl[]
  values: Record<string, string>
  locale: Locale
  idPrefix: string
  onChange: (key: string, value: string) => void
}) {
  const label = filterControlLabel(control, locale)

  if (control.kind === 'range') {
    return (
      <RangeControlField
        control={control}
        values={values}
        locale={locale}
        idPrefix={idPrefix}
        onChange={onChange}
      />
    )
  }

  if (control.kind === 'select' && control.display === 'chips') {
    return (
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="text-ink mb-2 text-sm font-bold">
          <span className="inline-flex items-center gap-2">
            <LabelWithIcon control={control} label={label} locale={locale} />
          </span>
        </legend>
        <ChipsSelect
          control={control}
          value={values[control.key] ?? ''}
          locale={locale}
          idPrefix={idPrefix}
          onChange={(value) => onChange(control.key, value)}
        />
      </fieldset>
    )
  }

  if (control.kind === 'select') {
    const parentValue = control.dependsOn ? (values[control.dependsOn] ?? '') : ''
    const parentControl = control.dependsOn
      ? controls.find((item) => item.kind !== 'range' && item.key === control.dependsOn)
      : null
    const parentLabel = parentControl
      ? filterControlLabel(parentControl, locale).text
      : locale === 'mk'
        ? 'претходниот филтер'
        : 'the previous filter'
    const disabled = Boolean(control.dependsOn && !parentValue)
    const options = disabled
      ? control.options
      : control.dependsOn
        ? control.options.filter(
            (option) => !option.parentValue || option.parentValue === parentValue,
          )
        : control.options
    return (
      <div className="flex flex-col gap-2">
        <label
          htmlFor={`${idPrefix}-${control.key}`}
          className="text-ink inline-flex items-center gap-2 text-sm font-bold"
        >
          <LabelWithIcon control={control} label={label} locale={locale} />
        </label>
        <SearchableCombobox
          id={`${idPrefix}-${control.key}`}
          locale={locale}
          options={options}
          value={values[control.key] ?? ''}
          onChange={(value) => onChange(control.key, value)}
          placeholder={locale === 'mk' ? 'Избери…' : 'Choose…'}
          disabled={disabled}
          disabledHint={
            disabled
              ? locale === 'mk'
                ? `Прво избери ${parentLabel}`
                : `Choose ${parentLabel} first`
              : undefined
          }
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={`${idPrefix}-${control.key}`}
        className="text-ink inline-flex items-center gap-2 text-sm font-bold"
      >
        <LabelWithIcon control={control} label={label} locale={locale} />
      </label>
      <input
        id={`${idPrefix}-${control.key}`}
        type="text"
        inputMode="numeric"
        value={values[control.key] ?? ''}
        onChange={(event) => onChange(control.key, event.target.value)}
        placeholder={locale === 'mk' ? 'Внеси вредност…' : 'Enter a value…'}
        className="border-line bg-surface text-ink focus:border-cobalt h-11 w-full rounded-xl border px-3.5 text-sm font-semibold tabular-nums transition-colors outline-none"
      />
    </div>
  )
}
