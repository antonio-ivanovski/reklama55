import {
  Activity,
  ArrowRight,
  Blocks,
  Bookmark,
  BookOpen,
  Bot,
  Braces,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  FileJson,
  FileText,
  GitCompareArrows,
  Info,
  Lightbulb,
  LoaderCircle,
  LockKeyhole,
  MousePointerClick,
  Play,
  PlugZap,
  RotateCw,
  ScanSearch,
  Search,
  Server,
  ShieldAlert,
  Sparkles,
  Terminal,
  TriangleAlert,
  Unplug,
  Wrench,
  XCircle,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { WebMCP } from 'webmcp-types'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

const EXECUTE_TIMEOUT_MS = 20_000
const LATE_INJECTION_POLL_MS = 1500

type SupportState = 'checking' | 'unsupported' | 'supported'

interface ToolsState {
  support: SupportState
  tools: WebMCP.Tool[]
  loading: boolean
  error: string | null
  version: number
}

interface ExamplePrompt {
  id: string
  icon: LucideIcon
  tone: string
  text: { mk: string; en: string }
}

interface DocLink {
  href: string
  icon: LucideIcon
  tone: string
  title: string
  description: { mk: string; en: string }
}

const EXAMPLE_PROMPTS: ExamplePrompt[] = [
  {
    id: 'bmw',
    icon: Search,
    tone: 'bg-skyblock/60',
    text: {
      mk: 'Најди BMW под 10.000 € во Скопје',
      en: 'Find a BMW under €10,000 in Skopje',
    },
  },
  {
    id: 'apartments',
    icon: Building2,
    tone: 'bg-mintblock/60',
    text: {
      mk: 'Прикажи станови во Скопје со барем 2 соби',
      en: 'Show apartments in Skopje with at least 2 rooms',
    },
  },
  {
    id: 'second-ad',
    icon: FileText,
    tone: 'bg-lilacblock/60',
    text: {
      mk: 'Отвори го вториот оглас и кажи ми ги карактеристиките',
      en: 'Open the second listing and summarize its specs',
    },
  },
  {
    id: 'compare',
    icon: GitCompareArrows,
    tone: 'bg-peachblock/60',
    text: {
      mk: 'Спореди ги првите два огласи',
      en: 'Compare the first two listings',
    },
  },
  {
    id: 'save',
    icon: Bookmark,
    tone: 'bg-butter/60',
    text: {
      mk: 'Зачувај го овој оглас',
      en: 'Save this listing',
    },
  },
]

const HOW_STEPS: {
  id: string
  icon: LucideIcon
  tone: string
  title: { mk: string; en: string }
  body: { mk: string; en: string }
}[] = [
  {
    id: 'open',
    icon: MousePointerClick,
    tone: 'bg-butter/60',
    title: { mk: 'Отвори страница', en: 'Open a page' },
    body: {
      mk: 'Огласи, оглас или Зачувани регистрираат алатки врзани за нивната содржина.',
      en: 'Listings, a listing or Saved register tools tied to their content.',
    },
  },
  {
    id: 'discover',
    icon: ScanSearch,
    tone: 'bg-skyblock/60',
    title: { mk: 'Агентот ги открива', en: 'Agent discovers them' },
    body: {
      mk: 'Прелистувачкиот агент чита име, опис, шеми и ознаки преку WebMCP.',
      en: 'The in-browser agent reads names, descriptions, schemas and hints over WebMCP.',
    },
  },
  {
    id: 'run',
    icon: Zap,
    tone: 'bg-mintblock/60',
    title: { mk: 'Алатката го менува приказот', en: 'Tool updates the view' },
    body: {
      mk: 'Агентот ја повикува алатката, а резултатот се гледа во видливиот интерфејс.',
      en: 'The agent calls a tool and the result shows up in the visible UI.',
    },
  },
]

const DOC_LINKS: DocLink[] = [
  {
    href: '/llms.txt',
    icon: FileText,
    tone: 'bg-mintblock/70',
    title: 'llms.txt',
    description: {
      mk: 'Краток преглед на сајтот за јазични модели.',
      en: 'A compact site guide for language models.',
    },
  },
  {
    href: '/api/openapi.json',
    icon: FileJson,
    tone: 'bg-skyblock/70',
    title: 'OpenAPI',
    description: {
      mk: 'Машински читлив опис на јавното API.',
      en: 'Machine-readable description of the public API.',
    },
  },
  {
    href: '/mcp',
    icon: Server,
    tone: 'bg-peachblock/70',
    title: 'MCP',
    description: {
      mk: 'Model Context Protocol крајна точка за агенти.',
      en: 'Model Context Protocol endpoint for agents.',
    },
  },
]

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    return String(error)
  }
}

