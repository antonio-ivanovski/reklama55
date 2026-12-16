import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CircleCheck,
  Clock,
  Eye,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react'
import { useState } from 'react'

import type { AccountAd } from '#/lib/account'
import { accountErrorMessage } from '#/lib/account'
import { accountErrorCode } from '#/lib/account-client'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'

import {
  FormBanner,
  accountDangerButtonClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
} from './AccountUi'
import { useDeleteAdMutation, useMyAdsQuery } from './use-account'

function formatAccountAdPrice(ad: AccountAd, locale: Locale): string {
  if (ad.price == null) return locale === 'mk' ? 'По договор' : 'Negotiable'
  const symbol = ad.currency === 'MKD' ? 'МКД' : ad.currency === 'EUR' ? '€' : ''
  const amount = formatNumber(ad.price, locale)
  return symbol === '€' ? `${amount} €` : `${amount} ${symbol}`.trim()
}

export function MyAdsPanel({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const [page, setPage] = useState(1)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const query = useMyAdsQuery(page, true)
  const deleteMutation = useDeleteAdMutation()

  const data = query.data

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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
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
        <div className="flex flex-wrap items-center gap-2">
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
          <Link
            to="/$locale/post"
            params={{ locale }}
            className={cn(accountPrimaryButtonClass, 'h-10 px-4 text-xs')}
          >
            <Plus aria-hidden="true" className="size-4" />
            {mk ? 'Нов оглас' : 'New ad'}
          </Link>
        </div>
      </div>

      {notice && <FormBanner tone="success">{notice}</FormBanner>}
      {actionError && <FormBanner tone="error">{actionError}</FormBanner>}

      {stats && (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          <div className="border-ink bg-butter/60 flex items-center gap-3 rounded-2xl border-2 p-3.5">
            <span className="border-ink bg-surface grid size-10 shrink-0 place-items-center rounded-xl border-2">
              <Wallet aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-muted text-[11px] font-extrabold tracking-[0.06em] uppercase">
                {mk ? 'Салдо' : 'Balance'}
              </p>
              <p className="truncate text-base font-extrabold tabular-nums">{stats.total}</p>
            </div>
          </div>
          <div className="border-ink/15 bg-surface flex items-center gap-3 rounded-2xl border p-3.5">
            <span className="border-line bg-mintblock/60 grid size-10 shrink-0 place-items-center rounded-xl border">
              <BarChart3 aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-muted text-[11px] font-extrabold tracking-[0.06em] uppercase">
                {mk ? 'Активни огласи' : 'Active ads'}
              </p>
              <p className="text-base font-extrabold tabular-nums">{stats.activeAds}</p>
            </div>
          </div>
          <div className="border-ink/15 bg-surface flex items-center gap-3 rounded-2xl border p-3.5">
            <span className="border-line bg-skyblock/60 grid size-10 shrink-0 place-items-center rounded-xl border">
              <Megaphone aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-muted text-[11px] font-extrabold tracking-[0.06em] uppercase">
                {mk ? 'Вкупно објавени' : 'Total added'}
              </p>
              <p className="text-base font-extrabold tabular-nums">
                {stats.addedAds}{' '}
                <span className="text-muted text-xs font-bold">
                  ({stats.addedAdsThisYear} {mk ? 'годинава' : 'this year'})
                </span>
              </p>
            </div>
          </div>
          <div className="border-ink/15 bg-surface flex items-center gap-3 rounded-2xl border p-3.5">
            <span className="border-line bg-peachblock/60 grid size-10 shrink-0 place-items-center rounded-xl border">
              <Clock aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-muted text-[11px] font-extrabold tracking-[0.06em] uppercase">
                {mk ? 'Потрошено овој месец' : 'Spent this month'}
              </p>
              <p className="truncate text-base font-extrabold tabular-nums">
                {stats.spendThisMonth}
              </p>
            </div>
          </div>
        </div>
      )}

      {query.isPending ? (
        <div className="border-line bg-surface rounded-[22px] border border-dashed p-8 text-center">
          <output aria-live="polite" className="text-muted text-sm font-semibold">
            {mk ? 'Се вчитуваат огласите…' : 'Loading your ads…'}
          </output>
        </div>
      ) : query.isError ? (
        <div className="border-danger/35 bg-peachblock/40 flex flex-col items-start gap-3 rounded-[22px] border-2 p-5">
          <FormBanner tone="error">
            {accountErrorMessage(accountErrorCode(query.error), locale)}
          </FormBanner>
          <button
            type="button"
            onClick={() => {
              void query.refetch()
            }}
            className={accountSecondaryButtonClass}
          >
            <RefreshCw aria-hidden="true" className="size-4" />
            {mk ? 'Пробај повторно' : 'Try again'}
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="border-ink/20 bg-surface flex flex-col items-center gap-3 rounded-[24px] border border-dashed px-6 py-12 text-center">
          <span className="border-ink bg-butter shadow-tag grid size-14 -rotate-2 place-items-center rounded-2xl border-2">
            <Megaphone aria-hidden="true" className="size-6" />
          </span>
          <h3 className="text-lg font-extrabold tracking-[-0.02em]">
            {mk ? 'Сè уште немаш огласи.' : 'You have no listings yet.'}
          </h3>
          <p className="text-muted max-w-md text-sm leading-relaxed font-semibold">
            {mk
              ? 'Објави оглас преку формата на reklama55 — избор на категорија, детали, слики и преглед пред објавување.'
              : 'Post an ad through reklama55 — pick a category, fill details and photos, then review before publishing.'}
          </p>
          <Link to="/$locale/post" params={{ locale }} className={accountPrimaryButtonClass}>
            <Plus aria-hidden="true" className="size-4" />
            {mk ? 'Објави нов оглас' : 'Post a new ad'}
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((ad) => (
            <li
              key={ad.id}
              className="border-ink/10 bg-surface shadow-card flex flex-col gap-4 rounded-[22px] border p-4 sm:flex-row sm:items-start"
            >
              <span className="border-line bg-canvas relative block h-28 w-full shrink-0 overflow-hidden rounded-xl border sm:w-36">
                {ad.mainImageUrl ? (
                  <img
                    src={ad.mainImageUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="pattern-grid bg-mintblock/50 block size-full" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 text-base leading-snug font-extrabold tracking-[-0.01em] break-words">
                    {ad.title}
                  </h3>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold',
                      ad.isApproved
                        ? 'border-success/35 bg-mintblock/65 text-ink'
                        : 'border-ink/20 bg-peachblock/60 text-ink',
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
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold">
                  <span className="tabular-nums">{formatAccountAdPrice(ad, locale)}</span>
                  {ad.createdAtLabel && (
                    <span className="text-muted text-xs font-semibold">{ad.createdAtLabel}</span>
                  )}
                  {ad.messagesNumber > 0 && (
                    <span className="text-cobalt inline-flex items-center gap-1 text-xs font-bold">
                      <MessageSquare aria-hidden="true" className="size-3.5" />
                      {ad.messagesNumber}
                    </span>
                  )}
                  {ad.imageCount > 0 && (
                    <span className="text-muted text-xs font-semibold">
                      {ad.imageCount}/12 {mk ? 'слики' : 'photos'}
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link
                    to="/$locale/ad/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    className={cn(accountSecondaryButtonClass, 'h-9 px-3.5 text-xs')}
                  >
                    <Eye aria-hidden="true" className="size-3.5" />
                    {mk ? 'Види' : 'View'}
                  </Link>
                  <Link
                    to="/$locale/post/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    className={cn(accountSecondaryButtonClass, 'h-9 px-3.5 text-xs')}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    {mk ? 'Уреди' : 'Edit'}
                  </Link>
                  {confirmDeleteId === ad.id ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-muted text-xs font-bold">
                        {mk ? 'Избриши го огласот?' : 'Delete this listing?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(ad.id)}
                        disabled={deleteMutation.isPending}
                        className={cn(accountDangerButtonClass, 'h-9 px-3.5 text-xs')}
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
                        className="border-line bg-surface text-ink hover:border-ink inline-flex h-9 items-center rounded-full border px-3.5 text-xs font-extrabold"
                      >
                        {mk ? 'Откажи' : 'Cancel'}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(ad.id)}
                      className={cn(accountDangerButtonClass, 'h-9 px-3.5 text-xs')}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      {mk ? 'Избриши' : 'Delete'}
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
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
