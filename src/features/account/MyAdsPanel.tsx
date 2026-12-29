import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  Clock,
  Eye,
  FilePenLine,
  Megaphone,
  MessageSquare,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'

import { AdDiscountBadge, AdPriceTag } from '#/components/AdStamps'
import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import type { AccountAd, AccountRecrawlIndexNowOutcome } from '#/lib/account'
import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { sanitizeAdFormComposerDraft } from '#/lib/ad-form'
import { cn } from '#/lib/cn'
import type { Locale, Price } from '#/lib/domain'
import { imageSetFromUrl } from '#/lib/images'
import { useLocalDisplayCurrency, useLocalStore } from '#/lib/use-local-store'

import { AccountPanelEmpty, AccountPanelError, AccountPanelLoading } from './AccountPanelStates'
import { FormBanner, accountDangerButtonClass, accountSecondaryButtonClass } from './AccountUi'
import { useDeleteAdMutation, useMyAdsQuery, useRequestAdRecrawlMutation } from './use-account'

function accountAdPrice(ad: AccountAd): Price {
  const currency: Price['currency'] =
    ad.currency === 'MKD' || ad.currency === 'EUR' ? ad.currency : 'UNKNOWN'
  if (ad.price == null) {
    return { kind: 'negotiable', amount: null, currency, previousAmount: null }
  }
  const previousAmount =
    ad.priceWithoutDiscount != null && ad.priceWithoutDiscount > ad.price
      ? ad.priceWithoutDiscount
      : null
  return { kind: 'fixed', amount: ad.price, currency, previousAmount }
}

const RECRAWL_RESULT_MESSAGES: Record<AccountRecrawlIndexNowOutcome, { mk: string; en: string }> = {
  submitted: {
    mk: 'Огласот е поднесен до Bing и другите IndexNow пребарувачи и е додаден во редот за рачен преглед во Google Search Console.',
    en: 'The listing was submitted to Bing and other IndexNow search engines and added to the Google Search Console manual review queue.',
  },
  deduped: {
    mk: 'Огласот неодамна е поднесен до пребарувачите и е додаден во редот за рачен преглед во Google Search Console.',
    en: 'The listing was submitted to search engines recently and was added to the Google Search Console manual review queue.',
  },
  queued: {
    mk: 'Поднесувањето до пребарувачите е закажано за повторен обид. Огласот е додаден во редот за рачен преглед во Google Search Console.',
    en: 'Search-engine submission is queued for retry. The listing was added to the Google Search Console manual review queue.',
  },
  unavailable: {
    mk: 'Огласот е додаден во редот за рачен преглед во Google Search Console. Автоматското поднесување до пребарувачите моментално не е достапно.',
    en: 'The listing was added to the Google Search Console manual review queue. Automatic search-engine submission is currently unavailable.',
  },
}

function recrawlResultMessage(outcome: AccountRecrawlIndexNowOutcome, mk: boolean): string {
  const message = RECRAWL_RESULT_MESSAGES[outcome]
  return mk ? message.mk : message.en
}

function recrawlDateLabel(requestedAt: number, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'mk' ? 'mk-MK' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(requestedAt))
}

