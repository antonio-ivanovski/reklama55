# Listing alerts

Signed-in users can watch individual prices or turn on new-match alerts beside a saved search. The
bell opens **Account → Notifications**. Saving an item alone never subscribes anyone. The first
successful check establishes a baseline without sending an alert. Checks cover the newest page, not
the full catalog. Reposted ads with changed IDs are filtered heuristically; busy searches can miss
listings. A deleted saved search and its alert are independent: remove the alert in Notifications to
stop monitoring.

1. Apply the D1 migrations (`bun run db:migrate:local` for development). The Worker runs every five
   minutes, checking due saved searches and watched ads on each run, subject to request budgets and
   backoff. In-app alerts are available around the clock without a sending domain.
2. For live email, onboard a domain in
   [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/).
   Set Worker secrets `ALERT_FROM` (sender on that domain) and `ALERT_SITE_URL` (the public HTTPS
   origin of the app, which can be a `workers.dev` URL). Leave both unset to disable sending.
   Workers Paid is required for recipients outside your Cloudflare verified destinations.
3. Only a verified account address is eligible. Email alerts and retries run from 09:00 until 22:00
   (Europe/Skopje). Overnight alerts are grouped starting at 09:00. Each recipient gets up to 20
   events per email; overflow waits for the next eligible run. Email opt-outs do not change in-app
   preferences.

Run `bun test/alert-email-preview.ts` and open `test/alert-email-previews/index.html` for offline
Macedonian and English examples. The fixtures use synthetic listings and never send mail.

For security and data-retention details, see [Security posture](./security.md#listing-alerts).
