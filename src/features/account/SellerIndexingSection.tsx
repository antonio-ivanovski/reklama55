import { Globe, Info } from 'lucide-react'
import { useState } from 'react'

import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

import { FormBanner, accountSecondaryButtonClass } from './AccountUi'
import { useProfileIndexingQuery, useSetProfileIndexingMutation } from './use-account'

function syncedLabel(timestamp: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'mk' ? 'mk-MK' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp))
}

export function SellerIndexingSection({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const query = useProfileIndexingQuery()
  const mutation = useSetProfileIndexingMutation()
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const state = query.data?.indexing
  const switchDisabled = state
    ? (state.enabled ? false : !state.available) || mutation.isPending
    : false

  function handleToggle(next: boolean) {
    if (mutation.isPending) return
    setNotice('')
    setActionError('')
    mutation.mutate(next, {
      onSuccess: (result) => {
        setNotice(
          result.indexing.enabled
            ? mk
              ? 'Профилот е додаден во sitemap. Освежувањата се автоматски.'
              : 'Your profile was added to the sitemap. Refreshes are automatic.'
            : mk
              ? 'Профилот е отстранет од sitemap.'
              : 'Your profile was removed from the sitemap.',
        )
      },
      onError: (error) => setActionError(accountErrorMessage(accountErrorCode(error), locale)),
    })
  }

  return (
    <section className="border-line bg-surface shadow-card rounded-card border p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="border-line bg-surface grid size-11 shrink-0 place-items-center rounded-xl border">
          <Globe aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-xl font-extrabold tracking-[-0.03em]">
            {mk ? 'Индексирање на профилот' : 'Profile indexing'}
          </h2>
          <p className="text-muted mt-0.5 text-xs leading-relaxed font-semibold">
            {mk
              ? 'Јавен профил и неговите огласи во еден внес, наместо оглас по оглас.'
              : 'Your public profile and its listings as one entry, not listing by listing.'}
          </p>
        </div>
      </div>

      <p
        id="profile-indexing-description"
        className="text-muted mt-4 flex items-start gap-2 text-xs leading-relaxed font-semibold"
      >
        <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span>
          {mk
            ? 'Кога е вклучено, јавниот профил и неговите јавни огласи (до 1.000) се внесуваат во sitemap и редовно се освежуваат. Новите огласи се пријавуваат до Bing и другите IndexNow пребарувачи. Ова не гарантира индексирање во Google. Профилот ги прикажува твоите контакт податоци; кога е индексиран, тие можат да се појават во резултати од пребарувачи.'
            : 'When enabled, your public profile and its public listings (up to 1,000) are included in the sitemap and refreshed periodically. New listings are submitted to Bing and other IndexNow search engines. This does not guarantee Google indexing. Your profile shows your contact details; when indexed, they may appear in search results.'}
        </span>
      </p>

      {query.isPending ? (
        <p className="text-muted mt-4 text-xs font-semibold">{mk ? 'Се вчитува…' : 'Loading…'}</p>
      ) : query.isError ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <FormBanner tone="error">
            {accountErrorMessage(accountErrorCode(query.error), locale)}
          </FormBanner>
          <button
            type="button"
            onClick={() => {
              void query.refetch()
            }}
            className={cn(accountSecondaryButtonClass, 'px-4 text-xs')}
          >
            {mk ? 'Пробај повторно' : 'Try again'}
          </button>
        </div>
      ) : state ? (
        <>
          <label
            htmlFor="profile-indexing-toggle"
            className={cn(
              'border-line bg-surface mt-4 flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-sm font-bold transition-colors',
              state.enabled && 'border-cobalt bg-cobalt/5',
              switchDisabled && 'cursor-default opacity-75',
            )}
          >
            <span>
              {mk
                ? 'Вклучи го профилот во sitemap и автоматско откривање'
                : 'Include profile in the sitemap and automatic discovery'}
            </span>
            <input
              id="profile-indexing-toggle"
              type="checkbox"
              role="switch"
              aria-checked={state.enabled}
              checked={state.enabled}
              disabled={switchDisabled}
              aria-describedby="profile-indexing-description"
              onChange={(event) => handleToggle(event.target.checked)}
              className="accent-cobalt size-5 shrink-0"
            />
          </label>

          <p id="profile-indexing-note" className="text-muted mt-2 text-[11.5px] font-semibold">
            {state.enabled
              ? `${mk ? 'Вклучено' : 'Enabled'} · ${state.adsCount} ${
                  mk
                    ? state.adsCount === 1
                      ? 'оглас'
                      : 'огласи'
                    : state.adsCount === 1
                      ? 'listing'
                      : 'listings'
                }${
                  state.lastSyncedAt
                    ? ` · ${mk ? 'освежено' : 'refreshed'} ${syncedLabel(state.lastSyncedAt, locale)}`
                    : ''
                }`
              : mk
                ? 'Исклучено.'
                : 'Off.'}
            {state.enabled && !state.available
              ? ` ${mk ? 'Јавниот профил повеќе не е достапен. Индексирањето е сè уште вклучено — исклучи го за да го отстраниш од sitemap.' : 'The public profile is no longer available. Indexing is still on — turn it off to remove it from the sitemap.'}`
              : !state.available
                ? ` ${mk ? 'Јавен профил за индексирање имаат само Premium продавачи со активни огласи на Reklama5.' : 'A public profile for indexing is available only to Premium sellers with active listings on Reklama5.'}`
                : ''}
          </p>
        </>
      ) : null}

      {notice && (
        <FormBanner tone="success" className="mt-3">
          {notice}
        </FormBanner>
      )}
      {actionError && (
        <FormBanner tone="error" className="mt-3">
          {actionError}
        </FormBanner>
      )}
    </section>
  )
}
