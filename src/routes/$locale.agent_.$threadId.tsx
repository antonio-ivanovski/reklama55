import { createFileRoute, notFound } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import {
  isValidAgentThreadId,
  validateAgentSearch,
  type AgentSearchParams,
} from '#/lib/agent/route-context'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'

export const Route = createFileRoute('/$locale/agent_/$threadId')({
  validateSearch: (search: Record<string, unknown>): AgentSearchParams =>
    validateAgentSearch(search),
  beforeLoad: ({ params }) => {
    if (!isValidAgentThreadId(params.threadId)) throw notFound()
  },
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk' ? 'AI асистент за огласи — reklama55' : 'AI listings assistant — reklama55'
    const description =
      locale === 'mk'
        ? 'Опиши што бараш со свои зборови: асистентот пребарува огласи, проверува цени, споредува и ти помага да избереш.'
        : 'Describe what you need in your own words: the assistant searches listings, checks prices, compares and helps you shortlist.'
    return buildPageHead({
      locale,
      title,
      description,
      path: '/agent',
      card: { kind: 'agent' },
      imageAlt:
        locale === 'mk'
          ? 'AI асистент за огласи на reklama55'
          : 'AI listings assistant on reklama55',
      robots: 'noindex-follow',
    })
  },
  component: AgentThreadRoute,
  errorComponent: AgentThreadError,
  notFoundComponent: AgentThreadNotFound,
})

function AgentThreadRoute() {
  // The persistent AgentHost in the locale layout owns the chat UI and reads
  // the selected thread id from the URL.
  return null
}

function AgentThreadError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={locale === 'mk' ? 'Асистентот не се вчита.' : 'The assistant failed to load.'}
      body={
        locale === 'mk'
          ? 'Пробај повторно — страницата не менува податоци и може безбедно да се превчита.'
          : 'Try again — the page does not change any data and can be safely reloaded.'
      }
    />
  )
}

function AgentThreadNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={locale === 'mk' ? 'Разговорот не постои.' : 'Conversation not found.'}
      body={
        locale === 'mk'
          ? 'Отвори го асистентот за да започнеш нов разговор.'
          : 'Open the assistant to start a new conversation.'
      }
    />
  )
}
