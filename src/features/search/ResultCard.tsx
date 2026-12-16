import { AdCard } from '#/components/AdCard'
import { cn } from '#/lib/cn'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'

import { useLazyRowEnrichment } from './row-enrichment-provider'

interface ResultCardProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  className?: string
  showCategory?: boolean
  initialEnrichment?: RowEnrichment
}

/** Grid card wired to the same lazy enrichment as search rows. */
export function ResultCard({
  ad,
  locale,
  priority = false,
  className,
  showCategory = true,
  initialEnrichment,
}: ResultCardProps) {
  const { ref, enrichment, loading } = useLazyRowEnrichment(ad.id, initialEnrichment)

  return (
    <div ref={ref} className={cn('flex min-w-0 flex-col', className)}>
      <AdCard
        ad={ad}
        locale={locale}
        priority={priority}
        showCategory={showCategory}
        enrichment={enrichment}
        enrichmentLoading={loading}
        className="flex-1"
      />
    </div>
  )
}
