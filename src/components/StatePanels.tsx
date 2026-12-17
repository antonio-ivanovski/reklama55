import { Link, useRouter } from '@tanstack/react-router'
import {
  AlertTriangle,
  Banknote,
  House,
  Inbox,
  LayoutGrid,
  MapPin,
  RotateCcw,
  Search,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'

import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { withoutPropertyFilters, type SearchUrlState } from '#/lib/search-params'

interface RecoveryChip {
  id: string
  label: string
  icon: LucideIcon
  search: SearchUrlState
}

function recoveryChips(locale: Locale, state: SearchUrlState): RecoveryChip[] {
  const chips: RecoveryChip[] = []
  const base = { ...state }

  if (state.priceFrom || state.priceTo) {
    chips.push({
      id: 'price',
      label: locale === 'mk' ? 'Отстрани цена' : 'Clear price',
      icon: Banknote,
      search: { ...base, priceFrom: undefined, priceTo: undefined },
    })
  }
  if (state.city) {
    chips.push({
      id: 'city',
      label: locale === 'mk' ? 'Отстрани локација' : 'Clear location',
      icon: MapPin,
      search: { ...base, city: undefined },
    })
  }
  if (state.cat) {
    const next = withoutPropertyFilters(base)
    delete next.cat
    chips.push({
      id: 'cat',
      label: locale === 'mk' ? 'Отстрани категорија и филтри' : 'Clear category & filters',
      icon: LayoutGrid,
      search: next,
    })
  }
  if (state.q) {
    chips.push({
      id: 'q',
      label: locale === 'mk' ? 'Отстрани пребарување' : 'Clear search',
      icon: Search,
      search: { ...base, q: undefined },
    })
  }
  return chips
}

export function SearchEmpty({
  locale,
  state,
  assistantAction,
}: {
  locale: Locale
  state?: SearchUrlState
  /** Optional in-place assistant entry rendered next to the reset action. */
  assistantAction?: ReactNode
}) {
  const recovery = state ? recoveryChips(locale, state) : []
  return (
    <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
      <span className="border-ink bg-butter shadow-tag grid size-14 place-items-center rounded-2xl border-2">
        <Inbox aria-hidden="true" className="size-6" />
      </span>
      <div className="max-w-md">
        <h2 className="text-xl font-extrabold tracking-[-0.02em]">
          {t(locale, 'search.empty.title')}
        </h2>
        <p className="text-muted mt-2 text-sm leading-relaxed">{t(locale, 'search.empty.body')}</p>
      </div>
      {recovery.length > 0 && (
        <div className="flex max-w-xl flex-col items-center gap-2">
          <p className="text-muted text-xs font-bold tracking-[0.12em] uppercase">
            {locale === 'mk' ? 'Пробај пошироко' : 'Try broader'}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {recovery.map((chip) => {
              const Icon = chip.icon
              return (
                <Link
                  key={chip.id}
                  to="/$locale/search"
                  params={{ locale }}
                  search={chip.search}
                  className="border-line bg-canvas text-ink hover:border-ink hover:bg-surface inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition-colors"
                >
                  <Icon aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                  {chip.label}
                </Link>
              )
            })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {assistantAction}
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t(locale, 'search.empty.action')}
        </Link>
      </div>
    </div>
  )
}

export function RouteErrorPanel({
  locale,
  title,
  body,
}: {
  locale: Locale
  title: string
  body: string
}) {
  const router = useRouter()
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-4 py-20 text-center sm:px-6">
      <span className="border-ink bg-peachblock shadow-tag grid size-14 place-items-center rounded-2xl border-2">
        <AlertTriangle aria-hidden="true" className="size-6" />
      </span>
      <div>
        <h1 className="text-2xl font-extrabold tracking-[-0.02em]">{title}</h1>
        <p className="text-muted mt-2 text-sm leading-relaxed">{body}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            void router.invalidate()
          }}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t(locale, 'common.retry')}
        </button>
        <Link
          to="/$locale"
          params={{ locale }}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <House aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'nav.home')}
        </Link>
      </div>
    </div>
  )
}
