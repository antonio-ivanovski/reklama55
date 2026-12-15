import { useMemo } from 'react'

import { useAgentTool } from '#/lib/agent/use-agent-tool'
import type { AdDetail, Locale } from '#/lib/domain'
import { getLocalSnapshot } from '#/lib/local-store'

import { createGetCurrentAdTool, createRevealSellerContactTool } from './tools'

interface AdAgentToolsProps {
  locale: Locale
  ad: AdDetail
  revealContact: () => Promise<void> | void
}

/** Registers the ad-detail WebMCP tools for the open listing and contact reveal. */
export function AdAgentTools({ locale, ad, revealContact }: AdAgentToolsProps) {
  const tools = useMemo(
    () => ({
      currentAd: createGetCurrentAdTool({ locale, ad, getSnapshot: getLocalSnapshot }),
      revealContact: createRevealSellerContactTool({ ad, revealContact }),
    }),
    [locale, ad, revealContact],
  )
  useAgentTool(tools.currentAd)
  useAgentTool(tools.revealContact)
  return null
}
