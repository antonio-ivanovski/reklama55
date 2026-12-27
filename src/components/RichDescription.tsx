import { Link2, Mail, MessageCircle, MessageCircleMore, Phone, type LucideIcon } from 'lucide-react'
import { Fragment, useMemo } from 'react'

import {
  segmentDescription,
  type DescriptionChannel,
  type DescriptionContact,
  type DescriptionSegment,
} from '#/lib/description-text'

const URL_CLASS = 'text-cobalt hover:text-cobalt-deep font-semibold transition-colors'
const URL_TEXT_CLASS =
  'underline decoration-cobalt/35 underline-offset-2 transition-colors group-hover:decoration-cobalt'
const URL_ICON_CLASS = 'mr-0.5 inline size-3 align-[-0.15em]'

const CHIP_CLASS =
  'inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline leading-snug font-semibold transition-colors focus-visible:outline-offset-2'
const ICON_CLASS = 'size-3.5 shrink-0'

const PHONE_CLASS = `${CHIP_CLASS} border-cobalt/15 bg-skyblock/20 text-ink hover:border-cobalt/25 hover:bg-skyblock/35 whitespace-nowrap tabular-nums`
const EMAIL_CLASS = `${CHIP_CLASS} border-signal/15 bg-peachblock/25 text-ink hover:border-signal/25 hover:bg-peachblock/40`
const VIBER_CLASS = `${CHIP_CLASS} border-ink/10 bg-lilacblock/35 text-ink hover:border-ink/15 hover:bg-lilacblock/50 whitespace-nowrap`
const WHATSAPP_CLASS = `${CHIP_CLASS} border-success/15 bg-mintblock/35 text-ink hover:border-success/25 hover:bg-mintblock/50 whitespace-nowrap`
const MAIL_CLASS = `${CHIP_CLASS} border-signal/15 bg-peachblock/25 text-ink hover:border-signal/25 hover:bg-peachblock/40 whitespace-nowrap`

const CHANNEL_STYLES: Record<
  DescriptionChannel,
  { className: string; icon: LucideIcon; iconClassName: string }
> = {
  viber: {
    className: VIBER_CLASS,
    icon: MessageCircle,
    iconClassName: 'text-cobalt-deep',
  },
  whatsapp: {
    className: WHATSAPP_CLASS,
    icon: MessageCircleMore,
    iconClassName: 'text-success',
  },
  mail: {
    className: MAIL_CLASS,
    icon: Mail,
    iconClassName: 'text-signal',
  },
}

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
              className={`group ${URL_CLASS}`}
            >
              <Link2 aria-hidden="true" className={URL_ICON_CLASS} />
              <span className={URL_TEXT_CLASS}>{segment.text}</span>
            </a>
          )
        }
        if (segment.kind === 'phone') {
          return (
            <a key={key} href={segment.href} className={PHONE_CLASS}>
              <Phone aria-hidden="true" className={`${ICON_CLASS} text-cobalt`} />
              {segment.text}
            </a>
          )
        }
        if (segment.kind === 'email') {
          return (
            <a key={key} href={segment.href} className={EMAIL_CLASS}>
              <Mail aria-hidden="true" className={`${ICON_CLASS} text-signal`} />
              <span className="min-w-0 break-all">{segment.text}</span>
            </a>
          )
        }
        if (segment.kind === 'channel') {
          const external = segment.href.startsWith('https://')
          const style = CHANNEL_STYLES[segment.channel]
          const ChannelIcon = style.icon
          return (
            <a
              key={key}
              href={segment.href}
              {...(external ? { target: '_blank', rel: 'nofollow ugc noopener noreferrer' } : {})}
              className={style.className}
            >
              <ChannelIcon aria-hidden="true" className={`${ICON_CLASS} ${style.iconClassName}`} />
              {segment.text}
            </a>
          )
        }
        return <Fragment key={key}>{segment.text}</Fragment>
      })}
    </p>
  )
}
