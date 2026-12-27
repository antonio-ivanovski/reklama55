# Status and limitations

The project is a working experiment with the features described in the README. It is not an
official Reklama5 client and is not intended for commercial use.

- WebMCP evaluation cases are included but are not run in CI; they require an external evaluation
  setup.
- Account and write actions are deliberately not agent tools; public API/MCP/WebMCP stay read-only
  and never expose seller contact details as text fields. MCP `get_ad_images` returns public listing
  photos without visual redaction, so contact details visible inside images remain visible. Native
  MCP image blocks returned by `get_ad_images` may not render in some connector hosts; all clients
  can page with `next_start` and use `urls` mode for links.
- Behaviours observed in the Reklama5 integration: post titles stay unchanged after edit (the edit UI
  locks the title), clearing an optional profile field may not clear the stored value at Reklama5,
  forgot-password emails a newly generated password rather than a link, and tiny or invalid images
  are rejected by upload.
- PWA offline support is limited to cached static assets/allowlisted route shells plus local
  saved/compare data; illustration and logo SVGs are not precached and are cached on demand up to
  160 entries. Service worker updates wait for a user-confirmed refresh. CSP still allows
  `'unsafe-inline'` scripts/styles for Start hydration, JSON-LD and React inline styles.
- Scheduled work is limited to opted-in listing and saved-search alerts, delivery and cleanup.
  There is no price history or Web Push.

See [Reklama5 API integration notes](./upstream-api.md#observed-behaviour-and-limitations) for more
on observed upstream behaviour.