function formatOutput(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return value
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2) ?? value
    } catch {
      return value
    }
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value)
  } catch {
    return String(value)
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function formatContentText(text: string): string {
  const trimmed = text.trim()
  if (trimmed === '') return text
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed !== null && typeof parsed === 'object') {
      return JSON.stringify(parsed, null, 2) ?? text
    }
  } catch {
    // Plain text content is displayed as-is.
  }
  return text
}

function envelopeContentText(value: Record<string, unknown>): string | null {
  if (!Array.isArray(value.content)) return null
  const parts: string[] = []
  for (const item of value.content) {
    if (isRecord(item) && typeof item.text === 'string' && item.text.trim() !== '') {
      parts.push(item.text)
    }
  }
  return parts.length > 0 ? parts.join('\n') : null
}

function errorResult(value: Record<string, unknown>, fallback: string): ToolResultNormalization {
  const content = envelopeContentText(value)
  let text: string
  if (content !== null) {
    text = content
  } else if (typeof value.error === 'string' && value.error.trim() !== '') {
    text = value.error
  } else if (typeof value.message === 'string' && value.message.trim() !== '') {
    text = value.message
  } else if (fallback.trim() !== '') {
    text = fallback
  } else {
    text = formatOutput(value)
  }
  return { ok: false, text }
}

interface ToolResultNormalization {
  ok: boolean
  text: string
}

function normalizeParsedToolResult(value: unknown, rawFallback: string): ToolResultNormalization {
  if (isRecord(value)) {
    const isError =
      value.isError === true || (typeof value.error === 'string' && value.error.trim() !== '')
    if (isError) return errorResult(value, rawFallback)
    const content = envelopeContentText(value)
    if (content !== null) return { ok: true, text: formatContentText(content) }
    return { ok: true, text: formatOutput(value) }
  }
  return { ok: true, text: formatOutput(value) }
}

/**
 * Normalizes the value resolved by `document.modelContext.executeTool`.
 * Returns MCP-style `{ content, isError: true }` envelopes and structured
 * `{ error, code, retryable }` error payloads as failures instead of successes.
 */
export function normalizeToolResult(raw: unknown): ToolResultNormalization {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return { ok: true, text: raw }
    try {
      const parsed: unknown = JSON.parse(trimmed)
      return normalizeParsedToolResult(parsed, trimmed)
    } catch {
      return { ok: true, text: raw }
    }
  }
  return normalizeParsedToolResult(raw, formatOutput(raw))
}

async function copyToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to the legacy path below.
    }
  }
  if (typeof document === 'undefined') return false
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function useCopyFeedback(): { copied: boolean; copy: (text: string) => Promise<void> } {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const copy = useCallback(async (text: string) => {
    const ok = await copyToClipboard(text)
    if (!ok) return
    setCopied(true)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setCopied(false), 1800)
  }, [])

  return { copied, copy }
}

function toolCountLabel(count: number, mk: boolean): string {
  if (mk) return `${count} ${count === 1 ? 'алатка' : 'алатки'}`
  return `${count} ${count === 1 ? 'tool' : 'tools'}`
}

