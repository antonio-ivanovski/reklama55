interface Env {
  /** OpenCode API key (secret); key covered by the Go subscription. */
  OPENCODE_API_KEY?: string
  /** Optional kill switch for the chat endpoint ("false" or "0" disables it). */
  AGENT_ENABLED?: string
}
