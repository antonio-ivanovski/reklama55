import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { AlertPayload } from '#/lib/notifications'
import {
  renderAlertEmail,
  type AlertTemplateEvent,
  type AlertTemplateSubscription,
} from '#/server/notifications/templates.server'

/**
 * Renders offline bilingual email previews with synthetic data.
 * Run with: `bun test/alert-email-preview.ts`
 * Output: `test/alert-email-previews/*.html` (open index.html in a browser).
 */

const SITE_URL = 'https://reklama55.example'
const outputDir = fileURLToPath(new URL('./alert-email-previews/', import.meta.url))

function syntheticPhoto(label: string, canvas: string, accent: string, ink = '#101417'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img" aria-label="${label}">
<rect width="640" height="360" fill="${canvas}"/>
<rect x="0" y="0" width="640" height="360" fill="none" stroke="${ink}" stroke-width="8"/>
<circle cx="520" cy="96" r="120" fill="${accent}"/>
<rect x="54" y="214" width="330" height="76" rx="20" fill="#FFFFFF" stroke="${ink}" stroke-width="6"/>
<rect x="82" y="238" width="190" height="12" rx="6" fill="${ink}"/>
<rect x="82" y="260" width="126" height="10" rx="5" fill="${ink}" opacity="0.45"/>
<rect x="374" y="58" width="190" height="64" rx="16" fill="${accent}" stroke="${ink}" stroke-width="6" transform="rotate(-4 469 90)"/>
<text x="469" y="100" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="24" font-weight="800" fill="${ink}" transform="rotate(-4 469 90)">${label}</text>
<text x="54" y="62" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="800" letter-spacing="3" fill="${ink}" opacity="0.6">SYNTHETIC PREVIEW</text>
</svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}

const PHOTOS: Record<string, string> = {
  'bike.jpg': syntheticPhoto('BIKE', '#B9D8FF', '#FFD43B'),
  'car.jpg': syntheticPhoto('CAR', '#BFEAD5', '#FF5A2A'),
  'sofa.jpg': syntheticPhoto('SOFA', '#D8CCFF', '#FFD43B'),
  'phone.jpg': syntheticPhoto('PHONE', '#FFC9AE', '#B9D8FF'),
  'table.jpg': syntheticPhoto('TABLE', '#FFD43B', '#BFEAD5'),
  'camera.jpg': syntheticPhoto('CAMERA', '#B9D8FF', '#FF5A2A'),
}

function photoUrl(name: keyof typeof PHOTOS): string {
  return `https://reklama5.mk/photos/preview/${name}`
}

function offlineHtml(html: string): string {
  let output = html
  for (const [name, dataUri] of Object.entries(PHOTOS)) {
    output = output.split(photoUrl(name)).join(dataUri)
  }
  return output
}

interface PreviewEvent {
  id: string
  adId: number
  type: AlertTemplateEvent['type']
  createdAt: number
  subscriptionId: string
  payload: AlertPayload
}

function writePreview(options: {
  fileName: string
  title: string
  locale: 'mk' | 'en'
  kind: 'digest' | 'immediate'
  subscriptions: AlertTemplateSubscription[]
  events: PreviewEvent[]
}): { fileName: string; title: string; bytes: number } {
  const subscriptionMap = Object.fromEntries(
    options.subscriptions.map((subscription) => [subscription.id, subscription]),
  )
  const bySubscription = Object.fromEntries(
    options.subscriptions.map((subscription) => [
      subscription.id,
      `${SITE_URL}/api/notifications/unsubscribe?token=preview-${subscription.id}`,
    ]),
  )
  const rendered = renderAlertEmail({
    locale: options.locale,
    kind: options.kind,
    siteUrl: SITE_URL,
    events: options.events,
    subscriptions: subscriptionMap,
    links: {
      all: `${SITE_URL}/api/notifications/unsubscribe?token=preview-all`,
      manage: `${SITE_URL}/${options.locale}/account`,
      bySubscription,
    },
  })
  const html = offlineHtml(rendered.html)
  writeFileSync(`${outputDir}${options.fileName}`, html)
  return { fileName: options.fileName, title: options.title, bytes: Buffer.byteLength(html) }
}

