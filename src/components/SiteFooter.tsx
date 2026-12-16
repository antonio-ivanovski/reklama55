import { Link } from '@tanstack/react-router'
import {
  Bookmark,
  Bot,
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
  'text-ink/80 hover:text-cobalt inline-flex w-fit items-center gap-2 font-medium'

export function SiteFooter({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'

  return (
    <footer className="border-line bg-surface/60 mt-20 border-t">
      <div className="mx-auto grid w-full max-w-[1320px] gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_0.9fr] lg:px-8">
        <div className="flex flex-col gap-3">
          <BrandMark locale={locale} className="[&>svg]:text-ink w-fit" />
          <p className="border-ink/30 w-fit border-t-2 border-dashed pt-2 text-sm font-bold">
            {mk ? 'Се бара. Се наоѓа.' : 'Wanted. Found.'}
          </p>
          <p className="text-muted flex max-w-md items-start gap-2 text-sm leading-relaxed">
            <Database aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{t(locale, 'footer.data')}</span>
          </p>
        </div>

        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
            <Compass aria-hidden="true" className="size-3.5 shrink-0" />
            {mk ? 'Брзи врски' : 'Quick links'}
          </p>
          <Link to="/$locale/search" params={{ locale }} className={footerLinkClass}>
            <Search aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'nav.search')}
          </Link>
          <Link to="/$locale/saved" params={{ locale }} search={{}} className={footerLinkClass}>
            <Bookmark aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'nav.saved')}
          </Link>
          <Link to="/$locale/compare" params={{ locale }} search={{}} className={footerLinkClass}>
            <GitCompareArrows aria-hidden="true" className="text-muted size-4 shrink-0" />
            {mk ? 'Спореди' : 'Compare'}
          </Link>
          <Link to="/$locale/agent" params={{ locale }} className={footerLinkClass}>
            <Bot aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'nav.agent')}
          </Link>
          <Link to="/$locale/account" params={{ locale }} className={footerLinkClass}>
            <UserRound aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'nav.account')}
          </Link>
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

        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
            <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
            {t(locale, 'category.browse')}
          </p>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 1 }}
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
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 157 }}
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
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 558 }}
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
        </div>

        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase">
            <Languages aria-hidden="true" className="size-3.5 shrink-0" />
            {t(locale, 'footer.language')}
          </p>
          <Link to="/$locale" params={{ locale: 'mk' }} lang="mk" className={footerLinkClass}>
            <Globe2 aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'footer.mk')}
          </Link>
          <Link to="/$locale" params={{ locale: 'en' }} lang="en" className={footerLinkClass}>
            <Globe2 aria-hidden="true" className="text-muted size-4 shrink-0" />
            {t(locale, 'footer.en')}
          </Link>
        </div>
      </div>
      <div className="border-line/70 border-t">
        <div className="text-muted mx-auto flex w-full max-w-[1320px] flex-col gap-1 px-4 py-4 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p className="inline-flex items-center gap-1.5">
            <BrandGlyph className="w-6" />© 2026 reklama55
          </p>
          <p className="inline-flex items-center gap-1.5">
            <Database aria-hidden="true" className="size-3.5 shrink-0" />
            {t(locale, 'home.trust.source')}
          </p>
        </div>
      </div>
    </footer>
  )
}
