import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  BookmarkCheck,
  CalendarDays,
  Check,
  Clock,
  Eraser,
  ExternalLink,
  GitCompareArrows,
  Images,
  Layers,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { SubjectVisual } from '#/components/SubjectVisual'
import { cn } from '#/lib/cn'
import { formatPriceInCurrency, useDisplayCurrency, type DisplayCurrency } from '#/lib/currency'
import type { AdDetail, Locale } from '#/lib/domain'
import { formatDate } from '#/lib/format'
import { adPrimaryImageSet } from '#/lib/images'
import { clearCompare, MAX_COMPARE, removeCompare } from '#/lib/local-store'
import { specSubjectIcon, type SpecIconName } from '#/lib/spec-presentation'
import { presentSpecs } from '#/lib/spec-presentation'
import { fullPriorityForFamily, specFamilyFor } from '#/lib/spec-visuals'
import { useLocalStore } from '#/lib/use-local-store'
import { getCompareData } from '#/server/public.functions'

interface CompareRow {
  key: string
  label: string
  icon: ReactNode
  cells: Array<string | null>
  shared: boolean
}

function CompareThumbnail({ ad }: { ad: AdDetail }) {
  return (
    <AdThumbnail
      image={adPrimaryImageSet(ad)}
      className="border-ink/10 bg-line aspect-[4/3] w-full rounded-xl border"
      imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
    />
  )
}

function normalizeValue(value: string): string {
  return value.trim().toLocaleLowerCase('mk-MK')
}

function makeRow(
  key: string,
  label: string,
  icon: ReactNode,
  cells: Array<string | null>,
): CompareRow {
  const present = cells
    .map((cell) => (cell === null || cell.trim() === '' ? null : normalizeValue(cell)))
    .filter((value): value is string => value !== null)
  const allPresent = present.length === cells.length && cells.length > 0
  const shared = allPresent && new Set(present).size === 1
  return {
    key,
    label,
    icon,
    cells: cells.map((cell) => (cell !== null && cell.trim() !== '' ? cell : null)),
    shared,
  }
}

function sharedCategoryFor(
  ads: AdDetail[],
): { categoryId: number | null; categoryName: string | null } | null {
  const first = ads[0]
  if (!first) return null
  if (ads.some((ad) => ad.categoryId != null)) {
    if (first.categoryId != null && ads.every((ad) => ad.categoryId === first.categoryId)) {
      return { categoryId: first.categoryId, categoryName: first.categoryName }
    }
    return null
  }
  const name = first.categoryName?.trim()
  if (!name) return null
  const normalized = normalizeValue(name)
  if (
    ads.every(
      (ad) => ad.categoryName !== null && normalizeValue(ad.categoryName.trim()) === normalized,
    )
  ) {
    return { categoryId: null, categoryName: first.categoryName }
  }
  return null
}

function buildSpecRows(ads: AdDetail[], locale: Locale): CompareRow[] {
  const maps = ads.map((ad) => {
    const pills = presentSpecs(ad.specs, locale)
    const map = new Map<
      string,
      { text: string; label: string; icon: SpecIconName; descriptor: string }
    >()
    for (const pill of pills) {
      const key = normalizeValue(pill.label)
      if (!map.has(key)) {
        map.set(key, {
          text: pill.text,
          label: pill.label,
          icon: pill.icon,
          descriptor: pill.descriptor,
        })
      }
    }
    return map
  })
  const order: string[] = []
  const meta = new Map<string, { label: string; icon: SpecIconName; descriptor: string }>()
  for (const map of maps) {
    for (const [key, entry] of map) {
      if (meta.has(key)) continue
      meta.set(key, {
        label: entry.label,
        icon: entry.icon,
        descriptor: entry.descriptor,
      })
      order.push(key)
    }
  }
  const category = sharedCategoryFor(ads)
  let orderedKeys = order
  if (category) {
    const fullPriority = fullPriorityForFamily(
      specFamilyFor(category.categoryId, category.categoryName),
    )
    const ranks = new Map(fullPriority.map((descriptor, index) => [descriptor, index]))
    orderedKeys = order
      .map((key, index) => ({
        key,
        index,
        rank: ranks.get(meta.get(key)?.descriptor ?? 'generic') ?? fullPriority.length,
      }))
      .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.key)
  }
  return orderedKeys.map((key) => {
    const label = meta.get(key)
    const cells = maps.map((map) => map.get(key)?.text ?? null)
    return makeRow(
      `spec-${key}`,
      label?.label ?? key,
      <SubjectVisual slug={specSubjectIcon(label?.icon ?? 'tag')} size="2xs" />,
      cells,
    )
  })
}

