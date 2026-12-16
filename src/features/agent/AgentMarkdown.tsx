import { Fragment, type ReactNode } from 'react'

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

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]\n]+\]\([^)\s]+\))/g
  let lastIndex = 0
  let matchIndex = 0
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start))
    const token = match[0]
    const key = `${keyPrefix}-${matchIndex}`
    matchIndex += 1
    if (token.startsWith('**') && token.endsWith('**')) {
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

function renderParagraphLines(text: string, keyPrefix: string): ReactNode[] {
  const lines = text.split('\n')
  const nodes: ReactNode[] = []
  lines.forEach((line, index) => {
    if (index > 0) nodes.push(<br key={`${keyPrefix}-br-${index}`} />)
    nodes.push(...renderInline(line, `${keyPrefix}-line-${index}`))
  })
  return nodes
}

export function AgentMarkdown({ text, className }: { text: string; className?: string }) {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return null
  const blocks = normalized.split(/\n{2,}/)
  return (
    <div className={className ?? 'space-y-2.5 text-sm leading-relaxed sm:text-[15px]'}>
      {blocks.map((rawBlock, blockIndex) => {
        const block = rawBlock.trim()
        if (!block) return null
        const lines = block.split('\n')
        const bulletLines = lines
          .map((line) => /^\s*[-*]\s+(.*)$/.exec(line)?.[1])
          .filter((value): value is string => value !== undefined)
        if (bulletLines.length === lines.length && bulletLines.length > 0) {
          return (
            <ul key={`block-${blockIndex}`} className="list-disc space-y-1 pl-5">
              {bulletLines.map((line, index) => (
                <li key={`bullet-${blockIndex}-${index}`}>
                  {renderInline(line, `bullet-${blockIndex}-${index}`)}
                </li>
              ))}
            </ul>
          )
        }
        const numberedLines = lines
          .map((line) => /^\s*\d+[.)]\s+(.*)$/.exec(line)?.[1])
          .filter((value): value is string => value !== undefined)
        if (numberedLines.length === lines.length && numberedLines.length > 0) {
          return (
            <ol key={`block-${blockIndex}`} className="list-decimal space-y-1 pl-5">
              {numberedLines.map((line, index) => (
                <li key={`number-${blockIndex}-${index}`}>
                  {renderInline(line, `number-${blockIndex}-${index}`)}
                </li>
              ))}
            </ol>
          )
        }
        const heading = /^#{1,4}\s+(.*)$/.exec(block)
        if (heading && lines.length === 1) {
          return (
            <p key={`block-${blockIndex}`} className="font-extrabold tracking-[-0.01em]">
              {renderInline(heading[1] ?? '', `heading-${blockIndex}`)}
            </p>
          )
        }
        return (
          <p key={`block-${blockIndex}`}>
            {renderParagraphLines(block, `paragraph-${blockIndex}`)}
          </p>
        )
      })}
    </div>
  )
}
