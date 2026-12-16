import { createFileRoute, redirect } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { AccountPage, type AccountTab } from '#/features/account/AccountPage'
import type { Locale, Taxonomy } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { getTaxonomyData } from '#/server/public.functions'

export interface AccountSearchParams {
  tab?: AccountTab | 'saved'
}

const EMPTY_TAXONOMY: Taxonomy = { categories: [], cities: [] }

function validateAccountSearch(search: Record<string, unknown>): AccountSearchParams {
  const tab = search.tab
  if (
    tab === 'ads' ||
    tab === 'saved' ||
    tab === 'messages' ||
    tab === 'notifications' ||
    tab === 'profile'
  ) {
    return { tab }
  }
  return {}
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
    const canonical = absoluteUrl(`/${locale}/account`)
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: canonical },
        { property: 'og:locale', content: ogLocale(locale) },
        { name: 'robots', content: 'noindex, follow' },
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls('/account')),
    }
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
  return (
    <AccountPage
      locale={locale}
      taxonomy={data.taxonomy}
      tab={tab}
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