function buildRows(
  ads: AdDetail[],
  locale: Locale,
  displayCurrency: DisplayCurrency,
): CompareRow[] {
  const mk = locale === 'mk'
  const fixed: CompareRow[] = [
    makeRow(
      'price',
      mk ? 'Цена' : 'Price',
      <Banknote aria-hidden="true" className="size-4" />,
      ads.map((ad) => formatPriceInCurrency(ad.price, locale, displayCurrency)),
    ),
    makeRow(
      'location',
      mk ? 'Локација' : 'Location',
      <MapPin aria-hidden="true" className="size-4" />,
      ads.map((ad) => ad.locationText ?? ad.cityName ?? null),
    ),
    makeRow(
      'category',
      mk ? 'Категорија' : 'Category',
      <Tag aria-hidden="true" className="size-4" />,
      ads.map((ad) => ad.categoryText ?? ad.categoryName ?? null),
    ),
    makeRow(
      'posted',
      mk ? 'Објавено' : 'Posted',
      <CalendarDays aria-hidden="true" className="size-4" />,
      ads.map((ad) => (ad.publishedAt ? formatDate(ad.publishedAt, locale) : null)),
    ),
  ]
  return [...fixed, ...buildSpecRows(ads, locale)]
}

function CellStatusIcon({
  missing,
  shared,
  locale,
}: {
  missing: boolean
  shared: boolean
  locale: Locale
}) {
  const mk = locale === 'mk'
  if (missing) {
    return (
      <span
        title={mk ? 'Нема податок' : 'Not provided'}
        className="text-muted/70 inline-flex shrink-0 items-center"
      >
        <Minus aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{mk ? 'Нема податок' : 'Not provided'}</span>
      </span>
    )
  }
  if (shared) {
    return (
      <span title={mk ? 'Исто' : 'Same'} className="text-success inline-flex shrink-0 items-center">
        <BadgeCheck aria-hidden="true" className="size-4" />
        <span className="sr-only">{mk ? 'Исто' : 'Same'}</span>
      </span>
    )
  }
  return (
    <span
      title={mk ? 'Различно' : 'Differs'}
      className="text-ink/70 inline-flex shrink-0 items-center"
    >
      <TriangleAlert aria-hidden="true" className="size-4" />
      <span className="sr-only">{mk ? 'Различно' : 'Differs'}</span>
    </span>
  )
}

function CompareEmpty({ locale, title, body }: { locale: Locale; title: string; body: string }) {
  const mk = locale === 'mk'
  return (
    <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
      <span className="border-ink bg-butter shadow-tag grid size-14 -rotate-2 place-items-center rounded-2xl border-2">
        <GitCompareArrows aria-hidden="true" className="size-6" />
      </span>
      <div className="max-w-md">
        <h2 className="text-xl font-extrabold tracking-[-0.02em]">{title}</h2>
        <p className="text-muted mt-2 text-sm leading-relaxed">{body}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <Search aria-hidden="true" className="size-4" />
          {mk ? 'Пребарај огласи' : 'Browse listings'}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
        <Link
          to="/$locale/saved"
          params={{ locale }}
          search={{}}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <BookmarkCheck aria-hidden="true" className="size-4" />
          {mk ? 'Зачувани огласи' : 'Saved listings'}
        </Link>
      </div>
    </div>
  )
}

