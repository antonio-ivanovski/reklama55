# reklama55

[Македонски](./README.md) · **English**

**reklama55 is an independent, non-commercial experiment** exploring a modern bilingual
(Macedonian / English) classifieds interface for North Macedonia. It is built with TanStack Start
and React 19 on Cloudflare Workers, and uses listing data made available through the Reklama5 API.
Macedonian is the default UI language; English is secondary.

> **With thanks to the Reklama5 team.** This project would not exist without their work on the
> Reklama5 service and API. reklama55 is not affiliated with, sponsored by, or endorsed by
> Reklama5. Listings, content, the Reklama5 name and trademarks remain those of Reklama5 and their
> respective owners. For authoritative listings, account management, posting, payments or paid
> services, use the official [Reklama5 site](https://reklama5.mk).

**This is an experiment, not a product.** There are no ads, subscriptions, fees, paid placements,
sale of data, or plans to monetize the project. Promoted labels in the interface only reflect
listing data from Reklama5; reklama55 does not sell promotion. The full notice and attribution are
available in the app at `/{locale}/notice` (linked from the footer). The experiment may change,
break, or be unavailable at any time, and has no SLA.

## What you can do

- **Search and browse:** a bilingual MK/EN home page, keyword search with category, city, price,
  sort and pagination, and listing pages with galleries, seller contact reveal and similar ads.
  Natural-language search is handled by the AI assistant.
- **Save, compare and keep it local-first:** save listings with notes and collections, store saved
  and recent searches, keep drafts, and compare up to four listings. Guest data stays on the
  device; signed-in users can sync saved items with their Reklama5 account.
- **Ask the assistant or build on open access:** chat with the AI assistant at `/{locale}/agent`,
  use page-scoped WebMCP tools, or query the public read-only REST API, OpenAPI document,
  `/llms.txt`, sitemap and `/mcp`. Account, messaging, posting and write actions are not exposed as
  agent tools, and public responses never include seller contact details.
- **Use an optional account:** sign in through the same-origin server to sync favorites and saved
  searches, read messages, manage listings, and post or edit ads with image upload and drafts.
  Passwords are never stored by reklama55; account deletion, premium features and payments remain
  on the official Reklama5 site.
- **Browse visually and install it:** custom category, subject and car-body artwork, brand marks,
  category and brand hubs, price context, a €/MKD toggle, and a PWA with an offline shell and
  user-confirmed updates.

## Quick start

```bash
bun install
bun run dev        # Vite + workerd on port 3000 (or the next free port)
```

Copy `.dev.vars.example` to `.dev.vars` for local Reklama5 access. No Docker is needed for local
development or preview. Full setup, checks, build commands and configuration are in
[Development and configuration](./docs/development.md).

## Explore the documentation

### Running and using

- [Development and configuration](./docs/development.md) — local setup, commands, configuration and
  the upstream proxy.
- [Deploying your own copy](./docs/deployment.md) — CI/CD, repository secrets and manual deployment.
- [Listing alerts](./docs/listing-alerts.md) — how price and saved-search alerts work and how to
  enable email delivery.
- [Status and limitations](./docs/limitations.md) — current scope, known limits and observed
  Reklama5 behaviour.

### Product and engineering

- [Product and implementation spec](./docs/spec.md) — the full product and technical specification.
- [Design direction](./docs/design.md) — tokens, typography, iconography and visual assets.
- [Public API](./docs/api.md) — REST API, OpenAPI, `/llms.txt` and read-only `/mcp`.
- [Agent tools and WebMCP](./docs/agent-tools.md) — tool strategy, schemas and evaluation cases.
- [Security posture](./docs/security.md) — threat model, headers, rate limits, logging and caching.
- [Reklama5 API integration notes](./docs/upstream-api.md) —
  [raw OpenAPI YAML](./docs/reklama5.openapi.yaml) ·
  [Open in Swagger Editor](https://editor.swagger.io/?url=https%3A%2F%2Fraw.githubusercontent.com%2Fantonio-ivanovski%2Freklama55%2Fmain%2Fdocs%2Freklama5.openapi.yaml).
- [Engineering plan and notes](./docs/plan.md) and
  [skills and engineering guidelines](./docs/skills.md).
- [Contributor and coding-agent guide](./AGENTS.md).

### Project and legal

- [Notice and attribution](./NOTICE.md) — thanks, non-affiliation, non-commercial statement and
  license scope.
- [MIT License](./LICENSE) and [third-party notices](./THIRD_PARTY_NOTICES.md).
- The detailed technical documents are in English; the two root READMEs are available in
  Macedonian and English.

## Status

The project is a working experiment with the features above. It is not an official Reklama5 client
and is not intended for commercial use. See [Status and limitations](./docs/limitations.md) for the
current limits.

The source code is available on [GitHub](https://github.com/antonio-ivanovski/reklama55).
Original code and documentation in this repository are available under the [MIT License](./LICENSE).
Reklama5 listings, content and trademarks are not covered by that license; see
[NOTICE.md](./NOTICE.md).
