import { getToolName, isToolUIPart, type UIMessage } from 'ai'
import { createContext, useContext } from 'react'

import type { AgentListing } from '#/lib/agent/chat'
import type { DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'

import { isAgentAdResult, isAgentSearchResult, isAgentSimilarResult } from './AgentToolViews'

/** `[[ad:123]]` listing reference written by the assistant. */
export const LISTING_REF_PATTERN = /\[\[ad:(\d{1,12})\]\]/g
/** A line made only of listing references (optionally comma separated). */
export const LISTING_REF_LINE = /^\s*(?:\[\[ad:\d{1,12}\]\][\s,]*)+$/
/** Unfinished reference at the end of streaming text (`[[`, `[[ad:12`, `[[ad:12]`). */
const PARTIAL_TRAILING_REF = /\[\[(?:a(?:d(?::\d*)?)?)?\]?$/

export type AgentListingIndex = ReadonlyMap<number, AgentListing>

export interface AgentListingRefs {
  index: AgentListingIndex
  locale: Locale
  displayCurrency: DisplayCurrency
}

export const AgentListingRefsContext = createContext<AgentListingRefs | null>(null)

export function useAgentListingRefs(): AgentListingRefs | null {
  return useContext(AgentListingRefsContext)
}

/**
 * Collects every listing the conversation's tools actually returned. Only these
 * ids render as cards, so an invented reference never shows listing data.
 */
export function buildAgentListingIndex(messages: readonly UIMessage[]): Map<number, AgentListing> {
  const index = new Map<number, AgentListing>()
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const part of message.parts) {
      if (!isToolUIPart(part) || part.state !== 'output-available') continue
      const output: unknown = part.output
      const toolName = getToolName(part)
      if (toolName === 'search_ads' && isAgentSearchResult(output)) {
        for (const item of output.items) index.set(item.id, item)
      } else if (toolName === 'get_similar_ads' && isAgentSimilarResult(output)) {
        for (const item of output.items) index.set(item.id, item)
      } else if (toolName === 'get_ad' && isAgentAdResult(output)) {
        index.set(output.ad.id, output.ad)
      }
    }
  }
  return index
}

export function listingRefIds(text: string): number[] {
  return [...text.matchAll(LISTING_REF_PATTERN)].map((match) => Number(match[1]))
}

/** Hides an unfinished trailing reference so raw tokens never flash while streaming. */
export function stripPartialListingRef(text: string): string {
  return text.replace(PARTIAL_TRAILING_REF, '')
}