export function MyAdsPanel({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const [page, setPage] = useState(1)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [requestedSince, setRequestedSince] = useState<Record<number, number>>({})
  const query = useMyAdsQuery(page, true)
  const deleteMutation = useDeleteAdMutation()
  const recrawlMutation = useRequestAdRecrawlMutation()
  const store = useLocalStore()
  const displayCurrency = useLocalDisplayCurrency()
  const draft = sanitizeAdFormComposerDraft(store.drafts[`post-ad:${locale}`])

  const data = query.data

  function handleRecrawl(adId: number) {
    if (recrawlMutation.isPending) return
    setActionError('')
    setNotice('')
    recrawlMutation.mutate(adId, {
      onSuccess: (result) => {
        setRequestedSince((previous) => ({ ...previous, [adId]: result.requestedAt }))
        setNotice(recrawlResultMessage(result.indexNow, mk))
      },
      onError: (error) => {
        setActionError(accountErrorMessage(accountErrorCode(error), locale))
      },
    })
  }

  function handleDelete(adId: number) {
    if (deleteMutation.isPending) return
    setActionError('')
    setNotice('')
    deleteMutation.mutate(adId, {
      onSuccess: () => {
        setConfirmDeleteId(null)
        setNotice(mk ? 'Огласот е избришан.' : 'Listing deleted.')
        if (items.length === 1 && page > 1) setPage(page - 1)
      },
      onError: (error) => {
        setConfirmDeleteId(null)
        setActionError(accountErrorMessage(accountErrorCode(error), locale))
      },
    })
  }

  const stats = data?.stats
  const totalPages = data?.totalPages ?? 1
  const items = data?.items ?? []
  const draftTitle = draft?.values.adTitle.trim() || (draft?.note.trim().slice(0, 120) ?? '')
  const draftImages = draft?.images.length ?? 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
            {mk ? 'Мои огласи' : 'My ads'}
          </h2>
          <p className="text-muted mt-0.5 text-xs font-semibold">
            {data
              ? `${data.totalAds} ${mk ? (data.totalAds === 1 ? 'оглас' : 'огласи') : data.totalAds === 1 ? 'listing' : 'listings'}`
              : mk
                ? 'Прегледај, уреди и објави огласи'
                : 'Review, edit and publish listings'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void query.refetch()
          }}
          disabled={query.isFetching}
          className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
        >
          <RefreshCw
            aria-hidden="true"
            className={cn('size-3.5', query.isFetching && 'animate-spin')}
          />
          {mk ? 'Освежи' : 'Refresh'}
        </button>
      </div>

      <p className="text-muted text-[11.5px] leading-relaxed font-semibold">
        {mk
          ? '„Побарај повторно индексирање“ го поднесува огласот до Bing и другите IndexNow пребарувачи и го додава во редот за рачен преглед во Google Search Console. Не гарантира индексирање.'
          : '“Request recrawl” submits the listing to Bing and other IndexNow search engines and adds it to the manual Google Search Console review queue. It does not guarantee indexing.'}
      </p>

      {notice && <FormBanner tone="success">{notice}</FormBanner>}
      {actionError && <FormBanner tone="error">{actionError}</FormBanner>}

      {draft && (
        <div className="rounded-card border-cobalt/25 bg-surface flex flex-wrap items-center justify-between gap-3 border px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="border-line bg-surface grid size-10 shrink-0 place-items-center rounded-xl border">
              <FilePenLine aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-cobalt text-[10.5px] font-extrabold">
                {mk ? 'Недовршен оглас' : 'Unfinished ad'}
              </p>
              <p className="truncate text-sm font-extrabold tracking-[-0.01em]">
                {draftTitle || (mk ? 'Оглас без наслов' : 'Untitled ad')}
              </p>
              <p className="text-muted text-[11px] font-semibold">
                {mk ? 'Зачуван на уредов' : 'Saved on this device'}
                {draftImages > 0
                  ? ` · ${draftImages} ${mk ? (draftImages === 1 ? 'слика' : 'слики') : draftImages === 1 ? 'photo' : 'photos'}`
                  : ''}
              </p>
            </div>
          </div>
          <Link
            to="/$locale/post"
            params={{ locale }}
            className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
          >
            <FilePenLine aria-hidden="true" className="size-3.5" />
            {mk ? 'Продолжи со уредување' : 'Continue editing'}
          </Link>
        </div>
      )}

      {stats && (
        <dl className="rounded-card border-line bg-line/70 grid grid-cols-2 gap-px overflow-hidden border sm:grid-cols-4">
          {[
            { label: mk ? 'Салдо' : 'Balance', value: stats.total },
            { label: mk ? 'Активни огласи' : 'Active ads', value: String(stats.activeAds) },
            {
              label: mk ? 'Вкупно објавени' : 'Total added',
              value: String(stats.addedAds),
              sub: `${stats.addedAdsThisYear} ${mk ? 'годинава' : 'this year'}`,
            },
            {
              label: mk ? 'Потрошено овој месец' : 'Spent this month',
              value: stats.spendThisMonth,
            },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-surface flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5"
            >
              <dt className="text-muted truncate text-[10.5px] font-extrabold">{item.label}</dt>
              <dd className="truncate text-sm font-extrabold tabular-nums sm:text-base">
                {item.value}
                {item.sub && (
                  <span className="text-muted ml-1 text-[11px] font-bold">({item.sub})</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {query.isPending ? (
        <AccountPanelLoading label={mk ? 'Се вчитуваат огласите…' : 'Loading your ads…'} />
      ) : query.isError ? (
        <AccountPanelError
          message={accountErrorMessage(accountErrorCode(query.error), locale)}
          retryLabel={mk ? 'Пробај повторно' : 'Try again'}
          onRetry={() => {
            void query.refetch()
          }}
          retrying={query.isFetching}
        />
      ) : items.length === 0 ? (
        <AccountPanelEmpty
          icon={Megaphone}
          title={mk ? 'Сè уште немаш огласи.' : 'You have no listings yet.'}
          description={
            mk
              ? 'Објави оглас преку формата на reklama55 — избор на категорија, детали, слики и преглед пред објавување.'
              : 'Post an ad through reklama55 — pick a category, fill details and photos, then review before publishing.'
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((ad) => {
            const price = accountAdPrice(ad)
            const localRequestedAt = requestedSince[ad.id]
            const recrawl =
              ad.recrawl ??
              (localRequestedAt !== undefined
                ? { requestedAt: localRequestedAt, pending: true, cooldown: true }
                : undefined)
            const recrawlPending = recrawl?.pending === true
            const recrawlCooling = !recrawlPending && recrawl?.cooldown === true
            const recrawlBusy = recrawlMutation.isPending && recrawlMutation.variables === ad.id
            return (
              <li
                key={ad.id}
                className="rounded-card border-line bg-surface shadow-card hover:shadow-card border transition-shadow"
              >
                <article className="grid grid-cols-1 gap-3.5 p-3.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4 sm:p-4">
                  <Link
                    to="/$locale/ad/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    aria-label={`${mk ? 'Отвори оглас' : 'Open listing'}: ${ad.title}`}
                    className="block rounded-xl focus-visible:outline-offset-2"
                  >
                    <AdThumbnail
                      image={imageSetFromUrl(ad.mainImageUrl, 'medium')}
                      locale={locale}
                      sizes="(min-width: 640px) 144px, 100vw"
                      className="border-line bg-canvas aspect-[4/3] w-full rounded-xl border"
                    />
                  </Link>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                      <h3 className="min-w-0 flex-1 text-base leading-snug font-extrabold tracking-[-0.01em] break-words">
                        <Link
                          to="/$locale/ad/$adId"
                          params={{ locale, adId: String(ad.id) }}
                          className="text-ink hover:text-cobalt transition-colors"
                        >
                          <span className="line-clamp-2">{ad.title}</span>
                        </Link>
                      </h3>
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold',
                          ad.isApproved
                            ? 'border-success/35 bg-surface text-ink'
                            : 'border-line bg-surface text-ink',
                        )}
                      >
                        {ad.isApproved ? (
                          <CircleCheck aria-hidden="true" className="text-success size-3.5" />
                        ) : (
                          <Clock aria-hidden="true" className="size-3.5" />
                        )}
                        {ad.isApproved
                          ? mk
                            ? 'Одобрен'
                            : 'Approved'
                          : mk
                            ? 'На преглед'
                            : 'Pending review'}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-2">
                      <AdPriceTag
                        price={price}
                        locale={locale}
                        displayCurrency={displayCurrency}
                        variant="rail"
                        className="gap-1 px-2.5 py-1 text-[15px]"
                      />
                      {price.previousAmount != null && (
                        <AdDiscountBadge price={price} locale={locale} compact />
                      )}
                      <div className="text-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-semibold">
                        {ad.createdAtLabel && (
                          <span className="inline-flex items-center gap-1">
                            <Clock aria-hidden="true" className="size-3 shrink-0" />
                            {ad.createdAtLabel}
                          </span>
                        )}
                        {ad.messagesNumber > 0 && (
                          <span className="text-cobalt inline-flex items-center gap-1 font-bold">
                            <MessageSquare aria-hidden="true" className="size-3.5 shrink-0" />
                            {ad.messagesNumber}
                            <span className="sr-only">{mk ? 'пораки' : 'messages'}</span>
                          </span>
                        )}
                        {ad.imageCount > 0 && (
                          <span>
                            {ad.imageCount}/12 {mk ? 'слики' : 'photos'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Link
                        to="/$locale/ad/$adId"
                        params={{ locale, adId: String(ad.id) }}
                        className={cn(accountSecondaryButtonClass, 'h-10 px-3.5 text-xs')}
                      >
                        <Eye aria-hidden="true" className="size-3.5" />
                        {mk ? 'Види' : 'View'}
                      </Link>
                      <Link
                        to="/$locale/post/$adId"
                        params={{ locale, adId: String(ad.id) }}
                        className={cn(accountSecondaryButtonClass, 'h-10 px-3.5 text-xs')}
                      >
                        <Pencil aria-hidden="true" className="size-3.5" />
                        {mk ? 'Уреди' : 'Edit'}
                      </Link>
                      {!ad.isApproved && !recrawl ? null : recrawlPending || recrawlCooling ? (
                        <span
                          className={cn(
                            accountSecondaryButtonClass,
                            'h-10 cursor-default px-3.5 text-xs opacity-75',
                          )}
                        >
                          <Send aria-hidden="true" className="size-3.5" />
                          {mk ? 'Побарано' : 'Requested'}
                          {recrawl && (
                            <span className="text-muted font-semibold">
                              {' · '}
                              {recrawlDateLabel(recrawl.requestedAt, locale)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            handleRecrawl(ad.id)
                          }}
                          disabled={recrawlMutation.isPending}
                          className={cn(
                            accountSecondaryButtonClass,
                            'h-10 px-3.5 text-xs disabled:opacity-60',
                          )}
                        >
                          <Send aria-hidden="true" className="size-3.5" />
                          {recrawlBusy
                            ? mk
                              ? 'Се бара…'
                              : 'Requesting…'
                            : mk
                              ? 'Побарај повторно индексирање'
                              : 'Request recrawl'}
                        </button>
                      )}
                      {confirmDeleteId === ad.id ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-muted text-xs font-bold">
                            {mk ? 'Избриши го огласот?' : 'Delete this listing?'}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDelete(ad.id)}
                            disabled={deleteMutation.isPending}
                            className={cn(accountDangerButtonClass, 'h-10 px-3.5 text-xs')}
                          >
                            {deleteMutation.isPending
                              ? mk
                                ? 'Се брише…'
                                : 'Deleting…'
                              : mk
                                ? 'Да, избриши'
                                : 'Yes, delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="border-line bg-surface text-ink hover:border-ink inline-flex h-10 items-center rounded-full border px-3.5 text-xs font-extrabold"
                          >
                            {mk ? 'Откажи' : 'Cancel'}
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ad.id)}
                          className={cn(accountDangerButtonClass, 'h-10 px-3.5 text-xs')}
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                          {mk ? 'Избриши' : 'Delete'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}

      {totalPages > 1 && (
        <nav
          aria-label={mk ? 'Страници со огласи' : 'Ad pages'}
          className="flex items-center justify-center gap-3 pt-1"
        >
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1}
            className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {mk ? 'Претходна' : 'Previous'}
          </button>
          <span className="text-muted text-xs font-extrabold tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages}
            className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
          >
            {mk ? 'Следна' : 'Next'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </button>
        </nav>
      )}
    </div>
  )
}
