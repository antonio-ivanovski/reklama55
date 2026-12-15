import { useNavigate } from '@tanstack/react-router'
import { useMemo } from 'react'

import { useAgentTool } from '#/lib/agent/use-agent-tool'
import type { Locale } from '#/lib/domain'
import { getLocalSnapshot } from '#/lib/local-store'

import { createListSavedAdsTool, createRunSavedSearchTool } from './tools'

interface SavedAgentToolsProps {
  locale: Locale
  hydrated: boolean
}

/** Registers the saved-page WebMCP tools once the local store is hydrated. */
export function SavedAgentTools({ locale, hydrated }: SavedAgentToolsProps) {
  const navigate = useNavigate()
  const tools = useMemo(
    () => ({
      listSaved: createListSavedAdsTool({ locale, getSnapshot: getLocalSnapshot }),
      runSavedSearch: createRunSavedSearchTool({
        locale,
        getSnapshot: getLocalSnapshot,
        navigate: async (options) => {
          await navigate({
            to: '/$locale/search',
            params: { locale },
            search: options.search,
          })
        },
      }),
    }),
    [locale, navigate],
  )
  useAgentTool(tools.listSaved, { enabled: hydrated })
  useAgentTool(tools.runSavedSearch, { enabled: hydrated })
  return null
}
