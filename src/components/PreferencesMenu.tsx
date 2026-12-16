/* oxlint-disable jsx-a11y/prefer-tag-over-role -- preferences popover is a custom non-modal dialog */
import { Check, ChevronDown, Globe2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { CurrencyToggle } from '#/components/CurrencyToggle'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

const COPY: Record<
  Locale,
  {
    trigger: string
    title: string
    language: string
    prices: string
    mk: string
    en: string
    close: string
  }
> = {
  mk: {
    trigger: 'Јазик и цени',
    title: 'Јазик и приказ на цени',
    language: 'Јазик',
    prices: 'Приказ на цени',
    mk: 'Македонски (МК)',
    en: 'English (EN)',
    close: 'Затвори',
  },
  en: {
    trigger: 'Language and prices',
    title: 'Language and price display',
    language: 'Language',
    prices: 'Price display',
    mk: 'Македонски (МК)',
    en: 'English (EN)',
    close: 'Close',
  },
}

export function switchLocaleHref(pathname: string, searchStr: string, next: Locale): string {
  const base = /^\/(mk|en)(?=\/|$)/.test(pathname)
    ? pathname.replace(/^\/(mk|en)(?=\/|$)/, `/${next}`)
    : `/${next}${pathname.startsWith('/') ? pathname : `/${pathname}`}`
  return `${base}${searchStr}`
}

interface PreferencesPanelProps {
  locale: Locale
  pathname: string
  searchStr: string
  className?: string
}

/** Shared language + display-currency controls used in the desktop popover and mobile menu. */
export function PreferencesPanel({
  locale,
  pathname,
  searchStr,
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
                    ? 'border-ink bg-ink text-surface'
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
        <CurrencyToggle locale={locale} className="h-9 w-full justify-between" />
      </div>
    </div>
  )
}

export function PreferencesMenu({
  locale,
  pathname,
  searchStr,
  className,
}: {
  locale: Locale
  pathname: string
  searchStr: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const panelId = useId()
  const copy = COPY[locale]

  useEffect(() => {
    if (!open) return undefined
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const shortLocale = locale === 'mk' ? 'MK' : 'EN'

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
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'border-line bg-surface text-ink hover:border-ink focus-visible:outline-offset-2 inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors',
          open && 'border-ink',
        )}
      >
        <Globe2 aria-hidden="true" className="text-muted size-4 shrink-0" />
        <span className="tabular-nums">{shortLocale}</span>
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
          className="border-ink/15 bg-surface shadow-lift absolute top-full right-0 z-50 mt-2 w-64 rounded-2xl border p-3.5"
        >
          <PreferencesPanel locale={locale} pathname={pathname} searchStr={searchStr} />
        </div>
      )}
    </div>
  )
}
