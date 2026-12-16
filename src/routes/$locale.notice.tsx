import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { NoticePage } from '#/features/notice/NoticePage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'

export const Route = createFileRoute('/$locale/notice')({
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk'
        ? 'Известување и атрибуција — reklama55'
        : 'Notice and attribution — reklama55'
    const description =
      locale === 'mk'
        ? 'Независен, некомерцијален експеримент со податоци од Reklama5: благодарност, независност, лиценца и заштитни знаци.'
        : 'Independent, non-commercial experiment using Reklama5 listing data: thanks, independence, license and trademarks.'
    return buildPageHead({
      locale,
      title,
      description,
      path: '/notice',
      card: { kind: 'default' },
      robots: 'noindex-follow',
    })
  },
  component: NoticeRoute,
  errorComponent: NoticeError,
})

function NoticeRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return <NoticePage locale={locale} />
}

function NoticeError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={
        locale === 'mk' ? 'Известувањето не може да се вчита.' : 'The notice could not be loaded.'
      }
      body={
        locale === 'mk'
          ? 'Проблемот е на страницата. Пробај повторно за момент.'
          : 'Something went wrong on this page. Try again in a moment.'
      }
    />
  )
}
