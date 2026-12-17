import { useEffect, useRef, useState } from 'react'

import type { AdQuestion } from '#/lib/ad-drafting'
import type { Locale } from '#/lib/domain'

import {
  accountInputClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
} from './AccountUi'

export function AdClarification({
  locale,
  questions,
  onContinue,
  onSkip,
  disabled,
}: {
  locale: Locale
  questions: AdQuestion[]
  onContinue: (answers: Record<string, string[]>) => void
  onSkip: () => void
  disabled: boolean
}) {
  const mk = locale === 'mk'
  const heading = useRef<HTMLHeadingElement>(null)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const result: Record<string, string[]> = {}
  for (const question of questions) {
    const { kind } = question
    const extra = other[kind]?.trim()
    const selected = answers[kind] ?? []
    const items = extra ? [...(kind === 'included' ? selected : []), extra] : selected
    if (items.length) result[kind] = kind === 'model' ? [question.brand ?? '', ...items] : items
  }
  return (
    <section className="border-ink bg-surface shadow-card rounded-[24px] border-2 p-5 sm:p-6">
      <h2 tabIndex={-1} ref={heading} className="font-display text-lg font-bold outline-none">
        {mk ? 'Уште малку за огласот' : 'A quick check'}
      </h2>
      {questions.map(({ kind, choices, models, brand }) => {
        const multiple = kind === 'included'
        const selected = answers[kind] ?? []
        const prompt =
          kind === 'model'
            ? mk
              ? `Кој модел на ${brand} е ова?`
              : `Which ${brand} model is this?`
            : multiple
              ? mk
                ? 'Што е вклучено во продажбата?'
                : 'What’s included in the sale?'
              : mk
                ? 'Што продаваш?'
                : 'What are you selling?'
        const placeholder =
          kind === 'model'
            ? mk
              ? 'Пребарај или внеси модел'
              : 'Search or enter a model'
            : mk
              ? 'Друго'
              : 'Something else'
        const search = other[kind] ?? ''
        const matches =
          search.trim() && models
            ? models
                .filter((label) => label.toLowerCase().includes(search.trim().toLowerCase()))
                .slice(0, 8)
            : [...new Set([...choices, ...selected])]
        return (
          <fieldset key={kind} disabled={disabled} className="mt-5 min-w-0">
            <legend className="mb-2 text-sm font-bold">{prompt}</legend>
            <div className="flex flex-wrap gap-2">
              {matches.map((choice) => (
                <label
                  key={choice}
                  className="border-ink/20 has-checked:bg-butter has-checked:border-ink flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold"
                >
                  <input
                    type={multiple ? 'checkbox' : 'radio'}
                    name={kind}
                    className="accent-ink"
                    checked={selected.includes(choice)}
                    onChange={(e) => {
                      const next = multiple
                        ? e.target.checked
                          ? [...selected, choice]
                          : selected.filter((item) => item !== choice)
                        : [choice]
                      setAnswers({ ...answers, [kind]: next })
                      if (!multiple) setOther({ ...other, [kind]: '' })
                    }}
                  />
                  {choice}
                </label>
              ))}
            </div>
            <input
              className={`${accountInputClass} mt-3`}
              aria-label={placeholder}
              placeholder={placeholder}
              maxLength={100}
              value={search}
              onChange={(e) => {
                setOther({ ...other, [kind]: e.target.value })
                if (!multiple) setAnswers({ ...answers, [kind]: [] })
              }}
            />
          </fieldset>
        )
      })}
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <button
          type="button"
          className={accountSecondaryButtonClass}
          disabled={disabled}
          onClick={onSkip}
        >
          {mk ? 'Прескокни' : 'Skip'}
        </button>
        <button
          type="button"
          className={accountPrimaryButtonClass}
          disabled={disabled || !Object.keys(result).length}
          onClick={() => onContinue(result)}
        >
          {mk ? 'Продолжи' : 'Continue'}
        </button>
      </div>
    </section>
  )
}
