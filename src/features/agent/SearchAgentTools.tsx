import { useMemo } from 'react'

import type { ToolContext } from '#/lib/agent/define-tool'
import { useAgentTool } from '#/lib/agent/use-agent-tool'
import type { Locale, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'
import { getFilterSchemaData } from '#/server/public.functions'

import { createGetFilterOptionsTool } from './tools'

async function fetchFilterSchema(catId: number, context: ToolContext): Promise<FilterSchema> {
  const { schema } = await getFilterSchemaData({
    data: { catId },
    signal: context.signal,
  })
  return schema
}

interface SearchAgentToolsProps {
  locale: Locale
  state: SearchUrlState
  taxonomy: Taxonomy
  filterSchema: FilterSchema
}

/** Registers the search-page WebMCP tool for listing category filter choices. */
export function SearchAgentTools({ locale, state, taxonomy, filterSchema }: SearchAgentToolsProps) {
  const activeCategoryId = state.cat ?? null
  const tool = useMemo(
    () =>
      createGetFilterOptionsTool({
        locale,
        taxonomy,
        activeCategoryId,
        activeFilterSchema: filterSchema,
        getFilterSchema: fetchFilterSchema,
      }),
    [locale, activeCategoryId, taxonomy, filterSchema],
  )
  useAgentTool(tool)
  return null
}
