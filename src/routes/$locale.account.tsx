import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  BookmarkCheck,
  Bot,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  FileText,
  Heart,
  Images,
  Inbox,
  KeyRound,
  LayoutList,
  LockKeyhole,
  LogIn,
  Megaphone,
  MessageSquare,
  PenSquare,
  Scale,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  UserPlus,
  UserRound,
  type LucideIcon,
} from 'lucide-react'

import {
  ACCOUNT_CAPABILITIES,
  OFFICIAL_ACCOUNT_LINKS,
  type AccountTier,
  type OfficialAccountLink,
} from '#/lib/capabilities'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'

export const Route = createFileRoute('/$locale/account')({
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title = locale === 'mk' ? 'Профил и сметка — reklama55' : 'Account — reklama55'
    const description =
      locale === 'mk'
        ? 'Профил, зачувани огласи и објавување: што работи без сметка и што чека потврден протокол од Reklama5.'
        : 'Account, saved ads and posting: what works without an account and what waits for a verified Reklama5 protocol.'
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
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls('/account')),
    }
  },
  component: AccountRoute,
})

const TIER_ICONS: Record<AccountTier, LucideIcon> = {
  w1: UserRound,
  w2: Heart,
  w3: MessageSquare,
  w4: PenSquare,
  w5: UserCog,
}

const TIER_TONES: Record<AccountTier, string> = {
  w1: 'bg-skyblock/60',
  w2: 'bg-peachblock/60',
  w3: 'bg-mintblock/60',
  w4: 'bg-butter/60',
  w5: 'bg-lilacblock/60',
}

const TIER_DESCRIPTIONS: Record<AccountTier, { mk: string; en: string }> = {
  w1: {
    mk: 'Најава, регистрација и безбедна серверска сесија.',
    en: 'Sign-in, registration and a secure server-side session.',
  },
  w2: {
    mk: 'Зачувани огласи и пребарувања синхронизирани меѓу уреди.',
    en: 'Saved ads and saved searches synced across devices.',
  },
  w3: {
    mk: 'Внатрешни пораки за огласите, испратени и примени.',
    en: 'In-app messages about listings, sent and received.',
  },
  w4: {
    mk: 'Преглед, уредување, објавување и бришење на сопствени огласи.',
    en: 'Review, edit, post and delete your own ads.',
  },
  w5: {
    mk: 'Профил, податоци за контакт и поставки на сметката.',
    en: 'Profile, contact details and account settings.',
  },
}

const OFFICIAL_LINK_ICONS: Record<OfficialAccountLink['id'], LucideIcon> = {
  login: LogIn,
  register: UserPlus,
  forgotPassword: KeyRound,
  postAd: Megaphone,
  myAds: FileText,
  messages: Inbox,
  site: ExternalLink,
}

const WORKS_NOW = [
  {
    key: 'search',
    mk: 'Пребарување и преглед на огласи',
    en: 'Search and browse listings',
    detailMk: 'Целата понуда на Reklama5 преку едно чисто поле за пребарување.',
    detailEn: 'The full Reklama5 offer through one clean search field.',
    icon: Search,
    tone: 'bg-skyblock/60',
  },
  {
    key: 'filters',
    mk: 'Филтри по категорија, цена и локација',
    en: 'Filters by category, price and location',
    detailMk: 'Четири нивоа категории, опсези и спецификации по категорија.',
    detailEn: 'Four category levels, ranges and per-category specifications.',
    icon: SlidersHorizontal,
    tone: 'bg-mintblock/60',
  },
  {
    key: 'views',
    mk: 'Редови со галерија и решеткаст преглед',
    en: 'Gallery rows and grid view',
    detailMk: 'Избери редови или решетка — изгледот се памети на уредот.',
    detailEn: 'Pick rows or grid — the choice is remembered on this device.',
    icon: LayoutList,
    tone: 'bg-lilacblock/60',
  },
  {
    key: 'saved',
    mk: 'Зачувани огласи, споредба и колекции',
    en: 'Saved ads, compare and collections',
    detailMk: 'Остануваат само на овој уред, без сметка и без сервер.',
    detailEn: 'Stay on this device only, with no account and no server.',
    icon: BookmarkCheck,
    tone: 'bg-peachblock/60',
  },
  {
    key: 'agents',
    mk: 'Агентски алатки за пребарување',
    en: 'Agent tools for search',
    detailMk: 'Структурирани алатки за асистенти, каде што се достапни.',
    detailEn: 'Structured tools for assistants, where available.',
    icon: Bot,
    tone: 'bg-butter/60',
  },
] as const

function AccountRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const mk = locale === 'mk'

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <section className="border-ink bg-surface shadow-card relative overflow-hidden rounded-[28px] border-2 p-6 sm:p-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[-30%] right-[-10%] size-[340px] rounded-full opacity-70 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[-40%] left-[35%] size-[260px] rounded-full opacity-50 [background:radial-gradient(circle_at_center,var(--color-butter)_0%,transparent_70%)]"
        />
        <div className="relative max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <span className="border-ink bg-butter shadow-tag grid size-12 -rotate-2 place-items-center rounded-2xl border-2">
              <UserRound aria-hidden="true" className="size-6" />
            </span>
            <span className="border-ink/15 bg-canvas text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase">
              <ShieldCheck aria-hidden="true" className="text-cobalt size-4" />
              {mk ? 'Сметка и огласување' : 'Account and posting'}
            </span>
          </div>
          <h1 className="font-display mt-5 text-[clamp(2rem,4.8vw,3.6rem)] leading-[1.04] font-extrabold tracking-[-0.05em] text-balance">
            {mk ? 'Профил и објавување огласи' : 'Account and posting'}
          </h1>
          <p className="text-muted mt-4 max-w-[62ch] text-base leading-relaxed sm:text-lg">
            {mk
              ? 'Пребарувањето, зачуваните огласи, споредбата и филтрите работат без сметка. Најавата, синхронизацијата, пораките и објавувањето бараат потврден протокол од Reklama5 што сè уште не е снимен — затоа те носиме на официјалниот сајт и не бараме лозинка овде.'
              : 'Browsing, saved ads, compare and filters all work without an account. Sign-in, sync, messaging and posting need a verified Reklama5 protocol that has not been captured yet — so we point you to the official site and never ask for a password here.'}
          </p>
        </div>
      </section>

      <section
        aria-labelledby="account-gate-heading"
        className="border-ink bg-peachblock/70 relative mt-6 overflow-hidden rounded-[24px] border-2 p-5 sm:p-7"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
          <span className="border-ink bg-butter grid size-11 shrink-0 place-items-center rounded-2xl border-2">
            <AlertTriangle aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <h2
              id="account-gate-heading"
              className="font-display text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl"
            >
              {mk
                ? 'Пристапот до сметка моментално не е достапен овде'
                : 'Account access is not available here yet'}
            </h2>
            <p className="text-ink/80 mt-2 max-w-[68ch] text-sm leading-relaxed sm:text-base">
              {mk
                ? 'Протоколот на Reklama5 за најава и за запишување (токени, формат на барања, грешки) не е снимен и потврден со тест-сметка. Без тоа не отвораме најава, пораки ниту објавување на reklama55.'
                : 'The Reklama5 protocol for sign-in and writes (tokens, request shapes, errors) has not been captured and verified with a test account. Without it, sign-in, messaging and posting stay closed on reklama55.'}
            </p>
            <p className="border-ink bg-surface mt-4 inline-flex max-w-full items-start gap-2 rounded-2xl border-2 px-3.5 py-2.5 text-sm font-bold">
              <LockKeyhole aria-hidden="true" className="text-danger mt-0.5 size-4 shrink-0" />
              <span>
                {mk
                  ? 'Не внесувај лозинка на reklama55. Не собираме податоци за најава.'
                  : 'Do not enter your password on reklama55. We do not collect sign-in data.'}
              </span>
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="account-works-heading" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
              {mk ? 'Без сметка' : 'No account needed'}
            </p>
            <h2
              id="account-works-heading"
              className="font-display mt-2 text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl"
            >
              {mk ? 'Што работи овде сега' : 'What works here now'}
            </h2>
          </div>
          <span className="border-success/30 bg-mintblock/60 text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold">
            <CheckCircle2 aria-hidden="true" className="text-success size-4" />
            {mk ? 'Достапно веднаш' : 'Available now'}
          </span>
        </div>

        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {WORKS_NOW.map((item) => {
            const Icon = item.icon
            return (
              <li
                key={item.key}
                className="border-ink/10 bg-surface shadow-card flex flex-col rounded-[22px] border p-5"
              >
                <span
                  className={cn(
                    'text-ink grid size-11 place-items-center rounded-2xl border border-ink/10',
                    item.tone,
                  )}
                >
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <h3 className="mt-4 text-base leading-snug font-extrabold tracking-[-0.02em]">
                  {mk ? item.mk : item.en}
                </h3>
                <p className="text-muted mt-1.5 text-sm leading-relaxed">
                  {mk ? item.detailMk : item.detailEn}
                </p>
              </li>
            )
          })}
        </ul>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            to="/$locale/search"
            params={{ locale }}
            className="border-ink bg-ink text-surface inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-transform hover:-translate-y-0.5"
          >
            <Search aria-hidden="true" className="size-4" />
            {mk ? 'Отвори огласи' : 'Browse listings'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <a
            href={`/${locale}/saved`}
            className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
          >
            <BookmarkCheck aria-hidden="true" className="size-4" />
            {mk ? 'Зачувани на уредов' : 'Saved on this device'}
          </a>
        </div>
      </section>

      <section aria-labelledby="account-tiers-heading" className="mt-12">
        <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
          {mk ? 'План' : 'Roadmap'}
        </p>
        <h2
          id="account-tiers-heading"
          className="font-display mt-2 text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl"
        >
          {mk ? 'Што доаѓа со сметка' : 'What an account will bring'}
        </h2>
        <p className="text-muted mt-2 max-w-[64ch] text-sm leading-relaxed sm:text-base">
          {mk
            ? 'Секое ниво се отвора само откако ќе го снимиме и потврдиме соодветниот протокол на Reklama5. Дотогаш остануваат планирани.'
            : 'Each tier opens only after we capture and verify the matching Reklama5 protocol. Until then they stay planned.'}
        </p>

        <ol className="mt-5 space-y-3">
          {ACCOUNT_CAPABILITIES.map((capability) => {
            const Icon = TIER_ICONS[capability.tier]
            const description = TIER_DESCRIPTIONS[capability.tier]
            return (
              <li
                key={capability.tier}
                className="border-ink/10 bg-surface flex flex-col gap-3 rounded-[22px] border p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5"
              >
                <span
                  className={cn(
                    'text-ink grid size-11 shrink-0 place-items-center rounded-2xl border border-ink/10',
                    TIER_TONES[capability.tier],
                  )}
                >
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border-ink/15 bg-canvas rounded-full border px-2 py-0.5 text-[11px] font-extrabold tracking-[0.08em] uppercase">
                      {capability.tier.toUpperCase()}
                    </span>
                    <h3 className="text-base leading-snug font-extrabold tracking-[-0.02em]">
                      {mk ? capability.label : capability.labelEn}
                    </h3>
                  </div>
                  <p className="text-muted mt-1 text-sm leading-relaxed">
                    {mk ? description.mk : description.en}
                  </p>
                  {!capability.available && (
                    <p className="text-muted/80 mt-1 text-xs font-semibold">
                      {mk ? 'Причина: ' : 'Reason: '}
                      {capability.reason}
                    </p>
                  )}
                </div>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3 py-1 text-xs font-bold sm:self-center',
                    capability.available
                      ? 'border-success/30 bg-mintblock/70 text-ink'
                      : 'border-ink/15 bg-canvas text-ink/75',
                  )}
                >
                  {capability.available ? (
                    <>
                      <BadgeCheck aria-hidden="true" className="text-success size-4" />
                      {mk ? 'Достапно' : 'Available'}
                    </>
                  ) : (
                    <>
                      <Clock aria-hidden="true" className="size-4" />
                      {mk ? 'Наскоро' : 'Planned'}
                    </>
                  )}
                </span>
              </li>
            )
          })}
        </ol>
      </section>

      <section
        aria-labelledby="account-official-heading"
        className="border-ink bg-skyblock/55 mt-12 rounded-[26px] border-2 p-5 sm:p-7"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
          <span className="border-ink bg-surface grid size-11 shrink-0 place-items-center rounded-2xl border-2">
            <ExternalLink aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="account-official-heading"
              className="font-display text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl"
            >
              {mk ? 'Што можеш на официјалниот Reklama5' : 'What you can do on official Reklama5'}
            </h2>
            <p className="text-ink/80 mt-2 max-w-[66ch] text-sm leading-relaxed sm:text-base">
              {mk
                ? 'Најавата, регистрацијата, објавувањето и пораките се достапни на официјалниот сајт. Врските отвораат нов таб и водат надвор од reklama55.'
                : 'Sign-in, registration, posting and messages are available on the official site. These links open a new tab and leave reklama55.'}
            </p>

            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {OFFICIAL_ACCOUNT_LINKS.map((link) => {
                const Icon = OFFICIAL_LINK_ICONS[link.id]
                const isPrimary = link.id === 'login' || link.id === 'register'
                return (
                  <li key={link.id}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className={cn(
                        'group flex h-full items-center gap-3 rounded-2xl border-2 border-ink px-4 py-3 text-sm font-bold transition-[transform,border-color,background-color] hover:-translate-y-0.5',
                        isPrimary
                          ? 'bg-ink text-surface hover:bg-cobalt hover:border-cobalt'
                          : 'bg-surface text-ink hover:bg-butter',
                      )}
                    >
                      <Icon aria-hidden="true" className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1">{mk ? link.label : link.labelEn}</span>
                      <ExternalLink
                        aria-hidden="true"
                        className="size-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5"
                      />
                    </a>
                  </li>
                )
              })}
            </ul>
            <p className="text-ink/70 mt-4 text-xs font-semibold">
              {mk
                ? 'Сите врски водат на reklama5.mk (официјален сајт).'
                : 'All links lead to reklama5.mk (official site).'}
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="account-security-heading"
        className="border-ink/10 bg-surface shadow-card mt-6 rounded-[26px] border p-5 sm:p-7"
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="border-ink/10 bg-lilacblock/60 grid size-11 place-items-center rounded-2xl border">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </span>
          <h2
            id="account-security-heading"
            className="font-display text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl"
          >
            {mk ? 'Безбедност и приватност' : 'Security and privacy'}
          </h2>
        </div>
        <ul className="mt-5 grid gap-4 sm:grid-cols-3">
          <li className="border-ink/10 bg-canvas/60 rounded-2xl border p-4">
            <LockKeyhole aria-hidden="true" className="text-cobalt size-5" />
            <h3 className="mt-3 text-sm font-extrabold">
              {mk ? 'Никакви лозинки овде' : 'No passwords here'}
            </h3>
            <p className="text-muted mt-1 text-sm leading-relaxed">
              {mk
                ? 'reklama55 не собира, не праќа и не чува лозинки или токени за најава.'
                : 'reklama55 does not collect, send or store sign-in passwords or tokens.'}
            </p>
          </li>
          <li className="border-ink/10 bg-canvas/60 rounded-2xl border p-4">
            <Server aria-hidden="true" className="text-cobalt size-5" />
            <h3 className="mt-3 text-sm font-extrabold">
              {mk ? 'Сесија само на сервер' : 'Server-only session'}
            </h3>
            <p className="text-muted mt-1 text-sm leading-relaxed">
              {mk
                ? 'Кога сметките ќе бидат овозможени, сесијата ќе живее на серверот како шифрирана cookie — никогаш во localStorage.'
                : 'When accounts are enabled, the session will live on the server as an encrypted cookie — never in localStorage.'}
            </p>
          </li>
          <li className="border-ink/10 bg-canvas/60 rounded-2xl border p-4">
            <Database aria-hidden="true" className="text-cobalt size-5" />
            <h3 className="mt-3 text-sm font-extrabold">
              {mk ? 'Зачуваното е твое' : 'Your saves stay yours'}
            </h3>
            <p className="text-muted mt-1 text-sm leading-relaxed">
              {mk
                ? 'Зачуваните огласи, споредби и колекции остануваат во овој прегледувач.'
                : 'Saved ads, comparisons and collections stay in this browser.'}
            </p>
          </li>
        </ul>
        <div className="text-muted mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <Scale aria-hidden="true" className="size-4" />
            {mk ? 'Фер податоци од Reklama5' : 'Fair data from Reklama5'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Images aria-hidden="true" className="size-4" />
            {mk ? 'Без следење на најава' : 'No sign-in tracking'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Settings aria-hidden="true" className="size-4" />
            {mk ? 'Отворени поставки кога ќе има сметка' : 'Settings once accounts exist'}
          </span>
        </div>
      </section>
    </div>
  )
}
