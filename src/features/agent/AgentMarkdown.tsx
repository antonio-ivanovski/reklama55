import { Fragment, type ReactNode } from 'react'

import { AgentListingCard, AgentListingChip } from './AgentListingCard'
import {
  LISTING_REF_LINE,
  listingRefIds,
  stripPartialListingRef,
  useAgentListingRefs,
  type AgentListingRefs,
} from './listing-refs'

function isSafeHref(href: string): boolean {
  return (
    href.startsWith('/mk/') ||
    href.startsWith('/en/') ||
    href === '/mk' ||
    href === '/en' ||
    href.startsWith('/mk?') ||
    href.startsWith('/en?') ||
    href.startsWith('https://reklama5.mk/')
  )
}

function UnresolvedListingRef({ id, refs }: { id: number; refs: AgentListingRefs | null }) {
  if (!refs) return <>#{id}</>
  return (
    <a
      href={`/${refs.locale}/ad/${id}`}
      className="text-cobalt hover:text-cobalt-deep font-bold underline underline-offset-2"
    >
      #{id}
    </a>
  )
}

function renderListingRef(id: number, key: string, refs: AgentListingRefs | null): ReactNode {
  const item = refs?.index.get(id)
  if (!refs || !item) return <UnresolvedListingRef key={key} id={id} refs={refs} />
  return (
    <AgentListingChip
      key={key}
      item={item}
      locale={refs.locale}
      displayCurrency={refs.displayCurrency}
    />
  )
}

