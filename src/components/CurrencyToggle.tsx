import { ArrowLeftRight } from 'lucide-react'

import { cn } from '#/lib/cn'
import type { DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { setDisplayCurrency } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

const OPTIONS: readonly { value: DisplayCurrency; label: string }[] = [
  { value: 'EUR', label: '€' },
  { value: 'MKD', label: 'MKD' },
]

export function CurrencyToggle({ locale, className }: { locale: Locale; className?: string }) {
  const store = useLocalStore()
  const mk = locale === 'mk'
  const active = store.displayCurrency ?? 'EUR'
  const title = mk
    ? 'Прикажани цени: EUR · MKD се конвертираат по 61,5'
    : 'Display prices: EUR · MKD converted at 61.5'
  const eurLabel = mk ? 'Прикажи цени во евра' : 'Show prices in euros'
  const mkdLabel = mk ? 'Прикажи цени во денари' : 'Show prices in Macedonian denars'

  return (
    <fieldset
      aria-label={title}
      title={title}
      className={cn(
        'border-line bg-surface m-0 inline-flex h-9 shrink-0 items-center rounded-full border p-0.5',
        className,
      )}
    >
      <legend className="sr-only">{title}</legend>
      <ArrowLeftRight
        aria-hidden="true"
        className="text-muted mr-1 ml-1.5 size-3.5 shrink-0 sm:ml-2"
      />
      {OPTIONS.map((option) => {
        const isActive = active === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            aria-label={option.value === 'EUR' ? eurLabel : mkdLabel}
            disabled={!store.hydrated}
            onClick={() => {
              if (store.hydrated) setDisplayCurrency(option.value)
            }}
            className={cn(
              'inline-flex h-8 items-center justify-center rounded-full px-2.5 text-xs font-extrabold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
              isActive ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </fieldset>
  )
}
