import { Check } from 'lucide-react'
import { useState } from 'react'

import { shoppingQuestion } from '#/lib/agent/shopping'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

export function ShoppingQuestion({
  input,
  locale,
  answer,
  disabled,
}: {
  input: unknown
  locale: Locale
  answer?: (text: string) => Promise<void>
  disabled: boolean
}) {
  const [selected, setSelected] = useState<string[]>([])
  const parsed = shoppingQuestion.safeParse(input)
  if (!parsed.success) return null
  const { question, multiple, options } = parsed.data
  if (!answer) return <p className="text-ink text-sm font-semibold">{question}</p>
  const mk = locale === 'mk'
  const action =
    'text-cobalt hover:text-cobalt-deep min-h-10 px-1 text-xs font-bold hover:underline'
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2">
      <legend className="text-ink text-base font-bold">{question}</legend>
      <p className="text-muted text-xs">
        {multiple
          ? mk
            ? 'Избери повеќе одговори или напиши свој.'
            : 'Select all that apply or type your own answer.'
          : mk
            ? 'Избери одговор или напиши свој.'
            : 'Choose one or type your own answer.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {[...new Set(options)].map((option) => {
          const checked = selected.includes(option)
          return (
            <button
              key={option}
              type="button"
              aria-pressed={multiple ? checked : undefined}
              className={cn(
                'inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-3 text-left text-sm font-semibold wrap-anywhere transition-colors',
                checked
                  ? 'border-ink bg-butter shadow-tag-sm'
                  : 'border-line bg-surface hover:border-ink hover:bg-butter/40',
              )}
              onClick={() => {
                if (!multiple) void answer(option)
                else
                  setSelected(
                    checked ? selected.filter((v) => v !== option) : [...selected, option],
                  )
              }}
            >
              {multiple && (
                <span
                  aria-hidden="true"
                  className="border-ink grid size-4 shrink-0 place-items-center rounded border"
                >
                  {checked && <Check className="size-3" />}
                </span>
              )}
              {option}
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {multiple && (
          <button
            type="button"
            disabled={!selected.length}
            className="bg-ink text-surface min-h-10 rounded-xl px-3 text-sm font-bold disabled:opacity-50"
            onClick={() => void answer(selected.join(', '))}
          >
            {mk ? 'Продолжи' : 'Continue'}
          </button>
        )}
        <button
          type="button"
          className={action}
          onClick={() => void answer(mk ? 'Прескокни' : 'Skip')}
        >
          {mk ? 'Прескокни' : 'Skip'}
        </button>
        <button
          type="button"
          className={action}
          onClick={() => void answer(mk ? 'Прикажи резултати веднаш' : 'Show results now')}
        >
          {mk ? 'Прикажи резултати веднаш' : 'Show results now'}
        </button>
      </div>
    </fieldset>
  )
}
