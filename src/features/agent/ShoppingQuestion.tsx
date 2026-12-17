import { Check, ChevronLeft } from 'lucide-react'
import { useState } from 'react'

import {
  parseAskQuestionInput,
  SHOW_RESULTS_NOW,
  SKIP_ANSWER,
  type ShoppingQuestion as ShoppingQuestionData,
} from '#/lib/agent/shopping'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

type Answer = string[] | null

/**
 * Builds the single user message sent for a batch of buyer questions. One
 * question sends the bare answer; several send one `Question — answer` line
 * each. Unanswered questions after "show results now" are left out.
 */
export function formatShoppingAnswers(
  questions: ShoppingQuestionData[],
  answers: Answer[],
  locale: Locale,
  showResultsNow = false,
): string {
  const skip = SKIP_ANSWER[locale]
  const lines: string[] = []
  questions.forEach((question, index) => {
    if (index >= answers.length) return
    const answer = answers[index]?.join(', ') || skip
    lines.push(questions.length === 1 ? answer : `${question.question} — ${answer}`)
  })
  if (showResultsNow) lines.push(SHOW_RESULTS_NOW[locale])
  return lines.join('\n')
}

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
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const questions = parseAskQuestionInput(input)
  if (!questions) return null
  if (!answer) {
    return (
      <ul className="space-y-1">
        {questions.map((question) => (
          <li key={question.question} className="text-ink text-sm font-semibold">
            {question.question}
          </li>
        ))}
      </ul>
    )
  }
  const mk = locale === 'mk'
  const total = questions.length
  const current = questions[Math.min(step, total - 1)]
  if (!current) return null
  const last = step >= total - 1
  const { question, multiple, options } = current

  function goTo(nextStep: number, nextAnswers: Answer[]) {
    setAnswers(nextAnswers)
    setSelected(nextAnswers[nextStep] ?? [])
    setStep(nextStep)
  }

  function record(value: Answer) {
    const nextAnswers = answers.slice(0, step)
    nextAnswers[step] = value
    if (last) {
      void answer?.(formatShoppingAnswers(questions ?? [], nextAnswers, locale))
      return
    }
    goTo(step + 1, nextAnswers)
  }

  const action =
    'text-cobalt hover:text-cobalt-deep min-h-10 px-1 text-xs font-bold hover:underline'
  return (
    <fieldset
      disabled={disabled}
      className="border-ink/10 bg-surface min-w-0 space-y-2.5 rounded-2xl border p-3.5 sm:p-4"
    >
      {total > 1 && (
        <div className="flex items-center gap-2" aria-hidden="true">
          {questions.map((item, index) => (
            <span
              key={item.question}
              className={cn(
                'h-1 flex-1 rounded-full transition-colors',
                index <= step ? 'bg-cobalt' : 'bg-ink/10',
              )}
            />
          ))}
        </div>
      )}
      <legend className="sr-only">
        {total > 1
          ? mk
            ? `Прашање ${step + 1} од ${total}`
            : `Question ${step + 1} of ${total}`
          : mk
            ? 'Прашање за купувачот'
            : 'Buyer question'}
      </legend>
      <div className="flex items-start gap-2">
        {step > 0 && (
          <button
            type="button"
            onClick={() => goTo(step - 1, answers)}
            aria-label={mk ? 'Претходно прашање' : 'Previous question'}
            className="text-muted hover:text-ink hover:bg-canvas -ml-1 grid size-8 shrink-0 place-items-center rounded-lg"
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          {total > 1 && (
            <p className="text-muted text-[11px] font-bold tracking-[0.06em] uppercase">
              {step + 1}/{total}
            </p>
          )}
          <p className="text-ink text-base font-bold" aria-live="polite">
            {question}
          </p>
          <p className="text-muted text-xs">
            {multiple
              ? mk
                ? 'Избери повеќе одговори или напиши свој.'
                : 'Select all that apply or type your own answer.'
              : mk
                ? 'Избери одговор или напиши свој.'
                : 'Choose one or type your own answer.'}
          </p>
        </div>
      </div>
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
                if (!multiple) record([option])
                else
                  setSelected(
                    checked ? selected.filter((value) => value !== option) : [...selected, option],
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
            onClick={() => record(selected)}
          >
            {last ? (mk ? 'Продолжи' : 'Continue') : mk ? 'Следно' : 'Next'}
          </button>
        )}
        <button type="button" className={action} onClick={() => record(null)}>
          {SKIP_ANSWER[locale]}
        </button>
        <button
          type="button"
          className={action}
          onClick={() =>
            void answer(formatShoppingAnswers(questions, answers.slice(0, step), locale, true))
          }
        >
          {SHOW_RESULTS_NOW[locale]}
        </button>
      </div>
    </fieldset>
  )
}
