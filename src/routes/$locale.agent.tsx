import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { AgentPage } from '#/features/agent/AgentPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'

export const Route = createFileRoute('/$locale/agent')({
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk' ? 'Агентски playground — reklama55' : 'Agent playground — reklama55'
    const description =
      locale === 'mk'
        ? 'Прегледај ги алатките на страницата преку WebMCP, нивните шеми и ознаки, и тестирај ги во живо со свои JSON аргументи.'
        : 'Inspect page-scoped WebMCP tools, their schemas and hints, and test them live with your own JSON arguments.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
      ],
    }
  },
  component: AgentRoute,
  errorComponent: AgentError,
})

function AgentRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return <AgentPage locale={locale} />
}

function AgentError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={
        locale === 'mk'
          ? 'Агентскиот playground не се вчита.'
          : 'The agent playground failed to load.'
      }
      body={
        locale === 'mk'
          ? 'Пробај повторно — страницата не менува податоци и може безбедно да се превчита.'
          : 'Try again — the page does not change any data and can be safely reloaded.'
      }
    />
  )
}