function CompareHeader({
  locale,
  ads,
  onClear,
  showActions,
}: {
  locale: Locale
  ads: AdDetail[]
  onClear: () => void
  showActions: boolean
}) {
  const mk = locale === 'mk'
  return (
    <div className="mb-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-start gap-4">
          <span className="border-ink bg-butter shadow-tag mt-1 grid size-12 shrink-0 -rotate-2 place-items-center rounded-2xl border-2">
            <GitCompareArrows aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-cobalt inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
              <Layers aria-hidden="true" className="size-3.5" />
              {mk ? 'Споредба на огласи' : 'Side by side'}
            </p>
            <h1 className="font-display mt-1.5 text-[clamp(1.9rem,4vw,3rem)] leading-tight font-extrabold tracking-[-0.045em]">
              {mk ? 'Спореди огласи' : 'Compare listings'}
            </h1>
            <p className="text-muted mt-2 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
              <Images aria-hidden="true" className="text-cobalt size-4 shrink-0" />
              {ads.length > 0
                ? mk
                  ? `${ads.length} од максимум ${MAX_COMPARE} огласи`
                  : `${ads.length} of up to ${MAX_COMPARE} listings`
                : mk
                  ? `Избери до ${MAX_COMPARE} огласи`
                  : `Pick up to ${MAX_COMPARE} listings`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showActions && (
            <button
              type="button"
              onClick={onClear}
              className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors focus-visible:outline-offset-2"
            >
              <Eraser aria-hidden="true" className="size-4" />
              {mk ? 'Исчисти споредба' : 'Clear compare'}
            </button>
          )}
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{}}
            className="border-ink bg-ink text-surface hover:bg-cobalt inline-flex h-10 items-center gap-2 rounded-full border-2 px-4 text-sm font-extrabold transition-colors"
          >
            <Plus aria-hidden="true" className="size-4" />
            {mk ? 'Додај огласи' : 'Add listings'}
          </Link>
        </div>
      </div>

      {ads.length >= 2 && (
        <div className="text-muted flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5">
            <span className="border-success/30 bg-mintblock/60 grid size-6 place-items-center rounded-full border">
              <Check aria-hidden="true" className="text-success size-3.5" />
            </span>
            {mk ? 'Исти вредности' : 'Same values'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="border-ink/15 bg-butter/60 grid size-6 place-items-center rounded-full border">
              <TriangleAlert aria-hidden="true" className="text-ink/75 size-3.5" />
            </span>
            {mk ? 'Различни вредности' : 'Different values'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="border-line bg-canvas grid size-6 place-items-center rounded-full border">
              <Minus aria-hidden="true" className="text-muted size-3.5" />
            </span>
            {mk ? 'Нема податок' : 'Missing value'}
          </span>
        </div>
      )}
    </div>
  )
}

export function ComparePage({ locale, urlIds }: { locale: Locale; urlIds: number[] }) {
  const mk = locale === 'mk'
  const store = useLocalStore()
  const displayCurrency = useDisplayCurrency()
  const navigate = useNavigate()
  const safeUrlIds = urlIds.slice(0, MAX_COMPARE)
  const storeIds = store.compare.map((entry) => entry.id)
  const effectiveIds = safeUrlIds.length > 0 ? safeUrlIds : store.hydrated ? storeIds : []
  const idsKey = effectiveIds.join(',')
  const waitingForStore = safeUrlIds.length === 0 && !store.hydrated

  const query = useQuery({
    queryKey: ['compare', idsKey],
    queryFn: () => getCompareData({ data: { ids: effectiveIds } }),
    staleTime: 5 * 60_000,
    enabled: effectiveIds.length > 0,
  })
  const ads = query.data?.ads ?? []

  function removeAd(id: number) {
    removeCompare(id)
    if (safeUrlIds.length > 0) {
      const next = safeUrlIds.filter((value) => value !== id)
      void navigate({
        to: '/$locale/compare',
        params: { locale },
        search: next.length > 0 ? { ids: next.join(',') } : {},
        replace: true,
      })
    }
  }

  function clearAll() {
    clearCompare()
    if (safeUrlIds.length > 0) {
      void navigate({
        to: '/$locale/compare',
        params: { locale },
        search: {},
        replace: true,
      })
    }
  }

  const isLoading =
    waitingForStore || (effectiveIds.length > 0 && query.isPending && !query.isError)
  const hasIds = effectiveIds.length > 0

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <CompareHeader
        locale={locale}
        ads={ads}
        onClear={clearAll}
        showActions={hasIds && ads.length > 0}
      />

      {isLoading ? (
        <div
          aria-busy="true"
          className="rounded-card border-ink/10 bg-surface shadow-card flex flex-col items-center gap-4 border px-6 py-16 text-center"
        >
          <output aria-live="polite" className="sr-only">
            {mk ? 'Се вчитува споредбата…' : 'Loading comparison…'}
          </output>
          <span
            aria-hidden="true"
            className="border-ink bg-butter shadow-tag grid size-12 animate-pulse place-items-center rounded-2xl border-2"
          >
            <GitCompareArrows aria-hidden="true" className="size-5" />
          </span>
          <p aria-hidden="true" className="text-muted text-sm font-bold">
            {mk ? 'Се вчитува споредбата…' : 'Loading comparison…'}
          </p>
          <div
            className="grid w-full max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4"
            aria-hidden="true"
          >
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="border-line bg-canvas/60 flex flex-col gap-2 rounded-2xl border p-3"
              >
                <span className="bg-line/80 block aspect-[4/3] w-full animate-pulse rounded-xl" />
                <span className="bg-line/80 block h-3 w-4/5 animate-pulse rounded-full" />
                <span className="bg-line/80 block h-3 w-2/3 animate-pulse rounded-full" />
              </div>
            ))}
          </div>
        </div>
      ) : !hasIds ? (
        <CompareEmpty
          locale={locale}
          title={
            mk ? 'Избери барем два огласи за споредба.' : 'Pick at least two listings to compare.'
          }
          body={
            mk
              ? 'Означи огласи со копчето за споредба од резултатите, картичките или страницата на огласот. Овде ќе ги видиш еден до друг.'
              : 'Mark listings with the compare button on results, cards or the listing page. They will line up here side by side.'
          }
        />
      ) : query.isError ? (
        <div
          role="alert"
          className="rounded-card border-ink/20 bg-peachblock/50 flex flex-col items-center gap-4 border px-6 py-14 text-center"
        >
          <span className="border-ink bg-surface shadow-tag grid size-14 place-items-center rounded-2xl border-2">
            <TriangleAlert aria-hidden="true" className="size-6" />
          </span>
          <div className="max-w-md">
            <h2 className="text-xl font-extrabold tracking-[-0.02em]">
              {mk ? 'Споредбата не може да се вчита.' : 'The comparison could not be loaded.'}
            </h2>
            <p className="text-muted mt-2 text-sm leading-relaxed">
              {mk
                ? 'Проблемот е на страната на изворот. Пробај повторно за момент.'
                : 'The source did not respond. Try again in a moment.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void query.refetch()
            }}
            className="bg-ink text-surface hover:bg-cobalt inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
          >
            <RefreshCw aria-hidden="true" className="size-4" />
            {mk ? 'Пробај повторно' : 'Try again'}
          </button>
        </div>
      ) : ads.length === 0 ? (
        <CompareEmpty
          locale={locale}
          title={
            mk
              ? 'Огласите за споредба повеќе не се достапни.'
              : 'The listings in this comparison are no longer available.'
          }
          body={
            mk
              ? 'Можеби се продадени или отстранети. Избери други огласи за споредба.'
              : 'They may be sold or removed. Pick other listings to compare.'
          }
        />
      ) : ads.length === 1 ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-3 border border-dashed px-6 py-10 text-center">
            <span className="border-ink bg-butter shadow-tag grid size-12 place-items-center rounded-2xl border-2">
              <GitCompareArrows aria-hidden="true" className="size-5" />
            </span>
            <h2 className="text-lg font-extrabold tracking-[-0.02em]">
              {mk ? 'Додај уште еден оглас за споредба.' : 'Add one more listing to compare.'}
            </h2>
            <p className="text-muted max-w-md text-sm leading-relaxed">
              {mk
                ? 'Споредбата ти треба барем два огласи за да ги видиш разликите еден до друг.'
                : 'Comparison needs at least two listings so differences show up side by side.'}
            </p>
            <Link
              to="/$locale/search"
              params={{ locale }}
              search={{}}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
            >
              <Search aria-hidden="true" className="size-4" />
              {mk ? 'Најди уште огласи' : 'Find more listings'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          {ads.map((ad) => (
            <article
              key={ad.id}
              className="rounded-card border-ink/10 bg-surface shadow-card flex flex-col gap-4 border p-4 sm:flex-row sm:items-center sm:p-5"
            >
              <Link
                to="/$locale/ad/$adId"
                params={{ locale, adId: String(ad.id) }}
                className="block w-full shrink-0 sm:w-48"
              >
                <CompareThumbnail ad={ad} />
              </Link>
              <div className="min-w-0 flex-1">
                <h2 className="text-base leading-snug font-extrabold tracking-[-0.01em]">
                  <Link
                    to="/$locale/ad/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    className="hover:text-cobalt transition-colors"
                  >
                    {ad.title}
                  </Link>
                </h2>
                <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm font-semibold">
                  <span className="rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex items-center gap-1.5 border-2 px-2.5 py-1 font-extrabold tabular-nums">
                    <Banknote aria-hidden="true" className="size-3.5" />
                    {formatPriceInCurrency(ad.price, locale, displayCurrency)}
                  </span>
                  {(ad.locationText ?? ad.cityName) && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin aria-hidden="true" className="text-cobalt size-3.5" />
                      {ad.locationText ?? ad.cityName}
                    </span>
                  )}
                  {ad.dateLabel && (
                    <span className="inline-flex items-center gap-1">
                      <Clock aria-hidden="true" className="size-3.5" />
                      {ad.dateLabel}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  removeAd(ad.id)
                }}
                aria-label={`${mk ? 'Отстрани од споредба' : 'Remove from compare'}: ${ad.title}`}
                className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex h-10 shrink-0 items-center justify-center gap-1.5 self-start rounded-full border px-4 text-xs font-bold transition-colors sm:self-center"
              >
                <Trash2 aria-hidden="true" className="size-4" />
                {mk ? 'Отстрани' : 'Remove'}
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="rounded-card border-ink/10 bg-surface shadow-card overflow-hidden border">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">
                {mk ? 'Споредба на избрани огласи' : 'Comparison of selected listings'}
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="border-line bg-surface sticky left-0 z-20 w-[132px] min-w-[132px] border-r border-b p-4 align-bottom"
                  >
                    <span className="text-muted inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.1em] uppercase">
                      <GitCompareArrows aria-hidden="true" className="size-3.5" />
                      {mk ? 'Оглас' : 'Listing'}
                    </span>
                  </th>
                  {ads.map((ad) => (
                    <th
                      key={ad.id}
                      scope="col"
                      className="border-line bg-canvas/50 min-w-[236px] border-r border-b p-4 align-top font-normal last:border-r-0"
                    >
                      <Link
                        to="/$locale/ad/$adId"
                        params={{ locale, adId: String(ad.id) }}
                        className="group block"
                      >
                        <CompareThumbnail ad={ad} />
                      </Link>
                      <div className="mt-3 flex items-start justify-between gap-2">
                        <h2 className="text-[15px] leading-snug font-extrabold tracking-[-0.01em]">
                          <Link
                            to="/$locale/ad/$adId"
                            params={{ locale, adId: String(ad.id) }}
                            className="hover:text-cobalt transition-colors"
                          >
                            <span className="line-clamp-2">{ad.title}</span>
                          </Link>
                        </h2>
                        <button
                          type="button"
                          onClick={() => {
                            removeAd(ad.id)
                          }}
                          aria-label={`${mk ? 'Отстрани од споредба' : 'Remove from compare'}: ${ad.title}`}
                          title={mk ? 'Отстрани од споредба' : 'Remove from compare'}
                          className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
                        >
                          <Trash2 aria-hidden="true" className="size-4" />
                        </button>
                      </div>
                      <div className="text-muted mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold">
                        <span className="rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex items-center gap-1 border-2 px-2.5 py-0.5 text-xs font-extrabold tabular-nums">
                          <Banknote aria-hidden="true" className="size-3.5" />
                          {formatPriceInCurrency(ad.price, locale, displayCurrency)}
                        </span>
                        {(ad.locationText ?? ad.cityName) && (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                            <span className="truncate">{ad.locationText ?? ad.cityName}</span>
                          </span>
                        )}
                      </div>
                      <Link
                        to="/$locale/ad/$adId"
                        params={{ locale, adId: String(ad.id) }}
                        className="text-cobalt hover:text-cobalt-deep mt-3 inline-flex items-center gap-1.5 text-xs font-bold"
                      >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                        {mk ? 'Отвори оглас' : 'View listing'}
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {buildRows(ads, locale, displayCurrency).map((row) => (
                  <tr key={row.key} className="align-top">
                    <th
                      scope="row"
                      aria-label={row.label}
                      className="border-line bg-surface sticky left-0 z-10 border-r border-b p-4 text-left align-top"
                    >
                      <span className="text-ink inline-flex items-center gap-2 text-[13px] leading-snug font-bold">
                        <span
                          aria-hidden="true"
                          className="text-muted inline-flex shrink-0 items-center"
                        >
                          {row.icon}
                        </span>
                        <span>{row.label}</span>
                      </span>
                    </th>
                    {row.cells.map((cell, index) => {
                      const ad = ads[index]
                      if (!ad) return null
                      const missing = cell === null
                      return (
                        <td
                          key={ad.id}
                          className={cn(
                            'border-line border-r border-b p-4 align-top last:border-r-0',
                            missing
                              ? 'bg-canvas/40 text-muted'
                              : row.shared
                                ? 'bg-mintblock/35 text-ink'
                                : 'bg-butter/35 text-ink',
                          )}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span
                              className={cn(
                                'text-[13px] leading-snug font-semibold tabular-nums',
                                missing && 'italic opacity-70',
                              )}
                            >
                              {missing ? '—' : cell}
                            </span>
                            <CellStatusIcon missing={missing} shared={row.shared} locale={locale} />
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