mkdirSync(outputDir, { recursive: true })

const previews = [
  writePreview({
    fileName: 'mk-immediate.html',
    title: 'MK · Single price drop hero',
    locale: 'mk',
    kind: 'immediate',
    subscriptions: [
      {
        id: 'sub-bike',
        kind: 'ad',
        target: '1001',
        label: 'Trek FX 3 велосипед',
      },
    ],
    events: [
      {
        id: 'event-mk-drop',
        adId: 1001,
        type: 'drop',
        createdAt: 1,
        subscriptionId: 'sub-bike',
        payload: {
          title: 'Велосипед Trek FX 3 — како нов',
          imageUrl: photoUrl('bike.jpg'),
          amount: 280,
          previous: 350,
          currency: 'EUR',
          city: 'Скопје',
          category: 'Спорт и рекреација',
          specs: ['Големина L', 'Алуминиумска рамка', '21 брзина'],
        },
      },
    ],
  }),
  writePreview({
    fileName: 'en-immediate.html',
    title: 'EN · Single price drop hero',
    locale: 'en',
    kind: 'immediate',
    subscriptions: [
      {
        id: 'sub-car',
        kind: 'ad',
        target: '1002',
        label: 'VW Golf 7 listing',
      },
    ],
    events: [
      {
        id: 'event-en-drop',
        adId: 1002,
        type: 'drop',
        createdAt: 1,
        subscriptionId: 'sub-car',
        payload: {
          title: 'Volkswagen Golf 7 2.0 TDI',
          imageUrl: photoUrl('car.jpg'),
          amount: 8900,
          previous: 9500,
          currency: 'EUR',
          city: 'Bitola',
          category: 'Vehicles',
          specs: ['2016', '145,000 km', 'Diesel', 'Manual'],
        },
      },
    ],
  }),
  writePreview({
    fileName: 'mk-digest.html',
    title: 'MK · Compact multi-alert digest (grouped search results)',
    locale: 'mk',
    kind: 'digest',
    subscriptions: [
      {
        id: 'sub-sofa-1',
        kind: 'search',
        target: 'q=sofa',
        label: 'Трговски мебел',
      },
      {
        id: 'sub-sofa-2',
        kind: 'search',
        target: 'q=sofa+under+30000',
        label: 'Софи до 30.000 ден',
      },
      {
        id: 'sub-phone',
        kind: 'ad',
        target: '1003',
        label: 'iPhone 15 Pro',
      },
    ],
    events: [
      {
        id: 'event-mk-sofa-1',
        adId: 2001,
        type: 'new',
        createdAt: 1,
        subscriptionId: 'sub-sofa-1',
        payload: {
          title: 'Аголна софа, сива — одлична состојба',
          imageUrl: photoUrl('sofa.jpg'),
          amount: 25000,
          previous: null,
          currency: 'MKD',
          city: 'Скопје',
          category: 'Мебел',
          specs: ['Аголна', 'Сива ткаенина', 'Спиење 200 см'],
        },
      },
      {
        id: 'event-mk-sofa-2',
        adId: 2001,
        type: 'new',
        createdAt: 2,
        subscriptionId: 'sub-sofa-2',
        payload: {
          title: 'Аголна софа, сива — одлична состојба',
          imageUrl: photoUrl('sofa.jpg'),
          amount: 25000,
          previous: null,
          currency: 'MKD',
          city: 'Скопје',
          category: 'Мебел',
          specs: ['Аголна', 'Сива ткаенина', 'Спиење 200 см'],
        },
      },
      {
        id: 'event-mk-phone',
        adId: 2002,
        type: 'target',
        createdAt: 3,
        subscriptionId: 'sub-phone',
        payload: {
          title: 'iPhone 15 Pro 256GB',
          imageUrl: photoUrl('phone.jpg'),
          amount: 700,
          previous: 780,
          currency: 'EUR',
          city: 'Охрид',
          category: 'Телефони',
          specs: ['256 GB', '6/10 состојба', 'Со кутија'],
        },
      },
    ],
  }),
  writePreview({
    fileName: 'en-digest.html',
    title: 'EN · Compact multi-alert digest (price added, fallback tile, rise)',
    locale: 'en',
    kind: 'digest',
    subscriptions: [
      {
        id: 'sub-bikes',
        kind: 'search',
        target: 'q=mountain+bike',
        label: 'Mountain bikes under 500 €',
      },
      {
        id: 'sub-table',
        kind: 'ad',
        target: '1004',
        label: 'Oak dining table',
      },
      {
        id: 'sub-camera',
        kind: 'ad',
        target: '1005',
        label: 'Canon EOS R50 kit',
      },
    ],
    events: [
      {
        id: 'event-en-new',
        adId: 3001,
        type: 'new',
        createdAt: 1,
        subscriptionId: 'sub-bikes',
        payload: {
          title: 'GT Avalanche Comp — serviced',
          imageUrl: photoUrl('bike.jpg'),
          amount: 420,
          previous: null,
          currency: 'EUR',
          city: 'Skopje',
          category: 'Sport & outdoor',
          specs: ['Size M', '29" wheels', 'Hydraulic brakes'],
        },
      },
      {
        id: 'event-en-added',
        adId: 3002,
        type: 'added',
        createdAt: 2,
        subscriptionId: 'sub-table',
        payload: {
          title: 'Oak dining table with six chairs',
          imageUrl: null,
          amount: 180,
          previous: null,
          currency: 'EUR',
          city: 'Kumanovo',
          category: 'Furniture',
          specs: ['Solid oak', '180 × 90 cm', 'Six chairs'],
        },
      },
      {
        id: 'event-en-rise',
        adId: 3003,
        type: 'rise',
        createdAt: 3,
        subscriptionId: 'sub-camera',
        payload: {
          title: 'Canon EOS R50 kit with 18-45mm',
          imageUrl: photoUrl('camera.jpg'),
          amount: 620,
          previous: 580,
          currency: 'EUR',
          city: 'Tetovo',
          category: 'Cameras',
          specs: ['Like new', 'Kit lens', 'Charger included'],
        },
      },
    ],
  }),
]

const indexHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>reklama55 alert email previews</title></head>
<body style="margin:0;padding:32px;background:#F2F4EF;color:#101417;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
<h1 style="margin:0 0 8px;font-size:28px;letter-spacing:-0.03em;">reklama55 alert email previews</h1>
<p style="margin:0 0 24px;color:#5B6562;font-size:14px;">Offline synthetic fixtures rendered by the production alert template. No real emails or contacts.</p>
<ul style="margin:0;padding:0;list-style:none;display:grid;gap:12px;max-width:720px;">
${previews
  .map(
    (preview) =>
      `<li style="background:#FFFFFF;border:1px solid #D7DED8;border-radius:14px;padding:16px 18px;"><a href="${preview.fileName}" style="font-weight:700;color:#1F49FF;text-decoration:none;">${preview.title}</a> <span style="color:#5B6562;font-size:13px;">· ${preview.fileName} · ${Math.round(preview.bytes / 1024)} KB</span></li>`,
  )
  .join('\n')}
</ul>
</body>
</html>`
writeFileSync(`${outputDir}index.html`, indexHtml)

console.log(`Wrote ${previews.length} previews to ${outputDir}`)
for (const preview of previews) {
  console.log(`- ${preview.fileName} (${Math.round(preview.bytes / 1024)} KB)`)
}
