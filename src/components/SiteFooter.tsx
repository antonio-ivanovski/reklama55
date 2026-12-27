import { Link } from '@tanstack/react-router'
import {
  Bookmark,
  Bot,
  ChartLine,
  Compass,
  Database,
  FileText,
  GitCompareArrows,
  Globe2,
  Languages,
  LayoutGrid,
  Search,
  UserRound,
} from 'lucide-react'

import { BrandLogo } from '#/components/BrandLogo'
import { BrandGlyph, BrandMark } from '#/components/BrandMark'
import { CategoryVisual } from '#/components/CategoryVisual'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

const footerLinkClass =
  'text-ink/80 hover:text-cobalt inline-flex w-fit items-center gap-2 text-sm font-medium transition-colors'

export function SiteFooter({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'

  return (
    <footer className="border-line bg-surface mt-20 border-t max-lg:[body:has([data-mobile-tabbar])_&]:pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-[1320px] px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
          <div className="flex flex-col gap-3">
            <BrandMark locale={locale} className="[&>svg]:text-ink w-fit" />
            <p className="border-ink/30 w-fit border-t-2 border-dashed pt-2 text-sm font-bold">
              {mk ? 'Се бара. Се наоѓа.' : 'Wanted. Found.'}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
              <Link to="/$locale/notice" params={{ locale }} className={footerLinkClass}>
                <FileText aria-hidden="true" className="text-muted size-4 shrink-0" />
                {t(locale, 'footer.notice')}
              </Link>
              <a
                href="https://github.com/antonio-ivanovski/reklama55"
                target="_blank"
                rel="noopener noreferrer"
                className={footerLinkClass}
              >
                <BrandLogo name="GitHub" size="xs" className="text-muted shrink-0" />
                {t(locale, 'footer.source')}
              </a>
            </div>
          </div>

          <nav aria-label={mk ? 'Брзи врски' : 'Quick links'} className="flex flex-col gap-2.5">
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
              <Compass aria-hidden="true" className="size-3.5 shrink-0" />
              {mk ? 'Брзи врски' : 'Quick links'}
            </p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
              <li>
                <Link to="/$locale/search" params={{ locale }} className={footerLinkClass}>
                  <Search aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {t(locale, 'nav.search')}
                </Link>
              </li>
              <li>
                <Link to="/$locale/browse" params={{ locale }} className={footerLinkClass}>
                  <LayoutGrid aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {t(locale, 'category.browse')}
                </Link>
              </li>
              <li>
                <Link
                  to="/$locale/saved"
                  params={{ locale }}
                  search={{}}
                  className={footerLinkClass}
                >
                  <Bookmark aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {t(locale, 'nav.saved')}
                </Link>
              </li>
              <li>
                <Link
                  to="/$locale/compare"
                  params={{ locale }}
                  search={{}}
                  className={footerLinkClass}
                >
                  <GitCompareArrows aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {mk ? 'Спореди' : 'Compare'}
                </Link>
              </li>
              <li>
                <Link to="/$locale/agent" params={{ locale }} className={footerLinkClass}>
                  <Bot aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {t(locale, 'nav.agent')}
                </Link>
              </li>
              <li>
                <Link to="/$locale/account" params={{ locale }} className={footerLinkClass}>
                  <UserRound aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {t(locale, 'nav.account')}
                </Link>
              </li>
              <li>
                <Link to="/$locale/prices" params={{ locale }} className={footerLinkClass}>
                  <ChartLine aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {mk ? 'Ценовни водичи' : 'Price guides'}
                </Link>
              </li>
            </ul>
          </nav>

          <div className="flex flex-col gap-2.5 text-sm">
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
              <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'category.browse')}
            </p>
            <ul className="flex flex-col gap-2">
              <li>
                <Link
                  to="/$locale/c/$slug"
                  params={{ locale, slug: 'vozila' }}
                  className={footerLinkClass}
                >
                  <CategoryVisual
                    categoryId={1}
                    title={mk ? 'Моторни возила' : 'Vehicles'}
                    size="2xs"
                    className="shrink-0"
                  />
                  {mk ? 'Моторни возила' : 'Vehicles'}
                </Link>
              </li>
              <li>
                <Link
                  to="/$locale/c/$slug"
                  params={{ locale, slug: 'nedviznini' }}
                  className={footerLinkClass}
                >
                  <CategoryVisual
                    categoryId={157}
                    title={mk ? 'Недвижности' : 'Property'}
                    size="2xs"
                    className="shrink-0"
                  />
                  {mk ? 'Недвижности' : 'Property'}
                </Link>
              </li>
              <li>
                <Link
                  to="/$locale/c/$slug"
                  params={{ locale, slug: 'telefoni' }}
                  className={footerLinkClass}
                >
                  <CategoryVisual
                    categoryId={558}
                    title={mk ? 'Мобилни телефони' : 'Phones'}
                    size="2xs"
                    className="shrink-0"
                  />
                  {mk ? 'Мобилни телефони' : 'Phones'}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-line mt-8 flex flex-col gap-4 border-t pt-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <p className="text-muted inline-flex items-center gap-1.5 text-xs">
              <BrandGlyph className="w-6" />© 2026 reklama55
            </p>
            <nav
              aria-label={t(locale, 'footer.language')}
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              <span
                aria-hidden="true"
                className="text-muted inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] uppercase"
              >
                <Languages className="size-3.5 shrink-0" />
                {t(locale, 'footer.language')}
              </span>
              <Link to="/$locale" params={{ locale: 'mk' }} lang="mk" className={footerLinkClass}>
                <Globe2 aria-hidden="true" className="text-muted size-4 shrink-0" />
                {t(locale, 'footer.mk')}
              </Link>
              <Link to="/$locale" params={{ locale: 'en' }} lang="en" className={footerLinkClass}>
                <Globe2 aria-hidden="true" className="text-muted size-4 shrink-0" />
                {t(locale, 'footer.en')}
              </Link>
            </nav>
          </div>
          <details className="text-muted max-w-3xl text-xs leading-relaxed">
            <summary className="hover:text-ink cursor-pointer">
              <Database aria-hidden="true" className="mx-1 inline size-3.5" />
              {t(locale, 'home.trust.source')}
            </summary>
            <p className="mt-2">{t(locale, 'footer.data')}</p>
          </details>
        </div>
      </div>
    </footer>
  )
}
