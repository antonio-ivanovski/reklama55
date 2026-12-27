import { beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { SiteFooter } from '#/components/SiteFooter'
import { SiteHeader } from '#/components/SiteHeader'
import type { Locale } from '#/lib/domain'

function buildShellRouter(initialEntry: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: function LocaleLayout() {
      const raw = localeRoute.useParams().locale
      const locale: Locale = raw === 'en' ? 'en' : 'mk'
      return (
        <div>
          <SiteHeader locale={locale} />
          <Outlet />
          <SiteFooter locale={locale} />
        </div>
      )
    },
  })
  const page = (path: string, label: string) =>
    createRoute({
      getParentRoute: () => localeRoute,
      path,
      component: () => <p>{label}</p>,
    })

  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([
        page('/', 'home'),
        page('/search', 'search'),
        page('/browse', 'browse'),
        page('/browse/$slug', 'browse-landing'),
        page('/c/$slug', 'category-hub'),
        page('/prices', 'prices'),
        page('/saved', 'saved'),
        page('/compare', 'compare'),
        page('/agent', 'agent'),
        page('/agent/$threadId', 'agent-thread'),
        page('/agent/playground', 'agent-playground'),
        page('/account', 'account'),
        page('/post', 'post'),
        page('/post/$adId', 'post-edit'),
        page('/ad/$adId', 'ad'),
        page('/notice', 'notice'),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  return router
}

async function renderShell(initialEntry = '/mk') {
  const router = buildShellRouter(initialEntry)
  await router.load()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function getMenuPanel(): HTMLElement {
  const panel = document.getElementById('site-menu-panel')
  if (!panel) throw new Error('site menu panel missing')
  return panel
}

async function expectTabBarHiddenOn(paths: string[]): Promise<void> {
  const [path, ...rest] = paths
  if (!path) return
  const view = await renderShell(path)
  expect(screen.queryByRole('navigation', { name: 'Мобилна навигација' })).toBeNull()
  view.unmount()
  await expectTabBarHiddenOn(rest)
}

beforeEach(() => {
  window.localStorage.clear()
})

describe('SiteHeader', () => {
  test('renders simplified desktop navigation, account, cobalt post CTA and utilities menu', async () => {
    await renderShell('/mk')

    const header = screen.getByRole('banner')
    const mainNav = await within(header).findByRole('navigation', { name: 'Главна навигација' })
    expect(
      within(mainNav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Огласи', 'Зачувани'])
    expect(within(mainNav).getByRole('link', { name: 'Огласи' }).getAttribute('href')).toBe(
      '/mk/search',
    )
    expect(within(mainNav).getByRole('link', { name: 'Зачувани' }).getAttribute('href')).toBe(
      '/mk/saved',
    )
    expect(
      within(mainNav).getByRole('link', { name: 'Огласи' }).getAttribute('aria-current'),
    ).toBeNull()
    expect(within(mainNav).queryByRole('link', { name: 'Дома' })).toBeNull()
    expect(within(mainNav).queryByRole('link', { name: 'Спореди' })).toBeNull()
    expect(within(mainNav).queryByRole('link', { name: 'Асистент' })).toBeNull()

    const accountLink = within(header).getByRole('link', { name: 'Профил' })
    expect(accountLink.getAttribute('href')).toBe('/mk/account')

    const postLink = within(header).getByRole('link', { name: 'Објави оглас' })
    expect(postLink.getAttribute('href')).toBe('/mk/post')
    expect(postLink.className).toContain('bg-cobalt')
    expect(postLink.querySelector('svg[aria-hidden="true"]')).not.toBeNull()

    const utilities = within(header).getByRole('button', { name: 'Алатки' })
    expect(utilities.getAttribute('aria-expanded')).toBe('false')
  })

  test('renders mobile bottom tabs with safe-area styling and hides them on fixed-CTA routes', async () => {
    const view = await renderShell('/mk/saved')

    const tabs = screen.getByRole('navigation', { name: 'Мобилна навигација' })
    expect(tabs.getAttribute('data-mobile-tabbar')).not.toBeNull()
    expect(tabs.className).toContain('lg:hidden')
    expect(tabs.className).toContain('env(safe-area-inset-bottom)')

    const expectedLinks: [string, string][] = [
      ['Дома', '/mk'],
      ['Огласи', '/mk/search'],
      ['Објави оглас', '/mk/post'],
      ['Зачувани', '/mk/saved'],
      ['Профил', '/mk/account'],
    ]
    for (const [name, href] of expectedLinks) {
      expect(within(tabs).getByRole('link', { name }).getAttribute('href')).toBe(href)
    }
    expect(within(tabs).getByRole('link', { name: 'Зачувани' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(within(tabs).getByRole('link', { name: 'Дома' }).getAttribute('aria-current')).toBeNull()
    view.unmount()

    await expectTabBarHiddenOn([
      '/mk/ad/123',
      '/mk/post',
      '/mk/post/123',
      '/mk/agent',
      '/mk/agent/thread-1234',
      '/mk/agent/playground',
    ])
  })

  test('opens the compact mobile menu with utilities and preferences, closes on Escape and restores focus', async () => {
    const user = userEvent.setup()
    await renderShell('/mk/saved')

    const toggle = screen.getByRole('button', { name: 'Мени' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('site-menu-panel')
    expect(getMenuPanel().hidden).toBe(true)

    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(getMenuPanel().hidden).toBe(false)

    const utilitiesNav = within(getMenuPanel()).getByRole('navigation', { name: 'Алатки' })
    expect(within(utilitiesNav).getByRole('link', { name: 'Спореди' }).getAttribute('href')).toBe(
      '/mk/compare',
    )
    expect(within(utilitiesNav).getByRole('link', { name: 'Асистент' }).getAttribute('href')).toBe(
      '/mk/agent',
    )
    expect(
      within(getMenuPanel()).getByRole('link', { name: 'English (EN)' }).getAttribute('href'),
    ).toBe('/en/saved')

    expect(within(getMenuPanel()).queryByRole('link', { name: 'Дома' })).toBeNull()
    expect(within(getMenuPanel()).queryByRole('link', { name: 'Зачувани' })).toBeNull()
    expect(within(getMenuPanel()).queryByRole('link', { name: 'Објави оглас' })).toBeNull()
    expect(within(getMenuPanel()).queryByRole('link', { name: 'Профил' })).toBeNull()

    await user.keyboard('{Escape}')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(getMenuPanel().hidden).toBe(true)
    expect(document.activeElement).toBe(toggle)
  })

  test('utilities menu surfaces compare, assistant and preferences, preserves path/search and closes on Escape', async () => {
    const user = userEvent.setup()
    await renderShell('/mk/search?q=bmw')

    const header = screen.getByRole('banner')
    const trigger = within(header).getByRole('button', { name: 'Алатки' })
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const dialog = screen.getByRole('dialog', { name: 'Алатки и приказ' })
    expect(within(dialog).getByRole('link', { name: 'Спореди' }).getAttribute('href')).toBe(
      '/mk/compare',
    )
    expect(within(dialog).getByRole('link', { name: 'Асистент' }).getAttribute('href')).toBe(
      '/mk/agent',
    )
    const localeLink = within(dialog).getByRole('link', { name: 'English (EN)' })
    expect(localeLink.getAttribute('href')).toBe('/en/search?q=bmw')
    expect(localeLink.getAttribute('hrefLang')).toBe('en')
    expect(within(dialog).getByRole('link', { name: 'Македонски (МК)' }).getAttribute('href')).toBe(
      '/mk/search?q=bmw',
    )
    expect(within(dialog).getByLabelText('Прикажи цени во евра')).toBeTruthy()
    expect(within(dialog).getByLabelText('Прикажи цени во денари')).toBeTruthy()

    await user.keyboard('{Escape}')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog', { name: 'Алатки и приказ' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('surfaces the browser install action inside shell menus instead of floating', async () => {
    const user = userEvent.setup()
    let promptCalls = 0
    const installEvent = new Event('beforeinstallprompt')
    Object.defineProperty(installEvent, 'prompt', {
      value: () => {
        promptCalls += 1
        return Promise.resolve()
      },
    })
    Object.defineProperty(installEvent, 'userChoice', {
      value: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
    })

    await renderShell('/mk')
    await act(async () => {
      window.dispatchEvent(installEvent)
    })

    expect(screen.queryByRole('button', { name: 'Инсталирај апликација' })).toBeNull()

    const header = screen.getByRole('banner')
    await user.click(within(header).getByRole('button', { name: 'Алатки' }))
    const dialog = screen.getByRole('dialog', { name: 'Алатки и приказ' })
    const installButton = within(dialog).getByRole('button', { name: 'Инсталирај апликација' })
    await user.click(installButton)

    await waitFor(() => expect(promptCalls).toBe(1))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Инсталирај апликација' })).toBeNull(),
    )
  })

  test('renders English labels for the English locale', async () => {
    const user = userEvent.setup()
    await renderShell('/en')

    const header = screen.getByRole('banner')
    const mainNav = await within(header).findByRole('navigation', { name: 'Main navigation' })
    expect(within(mainNav).getByRole('link', { name: 'Listings' }).getAttribute('href')).toBe(
      '/en/search',
    )
    expect(within(mainNav).getByRole('link', { name: 'Saved' }).getAttribute('href')).toBe(
      '/en/saved',
    )
    expect(within(mainNav).queryByRole('link', { name: 'Home' })).toBeNull()
    expect(within(header).getByRole('link', { name: 'Account' }).getAttribute('href')).toBe(
      '/en/account',
    )
    const postLink = within(header).getByRole('link', { name: 'Post an ad' })
    expect(postLink.getAttribute('href')).toBe('/en/post')
    expect(postLink.className).toContain('bg-cobalt')

    const tabs = screen.getByRole('navigation', { name: 'Mobile navigation' })
    expect(within(tabs).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/en')
    expect(within(tabs).getByRole('link', { name: 'Post an ad' }).getAttribute('href')).toBe(
      '/en/post',
    )

    await user.click(within(header).getByRole('button', { name: 'Utilities' }))
    const dialog = screen.getByRole('dialog', { name: 'Utilities and display' })
    expect(within(dialog).getByRole('link', { name: 'Compare' }).getAttribute('href')).toBe(
      '/en/compare',
    )
    expect(within(dialog).getByRole('link', { name: 'Assistant' }).getAttribute('href')).toBe(
      '/en/agent',
    )
    expect(within(dialog).getByRole('link', { name: 'Македонски (МК)' }).getAttribute('href')).toBe(
      '/mk',
    )
  })
})

describe('SiteFooter', () => {
  test('keeps category and language links and adds icon quick links', async () => {
    await renderShell('/mk')

    const footer = screen.getByRole('contentinfo')
    const expectedQuickLinks: [string, string][] = [
      ['Огласи', '/mk/search'],
      ['Разгледај', '/mk/browse'],
      ['Зачувани', '/mk/saved'],
      ['Спореди', '/mk/compare'],
      ['Асистент', '/mk/agent'],
      ['Профил', '/mk/account'],
      ['Ценовни водичи', '/mk/prices'],
    ]
    for (const [name, href] of expectedQuickLinks) {
      const link = within(footer).getByRole('link', { name })
      expect(link.getAttribute('href')).toBe(href)
      expect(link.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    }

    expect(
      within(footer)
        .getByRole('link', { name: /Моторни возила/ })
        .getAttribute('href'),
    ).toBe('/mk/c/vozila')
    expect(
      within(footer)
        .getByRole('link', { name: /Недвижности/ })
        .getAttribute('href'),
    ).toBe('/mk/c/nedviznini')
    expect(
      within(footer)
        .getByRole('link', { name: /Мобилни телефони/ })
        .getAttribute('href'),
    ).toBe('/mk/c/telefoni')
    expect(within(footer).getByRole('link', { name: 'Македонски' }).getAttribute('href')).toBe(
      '/mk',
    )
    expect(within(footer).getByRole('link', { name: 'English' }).getAttribute('href')).toBe('/en')
    expect(within(footer).getByText(/Податоци од Reklama5/)).toBeTruthy()
    expect(within(footer).getByText(/Независен, некомерцијален експеримент/)).toBeTruthy()
    const noticeLink = within(footer).getByRole('link', { name: 'Известување и атрибуција' })
    expect(noticeLink.getAttribute('href')).toBe('/mk/notice')
    expect(noticeLink.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    const sourceLink = within(footer).getByRole('link', { name: 'Изворен код на GitHub' })
    expect(sourceLink.getAttribute('href')).toBe('https://github.com/antonio-ivanovski/reklama55')
    expect(sourceLink.getAttribute('target')).toBe('_blank')
    expect(sourceLink.querySelector('[aria-hidden="true"]')).not.toBeNull()
    const text = footer.textContent ?? ''
    expect(text).toContain(
      'Независен, некомерцијален експеримент со податоци од Reklama5; не е поврзан, спонзориран или одобрен од Reklama5',
    )
    expect(text).toContain('благодарност до тимот на Reklama5')
    expect(text).toContain(
      'Без реклами, претплати, надоместоци, платени места, продажба на податоци или планови за монетизација.',
    )
    expect(text).toContain('заштитните знаци на Reklama5 им припаѓаат на Reklama5')
    expect(text).toContain('изворниот код на reklama55 е под лиценца MIT.')
  })

  test('renders the English notice link and full positioning copy', async () => {
    await renderShell('/en')

    const footer = screen.getByRole('contentinfo')
    const noticeLink = within(footer).getByRole('link', { name: 'Notice and attribution' })
    expect(noticeLink.getAttribute('href')).toBe('/en/notice')
    expect(
      within(footer).getByRole('link', { name: 'Source code on GitHub' }).getAttribute('href'),
    ).toBe('https://github.com/antonio-ivanovski/reklama55')
    const text = footer.textContent ?? ''
    expect(text).toContain('Independent, non-commercial experiment using Reklama5 data')
    expect(text).toContain('not affiliated with, sponsored by, or endorsed by Reklama5')
    expect(text).toContain(
      'No ads, subscriptions, fees, paid placements, sale of data, or plans to monetize.',
    )
    expect(text).toContain('trademarks belong to Reklama5 and their respective owners')
    expect(text).toContain('original reklama55 code is MIT licensed.')
  })
})
