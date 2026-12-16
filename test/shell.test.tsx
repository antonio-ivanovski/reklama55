import { describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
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
        page('/saved', 'saved'),
        page('/compare', 'compare'),
        page('/agent', 'agent'),
        page('/account', 'account'),
        page('/post', 'post'),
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

describe('SiteHeader', () => {
  test('renders primary navigation, account action, preferences and post CTA', async () => {
    await renderShell('/mk')

    const mainNav = await screen.findByRole('navigation', { name: 'Главна навигација' })
    const expectedLinks: [string, string][] = [
      ['Дома', '/mk'],
      ['Огласи', '/mk/search'],
      ['Зачувани', '/mk/saved'],
      ['Спореди', '/mk/compare'],
      ['Асистент', '/mk/agent'],
    ]
    for (const [name, href] of expectedLinks) {
      const link = within(mainNav).getByRole('link', { name })
      expect(link.getAttribute('href')).toBe(href)
    }
    expect(within(mainNav).queryByRole('link', { name: 'Профил' })).toBeNull()
    expect(within(mainNav).getByRole('link', { name: 'Дома' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(
      within(mainNav).getByRole('link', { name: 'Огласи' }).getAttribute('aria-current'),
    ).toBeNull()

    const header = screen.getByRole('banner')
    const accountLink = within(header).getByRole('link', { name: 'Профил' })
    expect(accountLink.getAttribute('href')).toBe('/mk/account')

    const postLink = within(header).getByRole('link', { name: 'Објави оглас' })
    expect(postLink.getAttribute('href')).toBe('/mk/post')
    expect(postLink.querySelector('svg[aria-hidden="true"]')).not.toBeNull()

    const preferences = within(header).getByRole('button', { name: 'Јазик и цени' })
    expect(preferences.getAttribute('aria-expanded')).toBe('false')
  })

  test('opens the mobile menu with all links and preferences, closes on Escape and restores focus', async () => {
    const user = userEvent.setup()
    await renderShell('/mk/saved')

    const toggle = screen.getByRole('button', { name: 'Мени' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.getAttribute('aria-controls')).toBe('site-menu-panel')
    expect(getMenuPanel().hidden).toBe(true)

    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(getMenuPanel().hidden).toBe(false)

    const mobileNav = within(getMenuPanel()).getByRole('navigation', {
      name: 'Мобилна навигација',
    })
    const savedLink = within(mobileNav).getByRole('link', { name: 'Зачувани' })
    expect(savedLink.getAttribute('href')).toBe('/mk/saved')
    expect(savedLink.getAttribute('aria-current')).toBe('page')
    expect(within(mobileNav).getByRole('link', { name: 'Спореди' }).getAttribute('href')).toBe(
      '/mk/compare',
    )
    expect(within(mobileNav).getByRole('link', { name: 'Асистент' }).getAttribute('href')).toBe(
      '/mk/agent',
    )
    expect(within(mobileNav).getByRole('link', { name: 'Профил' }).getAttribute('href')).toBe(
      '/mk/account',
    )
    expect(
      within(getMenuPanel()).getByRole('link', { name: 'Објави оглас' }).getAttribute('href'),
    ).toBe('/mk/post')
    expect(
      within(getMenuPanel()).getByRole('link', { name: 'English (EN)' }).getAttribute('href'),
    ).toBe('/en/saved')

    await user.keyboard('{Escape}')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(getMenuPanel().hidden).toBe(true)
    expect(document.activeElement).toBe(toggle)
  })

  test('preferences popover switches locale preserving path/search and closes on Escape', async () => {
    const user = userEvent.setup()
    await renderShell('/mk/search?q=bmw')

    const header = screen.getByRole('banner')
    const trigger = within(header).getByRole('button', { name: 'Јазик и цени' })
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const dialog = screen.getByRole('dialog', { name: 'Јазик и приказ на цени' })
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
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  test('renders English labels for the English locale', async () => {
    const user = userEvent.setup()
    await renderShell('/en')

    const mainNav = await screen.findByRole('navigation', { name: 'Main navigation' })
    expect(within(mainNav).getByRole('link', { name: 'Listings' }).getAttribute('href')).toBe(
      '/en/search',
    )
    expect(within(mainNav).getByRole('link', { name: 'Assistant' }).getAttribute('href')).toBe(
      '/en/agent',
    )
    expect(within(mainNav).queryByRole('link', { name: 'Account' })).toBeNull()
    const header = screen.getByRole('banner')
    expect(within(header).getByRole('link', { name: 'Account' }).getAttribute('href')).toBe(
      '/en/account',
    )
    expect(within(header).getByRole('link', { name: 'Post an ad' }).getAttribute('href')).toBe(
      '/en/post',
    )

    await user.click(within(header).getByRole('button', { name: 'Language and prices' }))
    const dialog = screen.getByRole('dialog', { name: 'Language and price display' })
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
      ['Зачувани', '/mk/saved'],
      ['Спореди', '/mk/compare'],
      ['Асистент', '/mk/agent'],
      ['Профил', '/mk/account'],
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
    ).toBe('/mk/search?cat=1')
    expect(
      within(footer)
        .getByRole('link', { name: /Недвижности/ })
        .getAttribute('href'),
    ).toBe('/mk/search?cat=157')
    expect(
      within(footer)
        .getByRole('link', { name: /Мобилни телефони/ })
        .getAttribute('href'),
    ).toBe('/mk/search?cat=558')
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
