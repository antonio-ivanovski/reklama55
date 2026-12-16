import { AgentFullChatView } from './AgentFullChatView'
import { AgentMiniChatView } from './AgentMiniChatView'
import { useAgentChat, type AgentChatPageProps } from './use-agent-chat'

export type { AgentChatPageProps } from './use-agent-chat'

export function AgentChatPage(props: AgentChatPageProps) {
  const chat = useAgentChat(props)
  const mode = props.mode ?? 'full'

  if (mode === 'hidden') return null

  if (mode === 'mini') {
    return (
      <AgentMiniChatView
        locale={props.locale}
        chat={chat}
        onMinimize={props.onMinimize}
        onExpand={props.onExpand}
      />
    )
  }

  return <AgentFullChatView locale={props.locale} chat={chat} />
}
