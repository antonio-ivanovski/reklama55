import { serializeJsonLd } from '#/lib/seo'

export interface JsonLdProps {
  data: unknown
}

function entriesOf(data: unknown): unknown[] {
  if (Array.isArray(data)) {
    const list: unknown[] = data
    return list.filter((entry) => entry !== null && entry !== undefined)
  }
  return data === null || data === undefined ? [] : [data]
}

function entryType(entry: unknown): string {
  if (typeof entry === 'object' && entry !== null && '@type' in entry) {
    const type = (entry as { '@type'?: unknown })['@type']
    if (typeof type === 'string') return type
  }
  return 'item'
}

/**
 * Server-rendered JSON-LD block(s). Accepts one node or an array of nodes and
 * emits one `<script type="application/ld+json">` per node with escaped JSON.
 */
export function JsonLd({ data }: JsonLdProps) {
  const entries = entriesOf(data)
  if (entries.length === 0) return null
  return (
    <>
      {entries.map((entry) => {
        const serialized = serializeJsonLd(entry)
        return (
          <script
            key={`${entryType(entry)}-${serialized}`}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: serialized }}
          />
        )
      })}
    </>
  )
}
