import type { KeyboardEventHandler } from 'react'

import { SubjectVisual } from '#/components/SubjectVisual'
import type { Locale } from '#/lib/domain'
import type { FilterDraftValues } from '#/lib/filters'

type Bounds = Pick<FilterDraftValues, 'priceFrom' | 'priceTo'>

export function PriceRangeField({
  locale,
  draft,
  onChange,
  onKeyDown,
}: {
  locale: Locale
  draft: Bounds
  onChange: (field: keyof Bounds, value: string) => void
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>
}) {
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0">
      <legend className="text-ink mb-1.5 inline-flex items-center gap-2 text-[13px] font-bold">
        <SubjectVisual slug="price" size="2xs" className="shrink-0" />
        {locale === 'mk' ? 'Цена (€)' : 'Price (€)'}
      </legend>
      <div className="border-line bg-surface focus-within:border-cobalt grid grid-cols-[1fr_auto_1fr] items-center rounded-xl border transition-colors">
        <label className="relative block min-w-0">
          <span className="sr-only">{locale === 'mk' ? 'Цена од' : 'Price from'}</span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[10px] font-bold tracking-wide uppercase"
          >
            {locale === 'mk' ? 'Од' : 'From'}
          </span>
          <input
            name="priceFrom"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={draft.priceFrom}
            onChange={(event) => onChange('priceFrom', event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="0"
            className="text-ink placeholder:text-muted/60 h-11 w-full rounded-l-xl bg-transparent pr-1.5 pl-9 text-[13px] font-semibold tabular-nums focus-visible:outline-offset-0"
          />
        </label>
        <span aria-hidden="true" className="bg-line h-5 w-px" />
        <label className="relative block min-w-0">
          <span className="sr-only">{locale === 'mk' ? 'Цена до' : 'Price to'}</span>
          <span
            aria-hidden="true"
            className="text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[10px] font-bold tracking-wide uppercase"
          >
            {locale === 'mk' ? 'До' : 'To'}
          </span>
          <input
            name="priceTo"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={draft.priceTo}
            onChange={(event) => onChange('priceTo', event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="∞"
            className="text-ink placeholder:text-muted/60 h-11 w-full rounded-r-xl bg-transparent pr-2.5 pl-8 text-[13px] font-semibold tabular-nums focus-visible:outline-offset-0"
          />
        </label>
      </div>
    </fieldset>
  )
}
