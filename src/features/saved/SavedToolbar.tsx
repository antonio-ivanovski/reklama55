import { Check, Download, Trash2, TriangleAlert, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'

import type { Locale } from '#/lib/domain'
import { clearAllData, exportLocalData, importLocalData } from '#/lib/local-store'

interface ToolbarStatus {
  tone: 'success' | 'error'
  text: string
}

function describeImportError(error: string, locale: Locale): string {
  const mk = locale === 'mk'
  if (error === 'Invalid JSON') {
    return mk
      ? 'Грешка при увоз: датотеката не е валиден JSON.'
      : 'Import failed: the file is not valid JSON.'
  }
  if (error === 'Data must be a JSON object') {
    return mk
      ? 'Грешка при увоз: датотеката не содржи извоз од reklama55.'
      : 'Import failed: the file is not a reklama55 export.'
  }
  return mk ? 'Грешка при увоз: невалидни податоци.' : 'Import failed: invalid data.'
}

export function SavedToolbar({
  locale,
  hydrated,
  hasData,
}: {
  locale: Locale
  hydrated: boolean
  hasData: boolean
}) {
  const mk = locale === 'mk'
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [confirmingClear, setConfirmingClear] = useState(false)
  const [status, setStatus] = useState<ToolbarStatus | null>(null)

  function handleExport() {
    try {
      const raw = exportLocalData()
      const blob = new Blob([raw], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'reklama55-saved.json'
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      setTimeout(() => {
        URL.revokeObjectURL(url)
      }, 1000)
      setStatus({ tone: 'success', text: mk ? 'Извозот е преземен.' : 'Export downloaded.' })
    } catch {
      setStatus({ tone: 'error', text: mk ? 'Извозот не успеа.' : 'Export failed.' })
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return
    try {
      const raw = await file.text()
      const result = importLocalData(raw)
      if (result.ok) {
        setStatus({ tone: 'success', text: mk ? 'Податоците се увезени.' : 'Data imported.' })
      } else {
        setStatus({ tone: 'error', text: describeImportError(result.error, locale) })
      }
    } catch {
      setStatus({
        tone: 'error',
        text: mk ? 'Датотеката не може да се прочита.' : 'The file could not be read.',
      })
    }
  }

  function handleClearConfirm() {
    clearAllData()
    setConfirmingClear(false)
    setStatus({
      tone: 'success',
      text: mk ? 'Сите зачувани податоци се избришани.' : 'All saved data cleared.',
    })
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="border-ink/10 bg-surface shadow-card flex flex-wrap items-center gap-1.5 rounded-2xl border p-1.5">
        <button
          type="button"
          onClick={handleExport}
          disabled={!hydrated || !hasData}
          className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Download aria-hidden="true" className="size-3.5" />
          {mk ? 'Извези' : 'Export'}
        </button>
        <button
          type="button"
          onClick={() => {
            fileInputRef.current?.click()
          }}
          disabled={!hydrated}
          className="border-line bg-surface text-ink hover:border-ink hover:bg-skyblock/40 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Upload aria-hidden="true" className="size-3.5" />
          {mk ? 'Увези' : 'Import'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void handleImportFile(file)
          }}
        />

        {!confirmingClear ? (
          <button
            type="button"
            onClick={() => {
              setConfirmingClear(true)
              setStatus(null)
            }}
            disabled={!hydrated || !hasData}
            className="border-line bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            {mk ? 'Избриши сè' : 'Clear all'}
          </button>
        ) : (
          <span className="border-danger/40 bg-peachblock/50 inline-flex items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-2.5">
            <span className="text-ink inline-flex items-center gap-1 text-xs font-bold">
              <TriangleAlert aria-hidden="true" className="text-danger size-3.5" />
              {mk ? 'Избриши сè?' : 'Clear everything?'}
            </span>
            <button
              type="button"
              onClick={handleClearConfirm}
              className="bg-danger inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold text-white transition-opacity hover:opacity-90"
            >
              <Check aria-hidden="true" className="size-3.5" />
              {mk ? 'Потврди' : 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmingClear(false)
              }}
              aria-label={mk ? 'Откажи' : 'Cancel'}
              className="text-ink hover:bg-surface inline-flex size-8 items-center justify-center rounded-full transition-colors"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        )}
      </div>

      <output
        aria-live="polite"
        className={
          status
            ? status.tone === 'success'
              ? 'text-success inline-flex items-center gap-1.5 text-xs font-bold'
              : 'text-danger inline-flex items-center gap-1.5 text-xs font-bold'
            : 'sr-only'
        }
      >
        {status ? (
          <>
            {status.tone === 'success' ? (
              <Check aria-hidden="true" className="size-3.5 shrink-0" />
            ) : (
              <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            )}
            {status.text}
          </>
        ) : (
          ''
        )}
      </output>
    </div>
  )
}
