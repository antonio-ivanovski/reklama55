import { QueryClientProvider } from '@tanstack/react-query'
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'

import type { RouterContext } from '../router'

import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'reklama55 — огласи низ Македонија' },
      {
        name: 'description',
        content:
          'Паметно пребарување на огласи низ Македонија: автомобили, недвижности, техника и сè помеѓу. Податоци од Reklama5, чисто и брзо.',
      },
      { name: 'theme-color', content: '#f2f4ef' },
      { property: 'og:site_name', content: 'reklama55' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
    ],
  }),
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
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  )
}

function RootNotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <p className="font-display text-cobalt text-6xl font-extrabold tracking-[-0.06em]">404</p>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        Страницата не постои · Page not found
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        Провери ја адресата или започни од почетна. / Check the address or start from home.
      </p>
      <Link
        to="/$locale"
        params={{ locale: 'mk' }}
        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center rounded-full px-5 text-sm font-extrabold transition-colors"
      >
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
        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center rounded-full px-5 text-sm font-extrabold transition-colors"
      >
        Почетна
      </a>
    </div>
  )
}
