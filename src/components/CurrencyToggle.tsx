import { Check } from 'lucide-react'

import { cn } from '#/lib/cn'
import { EUR_TO_MKD, type DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { setDisplayCurrency } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

const OPTIONS: readonly { value: DisplayCurrency; label: string }[] = [
  { value: 'EUR', label: '€ EUR' },
  { value: 'MKD', label: 'ден MKD' },
]

export function CurrencyToggle({ locale }: { locale: Locale }) {
  const store = useLocalStore()
  const mk = locale === 'mk'
  const active = store.displayCurrency ?? 'EUR'
  const rate = mk ? String(EUR_TO_MKD).replace('.', ',') : String(EUR_TO_MKD)
  const eurLabel = mk ? 'Прикажи цени во евра' : 'Show prices in euros'
  const mkdLabel = mk ? 'Прикажи цени во денари' : 'Show prices in Macedonian denars'

  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{mk ? 'Приказ на цени' : 'Price display'}</legend>
      <div className="border-line bg-surface grid grid-cols-2 gap-1 rounded-xl border p-1">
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
                'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-extrabold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                isActive
                  ? 'border-ink text-ink'
                  : 'text-muted hover:border-line hover:text-ink border-transparent',
                isActive && (option.value === 'MKD' ? 'bg-mintblock' : 'bg-butter'),
              )}
            >
              {isActive && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
              {option.label}
            </button>
          )
        })}
      </div>
      <p className="text-muted mt-1.5 text-center text-xs tabular-nums">
        {mk ? `1 € = ${rate} ден` : `€1 = ${rate} MKD`}
      </p>
    </fieldset>
  )
}
