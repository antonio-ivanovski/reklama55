/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- custom searchable combobox listbox uses li options with keyboard handling on the combobox input */
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { bodyTypeIllustrationUrl } from '#/components/CategoryVisual'
import { FilterIcon, type FilterIconSubject } from '#/components/FilterIcon'
import { SubjectVisual } from '#/components/SubjectVisual'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { carBodyVariant, fuelSubjectIcon } from '#/lib/filter-heroes'
import {
  filterControlLabel,
  filterOptionLabel,
  isBrandFilter,
  parseFilterNumber,
  quickRangePresets,
  type FilterControl,
  type FilterOption,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

import { AnchoredPopover } from './AnchoredPopover'

/** Small value-aware glyph for chip options (fuel glyphs, body silhouettes). */
function chipOptionVisual(control: SelectFilterControl, option: FilterOption): ReactNode {
  const hint = `${control.label} ${control.labelEn ?? ''}`
  if (/гориво|fuel/i.test(hint)) {
    return (
      <SubjectVisual
        slug={fuelSubjectIcon(option.labelEn ?? option.label)}
        size="2xs"
        className="shrink-0"
      />
    )
  }
  if (/каросерија|body/i.test(hint)) {
    return (
      <img
        src={bodyTypeIllustrationUrl(carBodyVariant(option.labelEn ?? option.label))}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        draggable={false}
        className="h-4 w-6 shrink-0 object-contain select-none"
      />
    )
  }
  return null
}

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
      <FilterIcon control={control} className="text-muted" />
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
  optionVisual?: (option: FilterOption) => ReactNode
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
  optionVisual,
}: ComboboxProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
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

  if (disabled) {
    return (
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          disabled
          className="border-line bg-canvas text-muted/70 flex h-10 w-full cursor-not-allowed items-center justify-between gap-2 rounded-xl border px-3 text-sm font-semibold"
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
    setQuery('')
    triggerRef.current?.focus()
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((index) => Math.min(renderedOptions.length, index + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((index) => Math.max(0, index - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (activeIndex === 0) {
        choose('')
        return
      }
      const option = renderedOptions[activeIndex - 1]
      if (option) choose(option.value)
    }
  }

  const anyLabel = locale === 'mk' ? 'Сите' : 'All'
  const activeOptionId =
    activeIndex === 0
      ? `${id}-opt-all`
      : renderedOptions[activeIndex - 1]
        ? `${id}-opt-${activeIndex - 1}`
        : undefined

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
            const selectedIndex = options.findIndex((option) => option.value === value)
            setActiveIndex(selectedIndex >= 0 ? selectedIndex + 1 : 0)
          }
          setOpen(!open)
        }}
        className={cn(
          'border-line bg-surface text-ink hover:border-cobalt flex h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-[13px] font-semibold transition-colors',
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
          aria-label={locale === 'mk' ? 'Исчисти избор' : 'Clear selection'}
          onClick={() => onChange('')}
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
              aria-label={locale === 'mk' ? 'Пребарај опции' : 'Search options'}
              aria-activedescendant={activeOptionId}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={locale === 'mk' ? 'Пребарај…' : 'Search…'}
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
            aria-label={locale === 'mk' ? 'Опции' : 'Options'}
            className="mt-1.5 max-h-64 overflow-y-auto"
          >
            <li
              id={`${id}-opt-all`}
              role="option"
              aria-selected={value === ''}
              onMouseEnter={() => setActiveIndex(0)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose('')}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors',
                activeIndex === 0 && 'bg-canvas',
                value === '' && 'font-extrabold',
              )}
            >
              <span className="truncate">{anyLabel}</span>
              {value === '' && <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />}
            </li>
            {renderedOptions.map((option, optionIndex) => {
              const label = filterOptionLabel(option, locale)
              const isSelected = option.value === value
              const isActive = optionIndex + 1 === activeIndex
              return (
                <li
                  key={option.value}
                  id={`${id}-opt-${optionIndex}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(optionIndex + 1)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.value)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors',
                    isActive && 'bg-canvas',
                    isSelected && 'font-extrabold',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {optionVisual?.(option)}
                    <span
                      lang={label.fallback && locale === 'en' ? 'mk' : undefined}
                      className="truncate"
                    >
                      {label.text}
                    </span>
                  </span>
                  {isSelected && (
                    <Check aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                  )}
                </li>
              )
            })}
            {renderedOptions.length === 0 && (
              <li className="text-muted px-2.5 py-5 text-center text-[13px]">
                {locale === 'mk' ? 'Нема резултати за тој поим.' : 'No matches for that search.'}
              </li>
            )}
          </ul>
          {options.length > maxVisible && (
            <p className="text-muted border-line border-t px-2.5 pt-2 text-[11px] font-medium">
              {locale === 'mk'
                ? `Прикажани првите ${maxVisible} од ${options.length}. Напиши за да прецизираш.`
                : `Showing the first ${maxVisible} of ${options.length}. Type to narrow down.`}
            </p>
          )}
        </AnchoredPopover>
      )}
    </div>
  )
}

function ChipsSelect({
  control,
  options,
  value,
  locale,
  idPrefix,
  disabled = false,
  onChange,
}: {
  control: SelectFilterControl
  options: FilterOption[]
  value: string
  locale: Locale
  idPrefix: string
  disabled?: boolean
  onChange: (value: string) => void
}) {
  const anyLabel = locale === 'mk' ? 'Сите' : 'All'
  const groupName = `${idPrefix}-${control.key}`
  const chipClass = (selected: boolean) =>
    cn(
      'focus-within:ring-cobalt/40 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-semibold transition-colors focus-within:ring-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt',
      disabled && 'cursor-not-allowed opacity-60',
      selected
        ? 'border-cobalt bg-cobalt text-surface'
        : disabled
          ? 'border-line bg-surface text-ink'
          : 'border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt',
    )

  return (
    <div className="flex flex-wrap gap-1.5">
      <label className={chipClass(value === '')}>
        <input
          type="radio"
          name={groupName}
          value=""
          checked={value === ''}
          disabled={disabled}
          onChange={() => onChange('')}
          className="sr-only"
        />
        {anyLabel}
      </label>
      {options.map((option) => {
        const selected = value === option.value
        const label = filterOptionLabel(option, locale)
        const visual = chipOptionVisual(control, option)
        return (
          <label key={option.value} className={chipClass(selected)}>
            <input
              type="radio"
              name={groupName}
              value={option.value}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            {visual}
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
      <legend className="text-ink mb-1.5 inline-flex items-center gap-2 text-[13px] font-bold">
        <LabelWithIcon control={control} label={label} locale={locale} />
        {unitSuffix && <span className="text-muted text-[11px] font-semibold">({unitSuffix})</span>}
      </legend>
      <div className="border-line bg-surface focus-within:border-cobalt grid grid-cols-[1fr_auto_1fr] items-center rounded-xl border transition-colors">
        <label className="relative block min-w-0">
          <span className="sr-only">
            {label.text} — {fromLabel}
          </span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[10px] font-bold tracking-wide uppercase"
          >
            {fromLabel}
          </span>
          <input
            id={`${idPrefix}-${control.fromKey}`}
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            value={fromValue.replace(',', '.')}
            onChange={(event) => onChange(control.fromKey, event.target.value)}
            placeholder="—"
            className="text-ink placeholder:text-muted/60 h-10 w-full rounded-l-xl bg-transparent pr-1.5 pl-9 text-[13px] font-semibold tabular-nums outline-none"
          />
        </label>
        <span aria-hidden="true" className="bg-line h-5 w-px" />
        <label className="relative block min-w-0">
          <span className="sr-only">
            {label.text} — {toLabel}
          </span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[10px] font-bold tracking-wide uppercase"
          >
            {toLabel}
          </span>
          <input
            id={`${idPrefix}-${control.toKey}`}
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            value={toValue.replace(',', '.')}
            onChange={(event) => onChange(control.toKey, event.target.value)}
            placeholder="—"
            className="text-ink placeholder:text-muted/60 h-10 w-full rounded-r-xl bg-transparent pr-2.5 pl-8 text-[13px] font-semibold tabular-nums outline-none"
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
                  'rounded-full border px-2 py-0.5 text-[11.5px] font-semibold transition-colors',
                  isActive
                    ? 'border-cobalt bg-cobalt text-surface'
                    : 'border-line bg-surface text-ink/80 hover:border-cobalt hover:text-cobalt',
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
    const parentValid =
      Boolean(parentValue) &&
      (parentControl?.kind !== 'select' ||
        parentControl.options.some((option) => option.value === parentValue))
    const disabled = Boolean(control.dependsOn && !parentValid)
    const options = disabled
      ? []
      : control.dependsOn
        ? control.options.filter(
            (option) => !option.parentValue || option.parentValue === parentValue,
          )
        : control.options
    const disabledHint = disabled
      ? locale === 'mk'
        ? `Прво избери ${parentLabel}`
        : `Choose ${parentLabel} first`
      : undefined

    if (control.display === 'chips') {
      return (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="text-ink mb-1.5 text-[13px] font-bold">
            <span className="inline-flex items-center gap-2">
              <LabelWithIcon control={control} label={label} locale={locale} />
            </span>
          </legend>
          <ChipsSelect
            control={control}
            options={options}
            value={values[control.key] ?? ''}
            locale={locale}
            idPrefix={idPrefix}
            disabled={disabled}
            onChange={(value) => onChange(control.key, value)}
          />
          {disabledHint && <p className="text-muted mt-1.5 text-xs font-medium">{disabledHint}</p>}
        </fieldset>
      )
    }

    return (
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`${idPrefix}-${control.key}`}
          className="text-ink inline-flex items-center gap-2 text-[13px] font-bold"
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
          optionVisual={
            isBrandFilter(control)
              ? (option) => <BrandLogo name={option.label} size="sm" className="text-ink" />
              : undefined
          }
          disabled={disabled}
          disabledHint={disabledHint}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={`${idPrefix}-${control.key}`}
        className="text-ink inline-flex items-center gap-2 text-[13px] font-bold"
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
        className="border-line bg-surface text-ink focus:border-cobalt h-10 w-full rounded-xl border px-3 text-[13px] font-semibold tabular-nums transition-colors"
      />
    </div>
  )
}
