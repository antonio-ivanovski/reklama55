import { Fragment, useMemo } from 'react'

import {
  segmentDescription,
  type DescriptionContact,
  type DescriptionSegment,
} from '#/lib/description-text'

const URL_CLASS =
  'text-cobalt hover:text-cobalt-deep font-semibold underline decoration-cobalt/35 underline-offset-2 transition-colors hover:decoration-cobalt'
const PHONE_CLASS =
  'bg-cobalt/10 text-cobalt-deep hover:bg-cobalt/15 rounded-md px-1 py-0.5 font-bold whitespace-nowrap tabular-nums decoration-cobalt/40 underline-offset-2 transition-colors hover:underline'
const EMAIL_CLASS =
  'bg-cobalt/10 text-cobalt-deep hover:bg-cobalt/15 rounded-md px-1 py-0.5 font-bold decoration-cobalt/40 underline-offset-2 transition-colors hover:underline'
const CHANNEL_CLASS =
  'bg-cobalt text-surface hover:bg-cobalt-deep rounded-md px-1.5 py-0.5 font-extrabold whitespace-nowrap transition-colors'

interface RichDescriptionProps {
  text: string
  className?: string
  /** Listing seller contact used when a channel has no nearby number/email. */
  contact?: DescriptionContact
}

/**
 * Renders sanitized listing description text with clickable, highlighted
 * http(s) links, phone numbers, emails and Viber/WhatsApp/mail mentions. All
 * content stays plain text nodes.
 */
export function RichDescription({ text, className, contact }: RichDescriptionProps) {
  const phone = contact?.phone ?? null
  const email = contact?.email ?? null
  const items = useMemo(() => {
    const result: Array<{ key: string; segment: DescriptionSegment }> = []
    let offset = 0
    for (const segment of segmentDescription(text, { phone, email })) {
      result.push({ key: `${offset}:${segment.kind}`, segment })
      offset += segment.text.length
    }
    return result
  }, [text, phone, email])

  return (
    <p className={className}>
      {items.map(({ key, segment }) => {
        if (segment.kind === 'url') {
          return (
            <a
              key={key}
              href={segment.href}
              target="_blank"
              rel="nofollow ugc noopener noreferrer"
              className={URL_CLASS}
            >
              {segment.text}
            </a>
          )
        }
        if (segment.kind === 'phone') {
          return (
            <a key={key} href={segment.href} className={PHONE_CLASS}>
              {segment.text}
            </a>
          )
        }
        if (segment.kind === 'email') {
          return (
            <a key={key} href={segment.href} className={EMAIL_CLASS}>
              {segment.text}
            </a>
          )
        }
        if (segment.kind === 'channel') {
          const external = segment.href.startsWith('https://')
          return (
            <a
              key={key}
              href={segment.href}
              {...(external ? { target: '_blank', rel: 'nofollow ugc noopener noreferrer' } : {})}
              className={CHANNEL_CLASS}
            >
              {segment.text}
            </a>
          )
        }
        return <Fragment key={key}>{segment.text}</Fragment>
      })}
    </p>
  )
}
