import { AdCard } from '#/components/AdCard'
import { cn } from '#/lib/cn'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'

import { useLazyRowEnrichment } from './row-enrichment-provider'
import { SimilarResults, type SimilarActionTrigger } from './SimilarResults'

interface ResultCardProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  className?: string
  initialEnrichment?: RowEnrichment
  /** Opts search-grid cards into the lazy Similar action; other surfaces stay plain. */
  showSimilar?: boolean
  /** Localized verified match labels from a similar-listings query. */
  similarMatches?: readonly string[]
}

/** Grid card wired to the same lazy enrichment as search rows. */
export function ResultCard({
  ad,
  locale,
  priority = false,
  className,
  initialEnrichment,
  showSimilar = false,
  similarMatches,
}: ResultCardProps) {
  const { ref, enrichment, loading } = useLazyRowEnrichment(ad.id, initialEnrichment)

  function renderCard(similarAction?: SimilarActionTrigger) {
    return (
      <div ref={ref} className={cn('flex min-w-0 flex-col', className)}>
        <AdCard
          ad={ad}
          locale={locale}
          priority={priority}
          enrichment={enrichment}
          enrichmentLoading={loading}
          className="flex-1"
          similarAction={similarAction}
          similarMatches={similarMatches}
        />
      </div>
    )
  }

  if (!showSimilar) return renderCard()

  return (
    <SimilarResults adId={ad.id} locale={locale} layout="card">
      {(similarAction) => renderCard(similarAction)}
    </SimilarResults>
  )
}
