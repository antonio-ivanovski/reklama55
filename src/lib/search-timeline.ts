import type { AdSummary, SearchHiddenSegment, SearchTimelineEntry } from './domain'

export type SearchTimelineSlot =
  | { kind: 'ad'; ad: AdSummary }
  | { kind: 'hidden'; segment: SearchHiddenSegment }

export interface SearchTimelineSections {
  promoted: SearchTimelineSlot[]
  organic: SearchTimelineSlot[]
  orphanHidden: SearchHiddenSegment[]
  promotedAds: AdSummary[]
  organicAds: AdSummary[]
  visibleCount: number
}

export function searchTimelineSlotKey(slot: SearchTimelineSlot): string {
  return slot.kind === 'ad' ? `ad-${slot.ad.id}` : `hidden-${slot.segment.cursor}`
}

/**
 * Appends a new stream batch while keeping one copy per visible ad id and
 * preserving a promoted copy over an earlier organic duplicate. Hidden segment
 * descriptors are kept in timeline order and deduped by their cursor.
 */
export function mergeSearchTimelineEntries(
  current: readonly SearchTimelineEntry[],
  incoming: readonly SearchTimelineEntry[],
): SearchTimelineEntry[] {
  const merged: SearchTimelineEntry[] = current.map((entry) =>
    entry.kind === 'ad' ? { kind: 'ad', ad: entry.ad } : { ...entry },
  )
  const adIndexes = new Map<number, number>()
  const hiddenCursors = new Set<string>()
  for (let index = 0; index < merged.length; index += 1) {
    const entry = merged[index]
    if (!entry) continue
    if (entry.kind === 'ad') adIndexes.set(entry.ad.id, index)
    else hiddenCursors.add(entry.cursor)
  }

  for (const entry of incoming) {
    if (entry.kind === 'hidden') {
      if (hiddenCursors.has(entry.cursor)) continue
      hiddenCursors.add(entry.cursor)
      merged.push({ kind: 'hidden', count: entry.count, cursor: entry.cursor })
      continue
    }
    const existingIndex = adIndexes.get(entry.ad.id)
    if (existingIndex !== undefined) {
      const existing = merged[existingIndex]
      if (existing?.kind === 'ad' && !existing.ad.badges.promoted && entry.ad.badges.promoted) {
        merged[existingIndex] = { kind: 'ad', ad: entry.ad }
      }
      continue
    }
    adIndexes.set(entry.ad.id, merged.length)
    merged.push({ kind: 'ad', ad: entry.ad })
  }
  return merged
}

/**
 * Splits a source-ordered stream timeline into promoted and organic sections
 * while preserving one copy per visible ad id (promoted copy preferred) and
 * placing each collapsed hidden segment at the slot before its next visible
 * entry (trailing segments after the last visible entry's section). If a batch
 * has no visible ads, hidden segments are returned in `orphanHidden`.
 */
export function splitSearchTimeline(
  timeline: readonly SearchTimelineEntry[],
): SearchTimelineSections {
  const promotedIndexes = new Map<number, number>()
  const firstIndexes = new Map<number, number>()
  for (let index = 0; index < timeline.length; index += 1) {
    const entry = timeline[index]
    if (!entry || entry.kind !== 'ad') continue
    if (!firstIndexes.has(entry.ad.id)) firstIndexes.set(entry.ad.id, index)
    if (entry.ad.badges.promoted && !promotedIndexes.has(entry.ad.id)) {
      promotedIndexes.set(entry.ad.id, index)
    }
  }
  const chosenIndexes = new Map<number, number>()
  for (const [id, index] of firstIndexes) chosenIndexes.set(id, index)
  for (const [id, index] of promotedIndexes) chosenIndexes.set(id, index)

  const promoted: SearchTimelineSlot[] = []
  const organic: SearchTimelineSlot[] = []
  const promotedAds: AdSummary[] = []
  const organicAds: AdSummary[] = []
  let pendingHidden: SearchHiddenSegment[] = []
  let lastSection: 'promoted' | 'organic' | null = null

  const pushHidden = (target: SearchTimelineSlot[], segments: SearchHiddenSegment[]): void => {
    for (const segment of segments) target.push({ kind: 'hidden', segment })
  }

  for (let index = 0; index < timeline.length; index += 1) {
    const entry = timeline[index]
    if (!entry) continue
    if (entry.kind === 'hidden') {
      pendingHidden.push(entry)
      continue
    }
    if (chosenIndexes.get(entry.ad.id) !== index) continue
    const section = entry.ad.badges.promoted ? 'promoted' : 'organic'
    const target = section === 'promoted' ? promoted : organic
    if (pendingHidden.length > 0) {
      pushHidden(target, pendingHidden)
      pendingHidden = []
    }
    target.push({ kind: 'ad', ad: entry.ad })
    if (section === 'promoted') promotedAds.push(entry.ad)
    else organicAds.push(entry.ad)
    lastSection = section
  }

  let orphanHidden: SearchHiddenSegment[] = []
  if (pendingHidden.length > 0) {
    if (lastSection === 'promoted') pushHidden(promoted, pendingHidden)
    else if (lastSection === 'organic') pushHidden(organic, pendingHidden)
    else orphanHidden = pendingHidden
  }

  return {
    promoted,
    organic,
    orphanHidden,
    promotedAds,
    organicAds,
    visibleCount: promotedAds.length + organicAds.length,
  }
}

/** Visible ads in displayed order (promoted first, then organic), deduped by id. */
export function visibleTimelineAds(timeline: readonly SearchTimelineEntry[]): AdSummary[] {
  const sections = splitSearchTimeline(timeline)
  return [...sections.promotedAds, ...sections.organicAds]
}
