import { Link, useRouter } from '@tanstack/react-router'
import { AlertTriangle, House, Inbox, RotateCcw } from 'lucide-react'

import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

export function SearchEmpty({ locale }: { locale: Locale }) {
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
