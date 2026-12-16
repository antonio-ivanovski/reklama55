import { Outlet, createFileRoute, notFound, useRouterState } from '@tanstack/react-router'
import { Suspense, lazy, useSyncExternalStore } from 'react'

import { SiteFooter } from '#/components/SiteFooter'
import { SiteHeader } from '#/components/SiteHeader'
import { AccountSavedSync } from '#/features/account/AccountSavedSync'
import { AgentHost } from '#/features/agent/AgentHost'
import { isFullAgentChatPath } from '#/lib/agent/route-context'
import { isWebMcpSupported } from '#/lib/agent/webmcp-env'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'

export const Route = createFileRoute('/$locale')({
  beforeLoad: ({ params }) => {
    if (!isLocale(params.locale)) throw notFound()
  },
  component: LocaleLayout,
})

// Keep the global WebMCP tool code out of the route bundle until a browser
// feature-detects `document.modelContext` after mount.
const GlobalAgentTools = lazy(() =>
  import('#/features/agent/GlobalAgentTools').then((module) => ({
    default: module.GlobalAgentTools,
  })),
)

function subscribeWebMcpSupport(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener('focus', onChange)
  document.addEventListener('visibilitychange', onChange)
  return () => {
    window.removeEventListener('focus', onChange)
    document.removeEventListener('visibilitychange', onChange)
  }
}

function getWebMcpSupportSnapshot(): boolean {
  return isWebMcpSupported()
}

function getServerWebMcpSupportSnapshot(): boolean {
  return false
}

function LazyGlobalAgentTools({ locale }: { locale: Locale }) {
  // SSR renders nothing; after hydration React checks the client snapshot and
  // only then starts the dynamic import of the WebMCP tool bundle.
  const supported = useSyncExternalStore(
    subscribeWebMcpSupport,
    getWebMcpSupportSnapshot,
    getServerWebMcpSupportSnapshot,
  )

  if (!supported) return null
  return (
    <Suspense fallback={null}>
      <GlobalAgentTools locale={locale} />
    </Suspense>
  )
}

function LocaleLayout() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const fullChat = isFullAgentChatPath(locale, pathname)

  return (
    <>
      <a
        href="#main"
        className="focus:border-ink focus:bg-butter focus:text-ink focus:shadow-tag sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:inline-flex focus:h-11 focus:items-center focus:rounded-full focus:border-2 focus:px-4 focus:text-sm focus:font-extrabold"
      >
        {locale === 'mk' ? 'Прескокни до содржината' : 'Skip to content'}
      </a>
      <SiteHeader locale={locale} />
      <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">
        <AccountSavedSync locale={locale} pathname={pathname} />
        <Outlet />
        <AgentHost locale={locale} />
      </main>
      {!fullChat && <SiteFooter locale={locale} />}
      <LazyGlobalAgentTools locale={locale} />
    </>
  )
}
