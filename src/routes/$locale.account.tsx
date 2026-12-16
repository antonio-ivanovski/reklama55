import { createFileRoute, redirect } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { AccountPage, type AccountTab } from '#/features/account/AccountPage'
import { safeAccountReturnPath } from '#/lib/account-return'
import type { Locale, Taxonomy } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'
import { getTaxonomyData } from '#/server/public.functions'

export interface AccountSearchParams {
  tab?: AccountTab | 'saved'
  returnTo?: string
}

const EMPTY_TAXONOMY: Taxonomy = { categories: [], cities: [] }

function validateAccountSearch(search: Record<string, unknown>): AccountSearchParams {
  const next: AccountSearchParams = {}
  const tab = search.tab
  if (
    tab === 'ads' ||
    tab === 'saved' ||
    tab === 'messages' ||
    tab === 'notifications' ||
    tab === 'profile'
  ) {
    next.tab = tab
  }
  const returnTo = safeAccountReturnPath(search.returnTo)
  if (returnTo) next.returnTo = returnTo
  return next
}

async function loadAccountTaxonomy(): Promise<{ taxonomy: Taxonomy }> {
  try {
    const data = await getTaxonomyData()
    if (data?.taxonomy?.categories && data.taxonomy.cities) {
      return { taxonomy: data.taxonomy }
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'account taxonomy load failed; using empty fallback',
        error: error instanceof Error ? error.message : String(error),
      }),
    )
  }
  return { taxonomy: EMPTY_TAXONOMY }
}

export const Route = createFileRoute('/$locale/account')({
  validateSearch: (search: Record<string, unknown>): AccountSearchParams =>
    validateAccountSearch(search),
  beforeLoad: ({ params, search }) => {
    if (search.tab === 'saved') {
      const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
      throw redirect({ to: '/$locale/saved', params: { locale } })
    }
  },
  loader: () => loadAccountTaxonomy(),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk' ? 'Профил и сметка — reklama55' : 'Account and profile — reklama55'
    const description =
      locale === 'mk'
        ? 'Најави се преку безбеден сервер кон Reklama5 за да ги синхронизираш зачуваните огласи, да читаш пораки, да објавуваш и уредуваш огласи и да го уредиш профилот.'
        : 'Sign in through a secure server to Reklama5 to sync saved ads, read messages, post and edit listings, and manage your profile.'
    return buildPageHead({
      locale,
      title,
      description,
      path: '/account',
      card: { kind: 'account' },
      robots: 'noindex-nofollow',
    })
  },
  component: AccountRoute,
  errorComponent: AccountError,
})

function AccountRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const tab: AccountTab = search.tab == null || search.tab === 'saved' ? 'ads' : search.tab
  const returnTo = safeAccountReturnPath(search.returnTo, locale) ?? undefined
  return (
    <AccountPage
      locale={locale}
      taxonomy={data.taxonomy}
      tab={tab}
      returnTo={returnTo}
      onTabChange={(next) => {
        void navigate({
          search: (previous) => ({ ...previous, tab: next }),
          replace: true,
          resetScroll: false,
        })
      }}
    />
  )
}

function AccountError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={
        locale === 'mk' ? 'Сметката не може да се вчита.' : 'The account page could not be loaded.'
      }
      body={
        locale === 'mk'
          ? 'Проблемот е на страницата. Пробај повторно за момент.'
          : 'Something went wrong on this page. Try again in a moment.'
      }
    />
  )
}
