import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { useEffect, useMemo } from 'react'

import { validateAgentSearch } from '#/lib/agent/route-context'

import { AgentFullChatView } from './AgentFullChatView'
import { AgentMiniChatView } from './AgentMiniChatView'
import {
  agentListingFromRouteMatches,
  fetchAgentListingInfo,
  matchingListing,
  type AgentListingInfo,
} from './listing-context'
import { useAgentChat, type AgentChatPageProps } from './use-agent-chat'

export type { AgentChatPageProps } from './use-agent-chat'

export function AgentChatPage(props: AgentChatPageProps) {
  const chat = useAgentChat(props)
  const mode = props.mode ?? 'full'
  const matches = useRouterState({ select: (state) => state.matches })
  const routeAdId = useRouterState({
    select: (state) => validateAgentSearch(state.location.search).ad,
  })
  const queryClient = useQueryClient()
  const adId = chat.context?.adId
  const liveListing = useMemo(
    () => (adId === undefined ? null : agentListingFromRouteMatches(matches, adId)),
    [adId, matches],
  )
  const queryKey = useMemo(() => ['agent-listing', adId ?? -1] as const, [adId])

  // Keep the bounded query cache in sync with live route loader data so a
  // route title/category update survives the expansion to the full chat route.
  useEffect(() => {
    if (!liveListing) return
    const cached = queryClient.getQueryData<AgentListingInfo | null>(queryKey)
    if (
      cached &&
      cached.id === liveListing.id &&
      cached.title === liveListing.title &&
      cached.topic === liveListing.topic
    ) {
      return
    }
    queryClient.setQueryData<AgentListingInfo | null>(queryKey, liveListing)
  }, [liveListing, queryClient, queryKey])

  const listingQuery = useQuery({
    queryKey,
    queryFn: async ({ signal }) =>
      adId === undefined ? null : await fetchAgentListingInfo(adId, signal),
    initialData: liveListing ?? undefined,
    enabled:
      mode === 'full' &&
      adId !== undefined &&
      routeAdId === adId &&
      !liveListing &&
      typeof window !== 'undefined',
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const listing = matchingListing(liveListing ?? listingQuery.data, adId)

  if (mode === 'hidden') return null

  if (mode === 'mini') {
    return (
      <AgentMiniChatView
        locale={props.locale}
        chat={chat}
        listing={listing}
        onMinimize={props.onMinimize}
        onExpand={props.onExpand}
      />
    )
  }

  return <AgentFullChatView locale={props.locale} chat={chat} listing={listing} />
}