function renderInline(
  text: string,
  keyPrefix: string,
  refs: AgentListingRefs | null = null,
): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\[\[ad:\d{1,12}\]\]|\*\*[^*]+\*\*|`[^`]+`|\[[^\]\n]+\]\([^)\s]+\))/g
  let lastIndex = 0
  let matchIndex = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start))
    const token = match[0]
    const key = `${keyPrefix}-${matchIndex}`
    matchIndex += 1
    if (token.startsWith('[[ad:')) {
      nodes.push(renderListingRef(Number(token.slice(5, -2)), key, refs))
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="border-ink/15 bg-canvas text-ink rounded-md border px-1 py-0.5 font-mono text-[0.9em]"
        >
          {token.slice(1, -1)}
        </code>,
      )
    } else {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
      if (linkMatch) {
        const label = linkMatch[1] ?? ''
        const href = linkMatch[2] ?? ''
        if (isSafeHref(href)) {
          const external = href.startsWith('https://')
          nodes.push(
            <a
              key={key}
              href={href}
              {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              className="text-cobalt hover:text-cobalt-deep font-bold underline underline-offset-2"
            >
              {label}
            </a>,
          )
        } else {
          nodes.push(<Fragment key={key}>{label}</Fragment>)
        }
      } else {
        nodes.push(token)
      }
    }
    lastIndex = start + token.length
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

function renderParagraphLines(
  text: string,
  keyPrefix: string,
  refs: AgentListingRefs | null,
): ReactNode[] {
  const lines = text.split('\n')
  const nodes: ReactNode[] = []
  lines.forEach((line, index) => {
    if (index > 0) nodes.push(<br key={`${keyPrefix}-br-${index}`} />)
    nodes.push(...renderInline(line, `${keyPrefix}-line-${index}`, refs))
  })
  return nodes
}

/** Strips the reference and leading/trailing separators, leaving the reason text. */
function pickNote(item: string): string {
  return item
    .replace(/\[\[ad:\d{1,12}\]\]/, ' ')
    .replace(/^[\s—–:,-]+|[\s—–:,-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
}

function ListingRefCards({
  ids,
  refs,
  keyPrefix,
}: {
  ids: number[]
  refs: AgentListingRefs | null
  keyPrefix: string
}) {
  const resolved = refs ? ids.flatMap((id) => refs.index.get(id) ?? []) : []
  const missing = ids.filter((id) => !refs?.index.has(id))
  return (
    <>
      {resolved.length > 0 && refs ? (
        <div className={resolved.length > 1 ? 'grid gap-2.5 lg:grid-cols-2' : undefined}>
          {resolved.map((item) => (
            <AgentListingCard
              key={`${keyPrefix}-${item.id}`}
              item={item}
              locale={refs.locale}
              displayCurrency={refs.displayCurrency}
            />
          ))}
        </div>
      ) : null}
      {missing.length > 0 ? (
        <p>
          {missing.map((id, index) => (
            <Fragment key={`${keyPrefix}-missing-${id}`}>
              {index > 0 ? ', ' : null}
              <UnresolvedListingRef id={id} refs={refs} />
            </Fragment>
          ))}
        </p>
      ) : null}
    </>
  )
}

/**
 * Renders list items. An item that references exactly one known listing
 * becomes a pick card with the assistant's reason; consecutive picks group
 * into one card list, other items stay ordinary bullets.
 */
function renderListItems(
  items: string[],
  ordered: boolean,
  keyPrefix: string,
  refs: AgentListingRefs | null,
): ReactNode[] {
  const nodes: ReactNode[] = []
  let run: { kind: 'pick' | 'text'; items: { text: string; index: number }[] } | null = null
  const flush = () => {
    if (!run) return
    const current = run
    run = null
    const runKey = `${keyPrefix}-${current.items[0]?.index ?? 0}`
    if (current.kind === 'pick' && refs) {
      nodes.push(
        <ul key={`picks-${runKey}`} className="grid list-none gap-2.5 p-0">
          {current.items.map(({ text, index }) => {
            const id = listingRefIds(text)[0] ?? 0
            const item = refs.index.get(id)
            if (!item) return null
            const note = pickNote(text)
            return (
              <li key={`pick-${runKey}-${index}`}>
                <AgentListingCard
                  item={item}
                  locale={refs.locale}
                  displayCurrency={refs.displayCurrency}
                  note={note ? renderInline(note, `pick-${runKey}-${index}`, refs) : undefined}
                />
              </li>
            )
          })}
        </ul>,
      )
      return
    }
    const ListTag = ordered ? 'ol' : 'ul'
    nodes.push(
      <ListTag
        key={`list-${runKey}`}
        start={ordered ? (current.items[0]?.index ?? 0) + 1 : undefined}
        className={`${ordered ? 'list-decimal' : 'list-disc'} space-y-1 pl-5`}
      >
        {current.items.map(({ text, index }) => (
          <li key={`item-${runKey}-${index}`}>
            {renderInline(text, `item-${runKey}-${index}`, refs)}
          </li>
        ))}
      </ListTag>,
    )
  }
  items.forEach((text, index) => {
    const ids = listingRefIds(text)
    const kind = ids.length === 1 && refs?.index.has(ids[0] ?? 0) ? 'pick' : 'text'
    if (run?.kind !== kind) flush()
    run ??= { kind, items: [] }
    run.items.push({ text, index })
  })
  flush()
  return nodes
}

export function AgentMarkdown({ text, className }: { text: string; className?: string }) {
  const refs = useAgentListingRefs()
  const normalized = stripPartialListingRef(text.replace(/\r\n?/g, '\n').trim()).trim()
  if (!normalized) return null
  const blocks = normalized.split(/\n{2,}/)
  return (
    <div className={className ?? 'space-y-2.5 text-sm leading-relaxed sm:text-[15px]'}>
      {blocks.map((rawBlock, blockIndex) => {
        const block = rawBlock.trim()
        if (!block) return null
        const lines = block.split('\n')
        const heading = /^#{1,4}\s+(.*)$/.exec(block)
        if (heading && lines.length === 1) {
          return (
            <p key={`block-${blockIndex}`} className="font-extrabold tracking-[-0.01em]">
              {renderInline(heading[1] ?? '', `heading-${blockIndex}`, refs)}
            </p>
          )
        }
        const nodes: ReactNode[] = []
        let lineIndex = 0
        while (lineIndex < lines.length) {
          const line = lines[lineIndex] ?? ''
          const bulletMatch = /^\s*[-*]\s+(.*)$/.exec(line)
          const numberedMatch = /^\s*\d+[.)]\s+(.*)$/.exec(line)
          if (bulletMatch || numberedMatch) {
            const ordered = Boolean(numberedMatch)
            const items: string[] = []
            const startIndex = lineIndex
            while (lineIndex < lines.length) {
              const current = lines[lineIndex] ?? ''
              const match = ordered
                ? /^\s*\d+[.)]\s+(.*)$/.exec(current)
                : /^\s*[-*]\s+(.*)$/.exec(current)
              if (!match) break
              items.push(match[1] ?? '')
              lineIndex += 1
            }
            nodes.push(...renderListItems(items, ordered, `list-${blockIndex}-${startIndex}`, refs))
            continue
          }
          const lineHeading = /^#{1,4}\s+(.*)$/.exec(line)
          if (lineHeading) {
            nodes.push(
              <p
                key={`heading-${blockIndex}-${lineIndex}`}
                className="font-extrabold tracking-[-0.01em]"
              >
                {renderInline(lineHeading[1] ?? '', `heading-${blockIndex}-${lineIndex}`, refs)}
              </p>,
            )
            lineIndex += 1
            continue
          }
          if (LISTING_REF_LINE.test(line)) {
            nodes.push(
              <ListingRefCards
                key={`refs-${blockIndex}-${lineIndex}`}
                ids={listingRefIds(line)}
                refs={refs}
                keyPrefix={`refs-${blockIndex}-${lineIndex}`}
              />,
            )
            lineIndex += 1
            continue
          }
          const paragraphLines: string[] = []
          const startIndex = lineIndex
          while (lineIndex < lines.length) {
            const current = lines[lineIndex] ?? ''
            if (
              /^\s*[-*]\s+/.test(current) ||
              /^\s*\d+[.)]\s+/.test(current) ||
              /^#{1,4}\s+/.test(current) ||
              LISTING_REF_LINE.test(current)
            ) {
              break
            }
            paragraphLines.push(current)
            lineIndex += 1
          }
          nodes.push(
            <p key={`paragraph-${blockIndex}-${startIndex}`}>
              {renderParagraphLines(
                paragraphLines.join('\n'),
                `paragraph-${blockIndex}-${startIndex}`,
                refs,
              )}
            </p>,
          )
        }
        return <Fragment key={`block-${blockIndex}`}>{nodes}</Fragment>
      })}
    </div>
  )
}
