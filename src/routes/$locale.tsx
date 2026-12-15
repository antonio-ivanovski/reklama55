import { Outlet, createFileRoute, notFound } from '@tanstack/react-router'

import { SiteFooter } from '#/components/SiteFooter'
import { SiteHeader } from '#/components/SiteHeader'
import { GlobalAgentTools } from '#/features/agent/GlobalAgentTools'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'

export const Route = createFileRoute('/$locale')({
  beforeLoad: ({ params }) => {
    if (!isLocale(params.locale)) throw notFound()
  },
  component: LocaleLayout,
})

function LocaleLayout() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'

  return (
    <>
      <SiteHeader locale={locale} />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <SiteFooter locale={locale} />
      <GlobalAgentTools locale={locale} />
    </>
  )
}
