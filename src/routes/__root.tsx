import onestCyrillicUrl from '@fontsource-variable/onest/files/onest-cyrillic-wght-normal.woff2?url'
import onestLatinUrl from '@fontsource-variable/onest/files/onest-latin-wght-normal.woff2?url'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from '@tanstack/react-router'
import { House } from 'lucide-react'
import type { ReactNode } from 'react'

import { LocalStoreNotice } from '#/components/LocalStoreNotice'
import { PwaControls } from '#/components/PwaControls'
import { UMAMI_SCRIPT_URL, UMAMI_WEBSITE_ID } from '#/lib/analytics'
import type { Locale } from '#/lib/domain'
import { buildFallbackPageHead } from '#/lib/page-head'

import type { RouterContext } from '../router'

import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<RouterContext>()({
  head: ({ matches }) => {
    const pathname = matches.at(-1)?.pathname ?? '/'
    const locale: Locale = /^\/en(\/|$)/.test(pathname) ? 'en' : 'mk'
    const fallback = buildFallbackPageHead({
      locale,
      ...(pathname.startsWith('/') ? { urlPath: pathname } : {}),
    })
    return {
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'theme-color', content: '#f5f6f8' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'reklama55' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        ...fallback.meta,
      ],
      links: [
        {
          rel: 'preload',
          href: onestCyrillicUrl,
          as: 'font',
          type: 'font/woff2',
          crossOrigin: 'anonymous',
        },
        {
          rel: 'preload',
          href: onestLatinUrl,
          as: 'font',
          type: 'font/woff2',
          crossOrigin: 'anonymous',
        },
        { rel: 'stylesheet', href: appCss },
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'icon', href: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png', sizes: '180x180' },
        ...fallback.links,
      ],
      scripts: import.meta.env.PROD
        ? [
            {
              src: UMAMI_SCRIPT_URL,
              defer: true,
              'data-website-id': UMAMI_WEBSITE_ID,
            },
          ]
        : [],
    }
  },
  shellComponent: RootDocument,
  component: RootApp,
  notFoundComponent: RootNotFound,
  errorComponent: RootError,
})

function RootDocument({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const lang = /^\/en(\/|$)/.test(pathname) ? 'en' : 'mk'

  return (
    <html lang={lang}>
      <head>
        <HeadContent />
      </head>
      <body>
        <div id="app" className="flex min-h-dvh flex-col">
          {children}
        </div>
        <Scripts />
      </body>
    </html>
  )
}

function RootApp() {
  const { queryClient } = Route.useRouteContext()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const locale: Locale = /^\/en(\/|$)/.test(pathname) ? 'en' : 'mk'

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <LocalStoreNotice locale={locale} />
      <PwaControls locale={locale} />
    </QueryClientProvider>
  )
}

function RootNotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <p className="font-poster text-cobalt text-6xl font-extrabold tracking-[-0.06em]">404</p>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        Страницата не постои · Page not found
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        Провери ја адресата или започни од почетна. / Check the address or start from home.
      </p>
      <Link
        to="/$locale"
        params={{ locale: 'mk' }}
        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
      >
        <House aria-hidden="true" className="size-4 shrink-0" />
        Почетна
      </Link>
    </div>
  )
}

function RootError() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <p className="font-display text-signal text-5xl font-extrabold tracking-[-0.06em]">!</p>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        Нешто тргна наопаку · Something went wrong
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        Пробај повторно или отвори ја почетната страница. / Try again or open the home page.
      </p>
      <a
        href="/mk"
        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
      >
        <House aria-hidden="true" className="size-4 shrink-0" />
        Почетна
      </a>
    </div>
  )
}
