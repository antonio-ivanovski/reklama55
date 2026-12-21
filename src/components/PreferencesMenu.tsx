/* oxlint-disable jsx-a11y/prefer-tag-over-role -- utilities popover is a custom non-modal dialog */
import { Link } from '@tanstack/react-router'
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { CurrencyToggle } from '#/components/CurrencyToggle'
import { PwaInstallMenu, type PwaInstallOffer } from '#/components/PwaInstallMenu'
import { openAssistant } from '#/features/agent/agent-launcher'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'

const COPY: Record<
  Locale,
  {
    trigger: string
    title: string
    compare: string
    assistant: string
    language: string
    prices: string
    mk: string
    en: string
  }
> = {
  mk: {
    trigger: 'Алатки',
    title: 'Алатки и приказ',
    compare: 'Спореди',
    assistant: t('mk', 'nav.agent'),
    language: 'Јазик',
    prices: 'Приказ на цени',
    mk: 'Македонски (МК)',
    en: 'English (EN)',
  },
  en: {
    trigger: 'Utilities',
    title: 'Utilities and display',
    compare: 'Compare',
    assistant: t('en', 'nav.agent'),
    language: 'Language',
    prices: 'Price display',
    mk: 'Македонски (МК)',
    en: 'English (EN)',
  },
}

export function switchLocaleHref(pathname: string, searchStr: string, next: Locale): string {
  const base = /^\/(mk|en)(?=\/|$)/.test(pathname)
    ? pathname.replace(/^\/(mk|en)(?=\/|$)/, `/${next}`)
    : `/${next}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
  return `${base}${searchStr}`
}

function isPathActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

interface UtilityItem {
  to: '/$locale/compare' | '/$locale/agent'
  href: (locale: Locale) => string
  label: (locale: Locale) => string
  icon: LucideIcon
}

const UTILITY_ITEMS: readonly UtilityItem[] = [
  {
    to: '/$locale/compare',
    href: (locale) => `/${locale}/compare`,
    label: (locale) => COPY[locale].compare,
    icon: GitCompareArrows,
  },
  {
    to: '/$locale/agent',
    href: (locale) => `/${locale}/agent`,
    label: (locale) => COPY[locale].assistant,
    icon: Bot,
  },
]

export function UtilityLinks({
  locale,
  pathname,
  onNavigate,
  className,
}: {
  locale: Locale
  pathname: string
  onNavigate?: () => void
  className?: string
}) {
  return (
    <div className={cn('grid gap-1', className)}>
      {UTILITY_ITEMS.map((item) => {
        const Icon = item.icon
        const active = isPathActive(pathname, item.href(locale))
        return (
          <Link
            key={item.to}
            to={item.to}
            params={{ locale }}
            aria-current={active ? 'page' : undefined}
            onClick={(event) => {
              if (
                item.to === '/$locale/agent' &&
                event.button === 0 &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey &&
                openAssistant()
              )
                event.preventDefault()
              onNavigate?.()
            }}
            className={cn(
              'flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm font-bold transition-colors',
              active ? 'bg-canvas text-ink' : 'text-ink/80 hover:bg-canvas hover:text-ink',
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn('size-4 shrink-0', active ? 'text-cobalt' : 'text-muted')}
            />
            <span className="min-w-0 flex-1 truncate">{item.label(locale)}</span>
            <ChevronRight
              aria-hidden="true"
              className={cn('size-4 shrink-0', active ? 'text-cobalt' : 'text-muted')}
            />
          </Link>
        )
      })}
    </div>
  )
}

interface PreferencesPanelProps {
  locale: Locale
  pathname: string
  searchStr: string
  install?: PwaInstallOffer
  className?: string
}

/** Shared language, display-currency and install controls used inside shell menus. */
export function PreferencesPanel({
  locale,
  pathname,
  searchStr,
  install,
  className,
}: PreferencesPanelProps) {
  const copy = COPY[locale]
  const options: readonly { value: Locale; label: string }[] = [
    { value: 'mk', label: copy.mk },
    { value: 'en', label: copy.en },
  ]
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div>
        <p className="text-muted mb-1.5 text-[11px] font-bold tracking-[0.1em] uppercase">
          {copy.language}
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {options.map((option) => {
            const active = option.value === locale
            return (
              <a
                key={option.value}
                href={switchLocaleHref(pathname, searchStr, option.value)}
                hrefLang={option.value}
                lang={option.value}
                aria-label={option.label}
                aria-current={active ? 'true' : undefined}
                className={cn(
                  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition-colors',
                  active
                    ? 'border-cobalt/30 bg-cobalt/5 text-cobalt'
                    : 'border-line bg-surface text-ink hover:border-ink',
                )}
              >
                {active && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                {option.value === 'mk' ? 'Македонски' : 'English'}
              </a>
            )
          })}
        </div>
      </div>
      <div>
        <p className="text-muted mb-1.5 text-[11px] font-bold tracking-[0.1em] uppercase">
          {copy.prices}
        </p>
        <CurrencyToggle locale={locale} />
      </div>
      {install && <PwaInstallMenu locale={locale} offer={install} />}
    </div>
  )
}

export function PreferencesMenu({
  locale,
  pathname,
  searchStr,
  install,
  className,
}: {
  locale: Locale
  pathname: string
  searchStr: string
  install?: PwaInstallOffer
  className?: string
}) {
  const [openPathname, setOpenPathname] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelId = useId()
  const copy = COPY[locale]

  if (openPathname !== null && openPathname !== pathname) {
    setOpenPathname(null)
  }
  const open = openPathname === pathname

  useEffect(() => {
    if (!open) return undefined
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpenPathname(null)
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpenPathname(null)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={copy.trigger}
        title={copy.trigger}
        onClick={() => setOpenPathname((current) => (current === pathname ? null : pathname))}
        className={cn(
          'border-line bg-surface text-ink hover:border-ink focus-visible:outline-offset-2 inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition-colors',
          open && 'border-ink',
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="text-muted size-4 shrink-0" />
        <span>{copy.trigger}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn('text-muted size-3.5 shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={copy.title}
          className="border-line bg-surface shadow-lift rounded-card absolute top-full right-0 z-50 mt-2 w-72 border p-2"
        >
          <UtilityLinks
            locale={locale}
            pathname={pathname}
            onNavigate={() => setOpenPathname(null)}
          />
          <div className="border-line mt-2 border-t p-1.5 pt-3">
            <PreferencesPanel
              locale={locale}
              pathname={pathname}
              searchStr={searchStr}
              install={install}
            />
          </div>
        </div>
      )}
    </div>
  )
}
