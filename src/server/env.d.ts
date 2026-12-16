interface Env {
  /** Set both server-side only after onboarding a Cloudflare Email Sending domain. */
  ALERT_FROM?: string
  ALERT_SITE_URL?: string
  /** OpenCode API key (secret); key covered by the Go subscription. */
  OPENCODE_API_KEY?: string
  /** Optional kill switch for the chat endpoint ("false" or "0" disables it). */
  AGENT_ENABLED?: string
}
