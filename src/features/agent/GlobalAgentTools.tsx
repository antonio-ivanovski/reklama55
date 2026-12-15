import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { flushSync } from 'react-dom'

import { adDetailToSummary } from '#/components/AdActions'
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
import { useLocalStore } from '#/lib/use-local-store'
import {
  getAdPageData,
  getFilterSchemaData,
  getSearchPageData,
  getTaxonomyData,
} from '#/server/public.functions'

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

/**
 * Registers the global WebMCP tools (search, open, save, compare) once in the
 * locale layout. Renders nothing; the hooks mount and unmount registrations.
 */
export function GlobalAgentTools({ locale }: { locale: Locale }) {
  const navigate = useNavigate()
  const store = useLocalStore()
  const [hydrationPromise] = useState<Promise<void> | null>(() =>
    typeof window === 'undefined' ? null : ensureLocalStoreHydrated(),
  )
  useToolsReady(store.hydrated ? null : hydrationPromise)

  const tools = useMemo(
    () => ({
      searchAds: createSearchAdsTool({
        locale,
        navigate: async (options) => {
          await navigate({
            to: '/$locale/search',
            params: { locale },
            search: options.search,
          })
        },
        getTaxonomy: fetchTaxonomy,
        getSearchPageData: fetchSearchPageData,
        getFilterSchema: fetchFilterSchema,
      }),
      openAd: createOpenAdTool({
        locale,
        navigate: async (options) => {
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
        toggleSavedAd,
        flushWrites: flushLocalStoreWrites,
        getAdPageData: fetchAdPageData,
        toSummary: adDetailToSummary,
        syncUi: flushReactUi,
      }),
      compareAds: createCompareAdsTool({
        locale,
        navigate: async (options) => {
          await navigate({
            to: '/$locale/compare',
            params: { locale },
            search: { ids: options.search.ids },
          })
        },
        getSnapshot: getLocalSnapshot,
        getAdPageData: fetchAdPageData,
        toSummary: adDetailToSummary,
        clearCompare,
        toggleCompare,
        flushWrites: flushLocalStoreWrites,
        syncUi: flushReactUi,
      }),
    }),
    [locale, navigate],
  )

  useAgentTool(tools.searchAds)
  useAgentTool(tools.openAd)
  useAgentTool(tools.toggleSaved, { enabled: store.hydrated })
  useAgentTool(tools.compareAds, { enabled: store.hydrated })

  return null
}
