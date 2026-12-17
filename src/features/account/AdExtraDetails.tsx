import { useEffect, useRef, useState } from 'react'

import { AD_DESCRIPTION_MAX } from '#/lib/ad-form'
import type { Locale } from '#/lib/domain'

import {
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
  accountTextareaClass,
} from './AccountUi'

export function AdExtraDetails({
  locale,
  categoryId,
  description,
  onChange,
}: {
  locale: Locale
  categoryId: number
  description: string
  onChange: (value: string) => void
}) {
  const mk = locale === 'mk'
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const latest = useRef(description)
  useEffect(() => {
    latest.current = description
  }, [description])
  useEffect(() => () => controller.current?.abort(), [])
  async function append() {
    if (busy || !note.trim()) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const { requestAdDraft } = await import('#/lib/ad-drafting')
      const suggestion = await requestAdDraft({
        locale,
        note: note.trim(),
        photos: [],
        signal: request.signal,
        appendCategory: categoryId,
      })
      if (request.signal.aborted) return
      const extra = suggestion.values.adDescription?.trim()
      if (!extra) throw new Error('Missing paragraph')
      const updated = [latest.current, extra].filter(Boolean).join('\n\n')
      if (updated.length > AD_DESCRIPTION_MAX) {
        setError(
          mk ? 'Нема доволно простор. Скрати го описот.' : 'Shorten the description to make room.',
        )
        return
      }
      onChange(updated)
      setNote('')
      setOpen(false)
    } catch {
      if (!request.signal.aborted)
        setError(
          mk
            ? 'Пробај повторно или додај ги деталите во описот.'
            : 'Try again or add the details directly to the description.',
        )
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }
  if (!open)
    return (
      <button
        type="button"
        className="text-cobalt min-h-11 self-start text-sm font-bold hover:underline"
        onClick={() => setOpen(true)}
      >
        {mk ? '+ Додај детали' : '+ Add details'}
      </button>
    )
  return (
    <div className="bg-skyblock/30 space-y-3 rounded-2xl p-4">
      <label className="block text-sm font-bold" htmlFor="ad-extra">
        {mk ? 'Што друго треба да знае купувачот?' : 'What else should the buyer know?'}
      </label>
      <textarea
        id="ad-extra"
        rows={2}
        className={accountTextareaClass}
        disabled={busy}
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={
          mk ? 'Пр. Два клуча и комплет зимски гуми…' : 'E.g. two keys and a set of winter tyres…'
        }
      />
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !note.trim()}
          className={accountPrimaryButtonClass}
          onClick={() => {
            void append()
          }}
        >
          {busy
            ? mk
              ? 'Се дополнува…'
              : 'Adding…'
            : mk
              ? 'Дополни го описот со AI'
              : 'Add to description with AI'}
        </button>
        <button
          type="button"
          className={accountSecondaryButtonClass}
          onClick={() => {
            controller.current?.abort()
            setBusy(false)
            setError('')
            setOpen(false)
          }}
        >
          {mk ? 'Откажи' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}
