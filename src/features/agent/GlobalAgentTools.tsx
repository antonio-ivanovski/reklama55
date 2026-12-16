import { useQueryClient } from '@tanstack/react-query'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

import { adDetailToSummary } from '#/components/AdActions'
import {
  appendToActiveSearchStream,
  getActiveSearchCriteriaKey,
} from '#/features/search/search-stream-controller'
import type { AccountSessionState } from '#/lib/account'
import { accountKeys } from '#/lib/account-client'
import type { ToolContext } from '#/lib/agent/define-tool'
import { useAgentTool, useToolsReady } from '#/lib/agent/use-agent-tool'
import type { Locale } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import {
  clearCompare,
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  getLocalSnapshot,
  toggleCompare,
  toggleSavedAd,
} from '#/lib/local-store'
import type { SearchUrlState } from '#/lib/search-params'
import { useLocalStoreHydrated } from '#/lib/use-local-store'
import {
  getAdPageData,
  getFilterSchemaData,
  getSearchPageData,
  getTaxonomyData,
  loadMoreSearchResults as fetchLoadMoreSearchResults,
} from '#/server/public.functions'

import {
  assertGlobalAgentActionAllowed,
  globalAgentToolAvailability,
  type GlobalAgentAction,
} from './browser-policy'
import {
  createCompareAdsTool,
  createOpenAdTool,
  createSearchAdsTool,
  createToggleSavedAdTool,
  type AdLookup,
  type SearchPageData,
} from './tools'

async function fetchTaxonomy(context: ToolContext) {
  const { taxonomy } = await getTaxonomyData({ signal: context.signal })
  return taxonomy
}

async function fetchSearchPageData(
  state: SearchUrlState,
  context: ToolContext,
): Promise<SearchPageData> {
  return await getSearchPageData({ data: state, signal: context.signal })
}

async function fetchFilterSchema(catId: number, context: ToolContext): Promise<FilterSchema> {
  const { schema } = await getFilterSchemaData({
    data: { catId },
    signal: context.signal,
  })
  return schema
}

const fetchAdPageData: AdLookup = async (id, context) => {
  return await getAdPageData({ data: { id }, signal: context.signal })
}

async function flushReactUi(): Promise<void> {
  try {
    flushSync(() => {})
  } catch {
    await Promise.resolve()
  }
}

function isSameSessionKey(key: readonly unknown[]): boolean {
  if (key.length !== accountKeys.session.length) return false
  return key.every((part, index) => part === accountKeys.session[index])
}

/**
 * Mirrors the account session already owned by AccountSavedSync from the
 * query cache without creating a fetch. Undefined means the session is not
 * confirmed yet (SSR, loading, or error), so local saves stay unavailable.
 */
function useCachedAccountSession(): AccountSessionState | undefined {
  const queryClient = useQueryClient()
  const subscribe = useCallback(
    (onChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (isSameSessionKey(event.query.queryKey)) onChange()
      }),
    [queryClient],
  )
  return useSyncExternalStore(
    subscribe,
    () => queryClient.getQueryData<AccountSessionState>(accountKeys.session),
    () => undefined,
  )
}

/**
 * Registers the global WebMCP tools (search, open, save, compare) once in the
 * locale layout. Registration is gated by route: posting/edit and account
 * routes keep all global tools off so agents cannot navigate away from unsaved
 * forms or mutate local lists there. Local saves require a confirmed guest
 * session. Renders nothing; the hooks mount and unmount registrations.
 */
export function GlobalAgentTools({ locale }: { locale: Locale }) {
  const navigate = useNavigate()
  const router = useRouter()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const queryClient = useQueryClient()
  const session = useCachedAccountSession()
  const hydrated = useLocalStoreHydrated()
  const [hydrationPromise] = useState<Promise<void> | null>(() =>
    typeof window === 'undefined' ? null : ensureLocalStoreHydrated(),
  )
  useToolsReady(hydrated ? null : hydrationPromise)

  const assertActionAllowed = useCallback(
    (action: GlobalAgentAction) => {
      assertGlobalAgentActionAllowed(action, {
        pathname: router.state.location.pathname,
        session: queryClient.getQueryData<AccountSessionState>(accountKeys.session),
      })
    },
    [queryClient, router],
  )

  const tools = useMemo(
    () => ({
      searchAds: createSearchAdsTool({
        locale,
        navigate: async (options) => {
          assertActionAllowed('navigation')
          await navigate({
            to: '/$locale/search',
            params: { locale },
            search: options.search,
          })
        },
        getTaxonomy: fetchTaxonomy,
        getSearchPageData: fetchSearchPageData,
        loadMoreSearchResults: async (input, context) =>
          await fetchLoadMoreSearchResults({ data: input, signal: context.signal }),
        getActiveSearchCriteriaKey: () => {
          if (router.state.location.pathname !== `/${locale}/search`) return null
          return getActiveSearchCriteriaKey()
        },
        appendSearchBatch: (criteriaKey, batch) => appendToActiveSearchStream(criteriaKey, batch),
        getFilterSchema: fetchFilterSchema,
      }),
      openAd: createOpenAdTool({
        locale,
        navigate: async (options) => {
          assertActionAllowed('navigation')
          await navigate({
            to: '/$locale/ad/$adId',
            params: { locale, adId: options.params.adId },
          })
        },
        getAdPageData: fetchAdPageData,
      }),
      toggleSaved: createToggleSavedAdTool({
        locale,
        getSnapshot: getLocalSnapshot,
        toggleSavedAd: (ad) => {
          assertActionAllowed('save')
          return toggleSavedAd(ad)
        },
        flushWrites: flushLocalStoreWrites,
        getAdPageData: fetchAdPageData,
        toSummary: adDetailToSummary,
        syncUi: flushReactUi,
      }),
      compareAds: createCompareAdsTool({
        locale,
        navigate: async (options) => {
          assertActionAllowed('navigation')
          await navigate({
            to: '/$locale/compare',
            params: { locale },
            search: { ids: options.search.ids },
          })
        },
        getSnapshot: getLocalSnapshot,
        getAdPageData: fetchAdPageData,
        toSummary: adDetailToSummary,
        clearCompare: () => {
          assertActionAllowed('compare')
          clearCompare()
        },
        toggleCompare: (ad) => {
          assertActionAllowed('compare')
          return toggleCompare(ad)
        },
        flushWrites: flushLocalStoreWrites,
        syncUi: flushReactUi,
      }),
    }),
    [assertActionAllowed, locale, navigate, router],
  )

  const availability = globalAgentToolAvailability({
    pathname,
    hydrated,
    session,
  })

  useAgentTool(tools.searchAds, { enabled: availability.searchAds })
  useAgentTool(tools.openAd, { enabled: availability.openAd })
  useAgentTool(tools.toggleSaved, { enabled: availability.toggleSaved })
  useAgentTool(tools.compareAds, { enabled: availability.compareAds })

  return null
}
