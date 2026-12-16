import type { ReactNode } from 'react'

import { ListingRow } from '#/components/ListingRow'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'

import { useLazyRowEnrichment } from './row-enrichment-provider'
import { SimilarResults } from './SimilarResults'

interface ResultRowProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  initialEnrichment?: RowEnrichment
  showCategory?: boolean
  actions?: ReactNode
}

export function ResultRow({
  ad,
  locale,
  priority = false,
  initialEnrichment,
  showCategory = true,
  actions,
}: ResultRowProps) {
  const { ref, enrichment, loading } = useLazyRowEnrichment(ad.id, initialEnrichment)

  return (
    <SimilarResults adId={ad.id} locale={locale} layout="row">
      {(similarTrigger) => (
        <div ref={ref}>
          <ListingRow
            ad={ad}
            locale={locale}
            priority={priority}
            enrichment={enrichment}
            enrichmentLoading={loading}
            showCategory={showCategory}
            actions={actions}
            similarAction={similarTrigger}
          />
        </div>
      )}
    </SimilarResults>
  )
}
