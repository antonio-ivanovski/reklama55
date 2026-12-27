interface Env {
  /** Set both server-side only after onboarding a Cloudflare Email Sending domain. */
  ALERT_FROM?: string
  ALERT_SITE_URL?: string
  /** OpenCode API key (secret); key covered by the Go subscription. */
  OPENCODE_API_KEY?: string
  EXA_API_KEY?: string
  /** Optional kill switch for the chat endpoint ("false" or "0" disables it). */
  AGENT_ENABLED?: string
  /** Optional server-only opt-in ("true" or "1") for public MCP ask_reklama55 delegation; off by default. */
  MCP_ASK_ENABLED?: string
  /**
   * Optional server-only IndexNow key (8-128 letters, digits or dashes). IndexNow
   * stays disabled unless this is valid and SITE_URL is a verified public HTTPS
   * production origin.
   */
  INDEXNOW_KEY?: string
}
