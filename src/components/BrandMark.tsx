import { Link } from '@tanstack/react-router'

import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'

// The diagonal tear on the top bar echoes the cut on the k.
const five =
  'M2 0H35L30 10H12L11.5 15C14 13.5 17 13 20 13C29 13 35 18.5 35 27C35 36 28 42 17.5 42C7 42 0 37 0 28H12C12.5 31 14.5 32.5 17.5 32.5C21 32.5 23 30.5 23 27C23 23.5 21 21.5 17.5 21.5C15 21.5 13 22.5 12 24H1Z'

export function BrandGlyph({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 72 45"
      fill="currentColor"
      className={cn('h-auto w-11 overflow-visible', className)}
    >
      <path d={five} />
      <g transform="translate(37 3)">
        <path
          d={five}
          className="motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:translate-y-[3px]"
        />
      </g>
    </svg>
  )
}

const a =
  'M24 10H35V41H24V38C22 40.5 19 42 14.5 42C6 42 0 35.5 0 25.5S6 9 14.5 9C19 9 22 10.5 24 13ZM24 25.5C24 21.5 21.5 19 17.5 19S11 21.5 11 25.5S13.5 32 17.5 32S24 29.5 24 25.5Z'

export function BrandMark({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <Link
      to="/$locale"
      params={{ locale }}
      aria-label={`reklama55 — ${locale === 'mk' ? 'почетна' : 'home'}`}
      className={cn(
        'group text-ink inline-flex min-h-11 min-w-11 items-center justify-center',
        className,
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 240 45"
        fill="currentColor"
        fillRule="evenodd"
        className="h-auto w-[125px] max-[359px]:hidden sm:w-[140px]"
      >
        <path d="M0 10H11V15Q14 9 21 9V20H19Q11 20 11 28V41H0Z" />
        <path
          transform="translate(22)"
          d="M33 28H11Q12 34 17.5 34Q21 34 22.5 31H33Q30 42 17 42C7 42 0 35.5 0 25.5S7 9 17 9Q34 9 33 28ZM11 22H22Q21 17 16.5 17T11 22Z"
        />
        <path transform="translate(58)" d="M0 0H11V21L20 10H34L21 24L34 41H20L11 28V41H0Z" />
        <path transform="translate(94)" d="M0 0H11V41H0Z" />
        <path transform="translate(108)" d={a} />
        <path
          transform="translate(147)"
          d="M0 10H11V13Q14 9 20 9Q26 9 29 14Q33 9 40 9Q52 9 52 23V41H41V24Q41 19 36.5 19T31.5 24V41H20.5V24Q20.5 19 16 19T11 24V41H0Z"
        />
        <path transform="translate(202)" d={a} />
      </svg>
      <BrandGlyph className="text-cobalt w-[37.5px] max-[359px]:w-11 sm:w-[42px]" />
    </Link>
  )
}
