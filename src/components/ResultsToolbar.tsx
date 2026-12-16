import { Link } from '@tanstack/react-router'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Grid3x3, List, RotateCcw, X } from 'lucide-react'
import type { ReactNode } from 'react'

import { SaveSearchButton } from '#/components/SaveSearchButton'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { hasActiveFilters, type SearchUrlState } from '#/lib/search-params'

export interface ToolbarChip {
  id: string
  label: string
  fallback?: boolean
  search: SearchUrlState
  icon: ReactNode
}

const SEGMENTED_CLASS =
  'border-line bg-surface m-0 inline-flex h-9 shrink-0 items-center rounded-xl border p-0.5'
const SEGMENTED_ITEM_CLASS =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold transition-colors'

function SortTabs({ locale, state }: { locale: Locale; state: SearchUrlState }) {
  const active = state.sort ?? 'newest'
  const options = [
    {
      value: 'newest',
      label: locale === 'mk' ? 'Најнови' : 'Newest',
      icon: ArrowDownWideNarrow,
    },
    {
      value: 'price_asc',
      label: locale === 'mk' ? 'Цена ↑' : 'Price ↑',
      icon: ArrowUpNarrowWide,
    },
  ] as const

  return (
    <fieldset className={SEGMENTED_CLASS}>
      <legend className="sr-only">{t(locale, 'search.sort')}</legend>
      {options.map((option) => {
        const isActive = active === option.value
        const Icon = option.icon
        return (
          <Link
            key={option.value}
            to="/$locale/search"
            params={{ locale }}
            search={{
              ...state,
              sort: option.value === 'newest' ? undefined : option.value,
              page: undefined,
            }}
            aria-current={isActive ? 'true' : undefined}
            className={cn(
              SEGMENTED_ITEM_CLASS,
              isActive ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
            )}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {option.label}
          </Link>
        )
      })}
    </fieldset>
  )
}

function ViewToggle({
  locale,
  view,
  onChange,
}: {
  locale: Locale
  view: 'rows' | 'grid'
  onChange: (view: 'rows' | 'grid') => void
}) {
  const listLabel = locale === 'mk' ? 'Прикажи како листа' : 'Show as list'
  const gridLabel = locale === 'mk' ? 'Прикажи како мрежа' : 'Show as grid'
  return (
    <fieldset className={SEGMENTED_CLASS}>
      <legend className="sr-only">{locale === 'mk' ? 'Начин на приказ' : 'View mode'}</legend>
      <button
        type="button"
        aria-label={listLabel}
        aria-pressed={view === 'rows'}
        onClick={() => onChange('rows')}
        className={cn(
          SEGMENTED_ITEM_CLASS,
          view === 'rows' ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
        )}
      >
        <List aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">{locale === 'mk' ? 'Листа' : 'List'}</span>
      </button>
      <button
        type="button"
        aria-label={gridLabel}
        aria-pressed={view === 'grid'}
        onClick={() => onChange('grid')}
        className={cn(
          SEGMENTED_ITEM_CLASS,
          view === 'grid' ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
        )}
      >
        <Grid3x3 aria-hidden="true" className="size-3.5" />
        <span className="hidden sm:inline">{locale === 'mk' ? 'Мрежа' : 'Grid'}</span>
      </button>
    </fieldset>
  )
}

interface ResultsToolbarProps {
  locale: Locale
  state: SearchUrlState
  view: 'rows' | 'grid'
  onChangeView: (view: 'rows' | 'grid') => void
  total: number
  page: number
  totalPages: number
  chips: ToolbarChip[]
  clearAllSearch: SearchUrlState
  savedSearchLabel: string
  /** Optional extra page action rendered alongside sort/view/save (e.g. assistant link). */
  extraActions?: ReactNode
}

/** Single results toolbar: count, sort/view/save controls and removable active chips. */
export function ResultsToolbar({
  locale,
  state,
  view,
  onChangeView,
  total,
  page,
  totalPages,
  chips,
  clearAllSearch,
  savedSearchLabel,
  extraActions,
}: ResultsToolbarProps) {
  return (
    <div className="mb-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <p className="text-muted text-[12.5px] font-semibold tabular-nums">
          {formatNumber(total, locale)}{' '}
          {total === 1 ? t(locale, 'search.result') : t(locale, 'search.results')}
          {page > 1 && (
            <span className="text-muted/80">
              {' '}
              · {t(locale, 'search.page')} {page} {t(locale, 'search.of')} {totalPages}
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <SortTabs locale={locale} state={state} />
          <ViewToggle locale={locale} view={view} onChange={onChangeView} />
          {extraActions}
          {hasActiveFilters(state) && canonicalSavedSearchQuery(state).length > 0 && (
            <SaveSearchButton locale={locale} search={state} label={savedSearchLabel} />
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="border-line/80 bg-surface/70 flex flex-wrap items-center gap-1.5 rounded-xl border px-2.5 py-2">
          {chips.map((chip) => (
            <Link
              key={chip.id}
              to="/$locale/search"
              params={{ locale }}
              search={chip.search}
              title={chip.label}
              aria-label={`${locale === 'mk' ? 'Отстрани' : 'Remove'} ${chip.label}`}
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border pr-2 pl-2.5 text-[12px] font-semibold transition-colors"
            >
              <span aria-hidden="true" className="text-ink/65 inline-flex shrink-0 items-center">
                {chip.icon}
              </span>
              <span
                lang={chip.fallback && locale === 'en' ? 'mk' : undefined}
                className="max-w-[16rem] min-w-0 truncate"
              >
                {chip.label}
              </span>
              <X aria-hidden="true" className="text-muted size-3.5 shrink-0" />
            </Link>
          ))}
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={clearAllSearch}
            className="text-muted hover:text-ink ml-0.5 inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-[12px] font-bold underline-offset-2 transition-colors hover:underline"
          >
            <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
            {t(locale, 'search.clearFilters')}
          </Link>
        </div>
      )}
    </div>
  )
}