export function AgentPage({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const [state, setState] = useState<ToolsState>({
    support: 'checking',
    tools: [],
    loading: false,
    error: null,
    version: 0,
  })
  const reloadRef = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    let cancelled = false
    let subscribedMc: WebMCP.ModelContext | null = null
    let subscribed = false
    let pollTimer: ReturnType<typeof setInterval> | null = null

    function currentModelContext(): WebMCP.ModelContext | undefined {
      return typeof document === 'undefined' ? undefined : document.modelContext
    }

    function stopPolling(): void {
      if (pollTimer !== null) {
        clearInterval(pollTimer)
        pollTimer = null
      }
    }

    async function load(showLoading: boolean): Promise<void> {
      const mc = currentModelContext()
      const nextMc = mc ?? null
      if (nextMc !== subscribedMc || (nextMc && !subscribed)) {
        if (subscribedMc && subscribed) {
          try {
            subscribedMc.removeEventListener('toolchange', handleToolChange)
          } catch {
            // Ignore implementations without full EventTarget support.
          }
        }
        subscribedMc = nextMc
        subscribed = false
        if (nextMc) {
          try {
            nextMc.addEventListener('toolchange', handleToolChange)
            subscribed = true
          } catch {
            subscribed = false
          }
        }
      }

      if (!mc) {
        stopPolling()
        if (!cancelled) {
          setState((previous) =>
            previous.support === 'unsupported' &&
            previous.tools.length === 0 &&
            !previous.loading &&
            previous.error === null
              ? previous
              : { support: 'unsupported', tools: [], loading: false, error: null, version: 0 },
          )
          startPolling()
        }
        return
      }
      stopPolling()
      if (showLoading && !cancelled) {
        setState((previous) => ({
          ...previous,
          support: 'supported',
          loading: true,
          error: null,
        }))
      }
      try {
        const tools = await mc.getTools()
        if (!cancelled) {
          setState((previous) => ({
            support: 'supported',
            tools,
            loading: false,
            error: null,
            version: previous.version + 1,
          }))
        }
      } catch (error) {
        if (!cancelled) {
          setState((previous) => ({
            support: 'supported',
            tools: [],
            loading: false,
            error: errorMessage(error),
            version: previous.version,
          }))
        }
      }
    }

    function handleToolChange(): void {
      void refresh(false)
    }

    function startPolling(): void {
      if (cancelled || pollTimer !== null) return
      // Detects a late-injected document.modelContext after the page mounted.
      pollTimer = setInterval(() => {
        if (cancelled) return
        if (currentModelContext()) void refresh(true)
      }, LATE_INJECTION_POLL_MS)
    }

    async function refresh(showLoading: boolean): Promise<void> {
      await Promise.resolve()
      if (!cancelled) await load(showLoading)
    }

    reloadRef.current = () => refresh(true)

    const start = async (): Promise<void> => {
      // Defer state updates out of the synchronous effect body.
      await Promise.resolve()
      if (!cancelled) await load(true)
    }
    void start()

    return () => {
      cancelled = true
      stopPolling()
      reloadRef.current = null
      if (subscribedMc && subscribed) {
        try {
          subscribedMc.removeEventListener('toolchange', handleToolChange)
        } catch {
          // Ignore implementations without full EventTarget support.
        }
      }
    }
  }, [])

  const supported = state.support === 'supported'
  const countLabel = toolCountLabel(state.tools.length, mk)

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <section className="border-ink bg-surface shadow-card relative overflow-hidden rounded-[28px] border-2 p-6 sm:p-9">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[-30%] right-[-10%] size-[340px] rounded-full opacity-70 [background:radial-gradient(circle_at_center,var(--color-skyblock)_0%,transparent_68%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[-40%] left-[35%] size-[260px] rounded-full opacity-50 [background:radial-gradient(circle_at_center,var(--color-butter)_0%,transparent_70%)]"
        />
        <div className="relative max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <span className="border-ink bg-butter shadow-tag grid size-12 -rotate-2 place-items-center rounded-2xl border-2">
              <Bot aria-hidden="true" className="size-6" />
            </span>
            <span className="border-ink/15 bg-canvas text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold tracking-[0.08em] uppercase">
              <Sparkles aria-hidden="true" className="text-cobalt size-4" />
              {mk ? 'Агентска површина' : 'Agent surface'}
            </span>
          </div>
          <h1 className="font-display mt-5 text-[clamp(2rem,4.8vw,3.6rem)] leading-[1.04] font-extrabold tracking-[-0.05em] text-balance">
            {mk ? 'Агентски playground' : 'Agent playground'}
          </h1>
          <p className="text-muted mt-4 max-w-[62ch] text-base leading-relaxed sm:text-lg">
            {mk
              ? 'Алатките на страницата преку WebMCP му дозволуваат на прелистувачкиот агент да пребарува, филтрира и прегледува огласи преку видливиот интерфејс — без скриени API повици.'
              : 'Page-scoped WebMCP tools let an in-browser AI agent search, filter and inspect listings through the visible interface — with no hidden API calls.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <StatusPill support={state.support} countLabel={countLabel} mk={mk} />
            <a
              href={`/${locale}/search`}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
            >
              <Search aria-hidden="true" className="size-4" />
              {mk ? 'Огласи' : 'Listings'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </a>
            <a
              href={`/${locale}/saved`}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
            >
              <Bookmark aria-hidden="true" className="size-4" />
              {mk ? 'Зачувани' : 'Saved'}
            </a>
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section
          aria-labelledby="agent-how-heading"
          className="border-ink/10 bg-surface shadow-card rounded-[26px] border p-5 sm:p-7"
        >
          <div className="flex items-center gap-3">
            <span className="border-ink/10 bg-lilacblock/60 grid size-11 shrink-0 place-items-center rounded-2xl border">
              <Compass aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
                {mk ? 'Како работи' : 'How it works'}
              </p>
              <h2
                id="agent-how-heading"
                className="font-display mt-1 text-xl font-extrabold tracking-[-0.04em] sm:text-2xl"
              >
                {mk ? 'Од страница до алатка' : 'From page to tool'}
              </h2>
            </div>
          </div>
          <ol className="mt-5 grid gap-4 sm:grid-cols-3">
            {HOW_STEPS.map((step, index) => {
              const Icon = step.icon
              return (
                <li
                  key={step.id}
                  className="border-ink/10 bg-canvas/60 relative flex flex-col rounded-2xl border p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'text-ink grid size-10 place-items-center rounded-2xl border border-ink/10',
                        step.tone,
                      )}
                    >
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="text-muted font-mono text-[11px] font-bold">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm leading-snug font-extrabold tracking-[-0.01em]">
                    {mk ? step.title.mk : step.title.en}
                  </h3>
                  <p className="text-muted mt-1 text-xs leading-relaxed sm:text-sm">
                    {mk ? step.body.mk : step.body.en}
                  </p>
                </li>
              )
            })}
          </ol>
        </section>

        <section
          aria-labelledby="agent-docs-heading"
          className="border-ink bg-skyblock/45 rounded-[26px] border-2 p-5 sm:p-7"
        >
          <div className="flex items-center gap-3">
            <span className="border-ink bg-surface grid size-11 shrink-0 place-items-center rounded-2xl border-2">
              <BookOpen aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="text-ink/70 text-xs font-bold tracking-[0.14em] uppercase">
                {mk ? 'За агенти' : 'For agents'}
              </p>
              <h2
                id="agent-docs-heading"
                className="font-display mt-1 text-xl font-extrabold tracking-[-0.04em] sm:text-2xl"
              >
                {mk ? 'Документи и крајни точки' : 'Docs & endpoints'}
              </h2>
            </div>
          </div>
          <ul className="mt-5 space-y-3">
            {DOC_LINKS.map((link) => {
              const Icon = link.icon
              return (
                <li key={link.href}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group border-ink bg-surface hover:bg-butter flex items-center gap-3 rounded-2xl border-2 px-4 py-3 transition-colors"
                  >
                    <span
                      className={cn(
                        'text-ink grid size-10 shrink-0 place-items-center rounded-xl border border-ink/10',
                        link.tone,
                      )}
                    >
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-mono text-sm font-bold">{link.href}</span>
                        <span className="text-muted text-[11px] font-bold tracking-[0.08em] uppercase">
                          {link.title}
                        </span>
                      </span>
                      <span className="text-muted mt-0.5 block text-xs leading-relaxed">
                        {mk ? link.description.mk : link.description.en}
                      </span>
                    </span>
                    <ExternalLink
                      aria-hidden="true"
                      className="size-4 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5"
                    />
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      <section
        aria-labelledby="agent-prompts-heading"
        className="border-ink/10 bg-surface shadow-card mt-6 rounded-[26px] border p-5 sm:p-7"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="border-ink/10 bg-butter grid size-11 shrink-0 place-items-center rounded-2xl border">
              <Lightbulb aria-hidden="true" className="size-5" />
            </span>
            <div>
              <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
                {mk ? 'Пример промпти' : 'Example prompts'}
              </p>
              <h2
                id="agent-prompts-heading"
                className="font-display mt-1 text-xl font-extrabold tracking-[-0.04em] sm:text-2xl"
              >
                {mk ? 'Што да му кажеш на агентот' : 'What to ask the agent'}
              </h2>
            </div>
          </div>
          <p className="text-muted max-w-[44ch] text-xs leading-relaxed sm:text-right">
            {mk
              ? 'Промптите претпоставуваат алатки на соодветната страница: Огласи, оглас или Зачувани.'
              : 'Prompts assume tools on the matching page: Listings, a listing or Saved.'}
          </p>
        </div>
        <ul className="mt-5 grid gap-3 md:grid-cols-2">
          {EXAMPLE_PROMPTS.map((prompt) => (
            <PromptCard key={prompt.id} prompt={prompt} mk={mk} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="agent-tools-heading" className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-muted text-xs font-bold tracking-[0.14em] uppercase">
              {mk ? 'Регистрирани алатки' : 'Registered tools'}
            </p>
            <h2
              id="agent-tools-heading"
              className="font-display mt-2 text-2xl font-extrabold tracking-[-0.04em] sm:text-3xl"
            >
              {mk ? 'Алатки во живо' : 'Live tools'}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {supported && (
              <span
                aria-live="polite"
                className="border-ink/15 bg-canvas text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
              >
                <Wrench aria-hidden="true" className="text-cobalt size-4" />
                {countLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                void reloadRef.current?.()
              }}
              disabled={state.loading}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCw
                aria-hidden="true"
                className={cn('size-4', state.loading && 'animate-spin')}
              />
              {supported ? (mk ? 'Освежи' : 'Refresh') : mk ? 'Провери повторно' : 'Check again'}
            </button>
          </div>
        </div>

        <div className="mt-5">
          {state.support === 'checking' && (
            <output className="border-ink/15 bg-surface flex items-center gap-3 rounded-[22px] border border-dashed p-6">
              <LoaderCircle aria-hidden="true" className="text-cobalt size-5 animate-spin" />
              <span className="text-muted text-sm font-semibold">
                {mk ? 'Се проверува достапноста на WebMCP…' : 'Checking WebMCP availability…'}
              </span>
            </output>
          )}

          {state.support === 'unsupported' && <UnsupportedPanel mk={mk} locale={locale} />}

          {supported && state.error && (
            <div
              role="alert"
              className="border-danger/40 bg-peachblock/50 flex flex-col gap-4 rounded-[24px] border-2 p-5 sm:flex-row sm:items-start sm:gap-5 sm:p-7"
            >
              <span className="border-ink bg-butter grid size-11 shrink-0 place-items-center rounded-2xl border-2">
                <TriangleAlert aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-xl leading-tight font-extrabold tracking-[-0.03em]">
                  {mk ? 'Алатките не можеа да се вчитаат' : 'Could not load tools'}
                </h3>
                <p className="text-ink/80 mt-2 text-sm leading-relaxed">{state.error}</p>
                <button
                  type="button"
                  onClick={() => {
                    void reloadRef.current?.()
                  }}
                  className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt mt-4 inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
                >
                  <RotateCw aria-hidden="true" className="size-4" />
                  {mk ? 'Пробај повторно' : 'Try again'}
                </button>
              </div>
            </div>
          )}

          {supported && !state.error && state.loading && state.tools.length === 0 && (
            <output className="border-ink/15 bg-surface flex items-center gap-3 rounded-[22px] border border-dashed p-6">
              <LoaderCircle aria-hidden="true" className="text-cobalt size-5 animate-spin" />
              <span className="text-muted text-sm font-semibold">
                {mk ? 'Се вчитуваат алатките…' : 'Loading tools…'}
              </span>
            </output>
          )}

          {supported && !state.error && !state.loading && state.tools.length === 0 && (
            <EmptyToolsPanel mk={mk} locale={locale} />
          )}

          {supported && !state.error && state.tools.length > 0 && (
            <ul className="space-y-5">
              {state.tools.map((tool, index) => (
                <li key={`${state.version}-${tool.origin}-${tool.name}`}>
                  <ToolCard tool={tool} index={index} locale={locale} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

function StatusPill({
  support,
  countLabel,
  mk,
}: {
  support: SupportState
  countLabel: string
  mk: boolean
}) {
  if (support === 'checking') {
    return (
      <span className="border-ink/15 bg-canvas text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold">
        <LoaderCircle aria-hidden="true" className="text-cobalt size-4 animate-spin" />
        {mk ? 'Се проверува WebMCP…' : 'Checking WebMCP…'}
      </span>
    )
  }
  if (support === 'unsupported') {
    return (
      <span className="border-danger/30 bg-peachblock/70 text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold">
        <Unplug aria-hidden="true" className="text-danger size-4" />
        {mk ? 'WebMCP не е достапен' : 'WebMCP not available'}
      </span>
    )
  }
  return (
    <span className="border-success/30 bg-mintblock/70 text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold">
      <PlugZap aria-hidden="true" className="text-success size-4" />
      {mk ? `WebMCP активен · ${countLabel}` : `WebMCP active · ${countLabel}`}
    </span>
  )
}

function UnsupportedPanel({ mk, locale }: { mk: boolean; locale: Locale }) {
  return (
    <div className="border-ink bg-peachblock/55 relative overflow-hidden rounded-[24px] border-2 p-5 sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
        <span className="border-ink bg-butter grid size-11 shrink-0 place-items-center rounded-2xl border-2">
          <Unplug aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-xl leading-tight font-extrabold tracking-[-0.03em] sm:text-2xl">
            {mk
              ? 'WebMCP не е достапен во овој прелистувач'
              : 'WebMCP is not available in this browser'}
          </h3>
          <p className="text-ink/80 mt-2 max-w-[68ch] text-sm leading-relaxed sm:text-base">
            {mk
              ? 'Оваа страница не го гледа document.modelContext, па не може да прикаже ниту да изврши алатки. Отвори ја во Chrome со вклучен WebMCP за да ги видиш и тестираш алатките во живо.'
              : 'This page cannot see document.modelContext, so it cannot list or run tools. Open it in Chrome with WebMCP enabled to inspect and test live tools.'}
          </p>
          <p className="border-ink bg-surface mt-4 inline-flex max-w-full items-start gap-2 rounded-2xl border-2 px-3.5 py-2.5 text-sm font-bold">
            <LockKeyhole aria-hidden="true" className="text-danger mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">
              {mk ? 'Вклучи WebMCP преку ' : 'Enable WebMCP via '}
              <code className="font-mono text-xs">chrome://flags/#enable-webmcp-testing</code>
            </span>
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href={`/${locale}/search`}
              className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
            >
              <Search aria-hidden="true" className="size-4" />
              {mk ? 'Отвори огласи' : 'Browse listings'}
              <ArrowRight aria-hidden="true" className="size-4" />
            </a>
            <a
              href={`/${locale}/saved`}
              className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
            >
              <Bookmark aria-hidden="true" className="size-4" />
              {mk ? 'Зачувани' : 'Saved'}
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}

function EmptyToolsPanel({ mk, locale }: { mk: boolean; locale: Locale }) {
  return (
    <div className="border-ink/20 bg-surface flex flex-col items-center gap-4 rounded-[24px] border border-dashed px-5 py-10 text-center sm:px-8">
      <span className="border-ink bg-butter shadow-tag grid size-14 place-items-center rounded-2xl border-2">
        <Wrench aria-hidden="true" className="size-6" />
      </span>
      <div className="max-w-xl">
        <h3 className="text-lg font-extrabold tracking-[-0.02em] sm:text-xl">
          {mk
            ? 'Нема регистрирани алатки на оваа страница.'
            : 'No tools are registered on this page.'}
        </h3>
        <p className="text-muted mt-2 text-sm leading-relaxed">
          {mk
            ? 'Алатките се врзани за страницата што ги регистрира. Отвори ги Огласи, оглас или Зачувани за алатки поврзани со нивната содржина.'
            : 'Tools are tied to the page that registers them. Open Listings, a listing or Saved for tools bound to their content.'}
        </p>
        <p className="text-muted mt-3 inline-flex items-start gap-2 text-left text-xs font-semibold">
          <Activity aria-hidden="true" className="text-cobalt mt-0.5 size-4 shrink-0" />
          <span>
            {mk
              ? 'Кога алатка ќе се регистрира или отстрани, листата се ажурира веднаш преку настанот toolchange.'
              : 'When a tool is registered or removed, this list updates immediately via the toolchange event.'}
          </span>
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <a
          href={`/${locale}/search`}
          className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
        >
          <Search aria-hidden="true" className="size-4" />
          {mk ? 'Огласи' : 'Listings'}
          <ArrowRight aria-hidden="true" className="size-4" />
        </a>
        <a
          href={`/${locale}/saved`}
          className="border-ink bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
        >
          <Bookmark aria-hidden="true" className="size-4" />
          {mk ? 'Зачувани' : 'Saved'}
        </a>
      </div>
    </div>
  )
}

function PromptCard({ prompt, mk }: { prompt: ExamplePrompt; mk: boolean }) {
  const Icon = prompt.icon
  const { copied, copy } = useCopyFeedback()
  const text = mk ? prompt.text.mk : prompt.text.en

  return (
    <li className="border-ink/10 bg-canvas/50 flex items-start gap-3 rounded-2xl border p-4">
      <span
        className={cn(
          'text-ink grid size-10 shrink-0 place-items-center rounded-2xl border border-ink/10',
          prompt.tone,
        )}
      >
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug font-bold">{text}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void copy(text)
            }}
            className="border-ink/20 bg-surface text-ink hover:bg-butter inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors"
          >
            {copied ? (
              <Check aria-hidden="true" className="text-success size-3.5" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
            {copied ? (mk ? 'Копирано' : 'Copied') : mk ? 'Копирај промпт' : 'Copy prompt'}
          </button>
          <span aria-live="polite" className="sr-only">
            {copied ? (mk ? 'Промптот е копиран' : 'Prompt copied') : ''}
          </span>
        </div>
      </div>
    </li>
  )
}

function ToolCard({ tool, index, locale }: { tool: WebMCP.Tool; index: number; locale: Locale }) {
  const mk = locale === 'mk'
  const argsId = useId()
  const errorId = useId()
  const [showSchemas, setShowSchemas] = useState(index === 0)
  const [argsText, setArgsText] = useState('{}')
  const [argError, setArgError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<{
    ok: boolean
    text: string
    durationMs: number
    time: string
  } | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const annotations = tool.annotations
  const annotationChips: { key: string; label: string; icon: LucideIcon; tone: string }[] = []
  if (annotations?.readOnlyHint) {
    annotationChips.push({
      key: 'readOnly',
      label: mk ? 'Само чита' : 'Read-only',
      icon: Eye,
      tone: 'border-success/30 bg-mintblock/60',
    })
  }
  if (annotations?.untrustedContentHint) {
    annotationChips.push({
      key: 'untrusted',
      label: mk ? 'Несигурна содржина' : 'Untrusted content',
      icon: ShieldAlert,
      tone: 'border-ink/20 bg-butter/60',
    })
  }
  if (annotations?.consequentialHint) {
    annotationChips.push({
      key: 'consequential',
      label: mk ? 'Последична акција' : 'Consequential',
      icon: TriangleAlert,
      tone: 'border-danger/30 bg-peachblock/70',
    })
  }
  if (annotations?.debugging) {
    annotationChips.push({
      key: 'debugging',
      label: mk ? 'За дебагирање' : 'Debugging',
      icon: Blocks,
      tone: 'border-ink/20 bg-lilacblock/60',
    })
  }

  const handleExecute = async (): Promise<void> => {
    setArgError(null)
    const trimmed = argsText.trim()
    let parsed: unknown
    try {
      parsed = trimmed === '' ? {} : JSON.parse(trimmed)
    } catch (error) {
      setArgError(
        mk ? `Невалиден JSON: ${errorMessage(error)}` : `Invalid JSON: ${errorMessage(error)}`,
      )
      return
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      setArgError(
        mk
          ? 'Аргументите мора да бидат JSON објект, на пример {"query":"bmw"}.'
          : 'Arguments must be a JSON object, for example {"query":"bmw"}.',
      )
      return
    }
    const mc = typeof document === 'undefined' ? undefined : document.modelContext
    if (!mc) {
      setResult({
        ok: false,
        text: mk ? 'WebMCP не е достапен во моментов.' : 'WebMCP is not available right now.',
        durationMs: 0,
        time: new Date().toLocaleTimeString(mk ? 'mk-MK' : 'en-GB'),
      })
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, EXECUTE_TIMEOUT_MS)
    const startedAt = Date.now()
    setRunning(true)
    setResult(null)
    try {
      const raw = await mc.executeTool(tool, parsed, {
        signal: controller.signal,
      })
      if (!mountedRef.current || controller.signal.aborted) return
      const normalized = normalizeToolResult(raw)
      setResult({
        ok: normalized.ok,
        text: normalized.text,
        durationMs: Date.now() - startedAt,
        time: new Date().toLocaleTimeString(mk ? 'mk-MK' : 'en-GB'),
      })
    } catch (error) {
      if (!mountedRef.current) return
      if (controller.signal.aborted && !timedOut) return
      setResult({
        ok: false,
        text: timedOut
          ? mk
            ? `Извршувањето е прекинато по ${EXECUTE_TIMEOUT_MS / 1000} секунди.`
            : `Execution was cancelled after ${EXECUTE_TIMEOUT_MS / 1000} seconds.`
          : errorMessage(error),
        durationMs: Date.now() - startedAt,
        time: new Date().toLocaleTimeString(mk ? 'mk-MK' : 'en-GB'),
      })
    } finally {
      clearTimeout(timer)
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setRunning(false)
    }
  }

  return (
    <article className="border-ink bg-surface shadow-card overflow-hidden rounded-[24px] border-2">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
        <span className="border-ink bg-butter grid size-11 shrink-0 place-items-center rounded-2xl border-2">
          <Wrench aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg leading-snug font-extrabold tracking-[-0.02em]">
              {tool.title || tool.name}
            </h3>
            <span className="border-ink/15 bg-canvas text-muted rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold">
              #{String(index + 1).padStart(2, '0')}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <code className="border-ink/15 bg-canvas text-ink rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold">
              {tool.name}
            </code>
            <span className="text-muted inline-flex items-center gap-1 text-xs font-semibold">
              <Blocks aria-hidden="true" className="size-3.5" />
              {mk ? 'WebMCP алатка' : 'WebMCP tool'}
            </span>
          </div>
          <p className="text-ink/80 mt-3 max-w-[72ch] text-sm leading-relaxed">
            {tool.description}
          </p>
          {annotationChips.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {annotationChips.map((chip) => {
                const ChipIcon = chip.icon
                return (
                  <li
                    key={chip.key}
                    className={cn(
                      'text-ink inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold',
                      chip.tone,
                    )}
                  >
                    <ChipIcon aria-hidden="true" className="size-3.5" />
                    {chip.label}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="border-ink/10 border-t p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={showSchemas}
            aria-controls={`${argsId}-schemas`}
            onClick={() => setShowSchemas((value) => !value)}
            className="border-ink bg-canvas text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
          >
            <Braces aria-hidden="true" className="size-4" />
            {showSchemas
              ? mk
                ? 'Скрий шеми'
                : 'Hide schemas'
              : mk
                ? 'Прикажи шеми'
                : 'Show schemas'}
            {showSchemas ? (
              <ChevronUp aria-hidden="true" className="size-4" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-4" />
            )}
          </button>
          <span className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
            <Info aria-hidden="true" className="size-3.5" />
            {mk ? 'Влезна и излезна JSON шема' : 'Input and output JSON schema'}
          </span>
        </div>

        {showSchemas && (
          <div id={`${argsId}-schemas`} className="mt-4 grid gap-4 lg:grid-cols-2">
            <SchemaBlock
              title={mk ? 'Влезна шема' : 'Input schema'}
              emptyLabel={mk ? 'Нема дефинирана влезна шема.' : 'No input schema defined.'}
              schema={tool.inputSchema}
              icon={Braces}
              tone="bg-skyblock/60"
              mk={mk}
            />
            <SchemaBlock
              title={mk ? 'Излезна шема' : 'Output schema'}
              emptyLabel={mk ? 'Нема дефинирана излезна шема.' : 'No output schema defined.'}
              schema={tool.outputSchema}
              icon={FileJson}
              tone="bg-mintblock/60"
              mk={mk}
            />
          </div>
        )}

        <div className="mt-5">
          <label
            htmlFor={argsId}
            className="text-ink flex items-center gap-1.5 text-sm font-extrabold"
          >
            <Terminal aria-hidden="true" className="text-cobalt size-4" />
            {mk ? 'JSON аргументи' : 'JSON arguments'}
          </label>
          <textarea
            id={argsId}
            value={argsText}
            onChange={(event) => setArgsText(event.target.value)}
            rows={4}
            spellCheck={false}
            aria-invalid={argError ? true : undefined}
            aria-describedby={argError ? errorId : undefined}
            className="border-ink/20 bg-canvas text-ink focus-visible:border-cobalt mt-2 w-full resize-y rounded-2xl border-2 p-3.5 font-mono text-xs leading-relaxed sm:text-sm"
          />
          {argError && (
            <p
              id={errorId}
              role="alert"
              className="text-danger mt-2 flex items-start gap-1.5 text-sm font-semibold"
            >
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">{argError}</span>
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void handleExecute()
              }}
              disabled={running}
              className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              {running ? (
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <Play aria-hidden="true" className="size-4" />
              )}
              {running ? (mk ? 'Се извршува…' : 'Running…') : mk ? 'Изврши алатка' : 'Run tool'}
            </button>
            <button
              type="button"
              onClick={() => {
                setArgsText('{}')
                setArgError(null)
              }}
              disabled={running}
              className="border-ink/20 bg-surface text-ink hover:bg-butter inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RotateCw aria-hidden="true" className="size-4" />
              {mk ? 'Ресетирај' : 'Reset'}
            </button>
            <span className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
              <Clock aria-hidden="true" className="size-3.5" />
              {mk ? 'тајмаут 20 сек' : '20 s timeout'}
            </span>
          </div>

          <div aria-live="polite" className="mt-4">
            {result && (
              <div
                className={cn(
                  'rounded-2xl border-2 p-4',
                  result.ok
                    ? 'border-success/40 bg-mintblock/40'
                    : 'border-danger/40 bg-peachblock/50',
                )}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm font-extrabold">
                  {result.ok ? (
                    <CheckCircle2 aria-hidden="true" className="text-success size-4 shrink-0" />
                  ) : (
                    <XCircle aria-hidden="true" className="text-danger size-4 shrink-0" />
                  )}
                  <span>
                    {result.ok
                      ? mk
                        ? 'Успешно извршување'
                        : 'Execution succeeded'
                      : mk
                        ? 'Извршувањето не успеа'
                        : 'Execution failed'}
                  </span>
                  <span className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Clock aria-hidden="true" className="size-3.5" />
                    {mk ? `${result.durationMs} мс` : `${result.durationMs} ms`} · {result.time}
                  </span>
                </div>
                <pre className="bg-ink text-canvas mt-3 max-h-80 overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                  {result.text}
                </pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

function SchemaBlock({
  title,
  emptyLabel,
  schema,
  icon: Icon,
  tone,
  mk,
}: {
  title: string
  emptyLabel: string
  schema: object | null
  icon: LucideIcon
  tone: string
  mk: boolean
}): ReactNode {
  const { copied, copy } = useCopyFeedback()
  const text = schema ? (JSON.stringify(schema, null, 2) ?? '{}') : ''

  return (
    <section className="border-ink/10 bg-canvas/50 flex min-w-0 flex-col rounded-2xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-extrabold">
          <span
            className={cn(
              'text-ink grid size-8 place-items-center rounded-xl border border-ink/10',
              tone,
            )}
          >
            <Icon aria-hidden="true" className="size-4" />
          </span>
          {title}
        </h4>
        {schema && (
          <button
            type="button"
            onClick={() => {
              void copy(text)
            }}
            aria-label={
              copied
                ? `${title}: ${mk ? 'копирано' : 'copied'}`
                : `${mk ? 'Копирај' : 'Copy'} ${title}`
            }
            className="border-ink/20 bg-surface text-ink hover:bg-butter inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors"
          >
            {copied ? (
              <Check aria-hidden="true" className="text-success size-3.5" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
            {copied ? (mk ? 'Копирано' : 'Copied') : mk ? 'Копирај' : 'Copy'}
          </button>
        )}
      </div>
      {schema ? (
        <pre className="bg-ink text-canvas mt-3 max-h-72 overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed">
          {text}
        </pre>
      ) : (
        <p className="text-muted mt-3 flex items-center gap-2 text-xs font-semibold">
          <Info aria-hidden="true" className="size-4 shrink-0" />
          {emptyLabel}
        </p>
      )}
    </section>
  )
}
