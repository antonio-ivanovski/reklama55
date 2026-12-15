import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { ListingRow } from '#/components/ListingRow'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'

import { enrichmentQueryKey } from './use-row-enrichments'

interface ResultRowProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  initialEnrichment?: RowEnrichment
  requestEnrichment: (id: number) => void
  showCategory?: boolean
  actions?: ReactNode
}

export function ResultRow({
  ad,
  locale,
  priority = false,
  initialEnrichment,
  requestEnrichment,
  showCategory = true,
  actions,
}: ResultRowProps) {
  const queryClient = useQueryClient()
  const key = enrichmentQueryKey(ad.id)
  const cachedInitial = queryClient.getQueryData<RowEnrichment | null>(key) ?? initialEnrichment
  const query = useQuery<RowEnrichment | null>({
    queryKey: key,
    queryFn: () => Promise.resolve(null),
    enabled: false,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    ...(cachedInitial !== undefined ? { initialData: cachedInitial } : {}),
  })
  const enrichment = query.data ?? initialEnrichment ?? null
  const hasResolved = query.data !== undefined || initialEnrichment !== undefined
  const [triggered, setTriggered] = useState(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (hasResolved || triggered) return
    const trigger = () => {
      setTriggered(true)
      requestEnrichment(ad.id)
    }
    if (typeof IntersectionObserver === 'undefined') {
      trigger()
      return
    }
    const node = wrapperRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            trigger()
            observer.disconnect()
            break
          }
        }
      },
      { rootMargin: '400px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [ad.id, hasResolved, requestEnrichment, triggered])

  return (
    <div ref={wrapperRef}>
      <ListingRow
        ad={ad}
        locale={locale}
        priority={priority}
        enrichment={enrichment}
        enrichmentLoading={!enrichment && !hasResolved && triggered}
        showCategory={showCategory}
        actions={actions}
      />
    </div>
  )
}
