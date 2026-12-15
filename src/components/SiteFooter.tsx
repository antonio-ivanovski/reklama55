import { Link } from '@tanstack/react-router'

import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

export function SiteFooter({ locale }: { locale: Locale }) {
  return (
    <footer className="border-line bg-surface/60 mt-20 border-t">
      <div className="mx-auto grid w-full max-w-[1320px] gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div className="flex flex-col gap-3">
          <p className="font-display text-lg font-extrabold tracking-[-0.03em]">
            reklama<span className="text-cobalt">55</span>
          </p>
          <p className="text-muted max-w-md text-sm leading-relaxed">{t(locale, 'footer.data')}</p>
        </div>

        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
            {t(locale, 'category.browse')}
          </p>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 1 }}
            className="text-ink/80 hover:text-cobalt w-fit font-medium"
          >
            {locale === 'mk' ? 'Моторни возила' : 'Vehicles'}
          </Link>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 157 }}
            className="text-ink/80 hover:text-cobalt w-fit font-medium"
          >
            {locale === 'mk' ? 'Недвижности' : 'Property'}
          </Link>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={{ cat: 558 }}
            className="text-ink/80 hover:text-cobalt w-fit font-medium"
          >
            {locale === 'mk' ? 'Мобилни телефони' : 'Phones'}
          </Link>
        </div>

        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
            {t(locale, 'footer.language')}
          </p>
          <Link
            to="/$locale"
            params={{ locale: 'mk' }}
            lang="mk"
            className="text-ink/80 hover:text-cobalt w-fit font-medium"
          >
            {t(locale, 'footer.mk')}
          </Link>
          <Link
            to="/$locale"
            params={{ locale: 'en' }}
            lang="en"
            className="text-ink/80 hover:text-cobalt w-fit font-medium"
          >
            {t(locale, 'footer.en')}
          </Link>
        </div>
      </div>
      <div className="border-line/70 border-t">
        <div className="text-muted mx-auto flex w-full max-w-[1320px] flex-col gap-1 px-4 py-4 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <p>© 2026 reklama55</p>
          <p>{t(locale, 'home.trust.source')}</p>
        </div>
      </div>
    </footer>
  )
}
