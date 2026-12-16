import { ArrowUpRight, HeartHandshake } from 'lucide-react'

import type { Locale } from '#/lib/domain'

interface NoticeSection {
  heading: string
  paragraphs: readonly string[]
  href?: string
  linkLabel?: string
  rel?: string
}

interface NoticeCopy {
  eyebrow: string
  title: string
  intro: string
  sections: readonly NoticeSection[]
}

const NOTICE_COPY: Record<Locale, NoticeCopy> = {
  mk: {
    eyebrow: 'За проектот',
    title: 'Известување и атрибуција',
    intro:
      'reklama55 е независен, некомерцијален експеримент што користи податоци за огласи од Reklama5. Со искрена благодарност до тимот на Reklama5.',
    sections: [
      {
        heading: 'Благодарност до тимот на Reklama5',
        paragraphs: [
          'Овој проект не би постоел без работата на тимот на Reklama5 на услугата и API-то на Reklama5. Благодариме за изградбата и одржувањето на корисна локална услуга и за овозможувањето на податоците за огласи што се истражуваат преку овој експеримент.',
        ],
      },
      {
        heading: 'Независност и некомерцијален обем',
        paragraphs: [
          'reklama55 не е поврзан со Reklama5, ниту е спонзориран или одобрен од Reklama5.',
          'Проектот нема реклами, претплати, надоместоци, платени места, продажба на податоци или планови за монетизација. Промотивните ознаки во интерфејсот само ги одразуваат податоците за огласи од Reklama5; reklama55 не продава промоција.',
          'Огласите се содржина од трети страни; провери ги деталите со продавачот пред да постапиш.',
        ],
      },
      {
        heading: 'Заштитни знаци и лиценца',
        paragraphs: [
          'Името, услугата, API-то, огласите, содржината на огласите и поврзаните заштитни знаци на Reklama5 им припаѓаат на Reklama5 и на нивните соодветни сопственици. Тие не се опфатени со лиценцата MIT на овој репозиториум и не се ре-лиценцираат со неа.',
          'Лиценцата MIT важи за изворниот код и оригиналните проектни ресурси во овој репозиториум. Пакетите од трети страни, фонтовите, ознаките на брендови и другите ресурси остануваат под нивните сопствени лиценци (види THIRD_PARTY_NOTICES.md).',
        ],
      },
      {
        heading: 'Отворен код',
        paragraphs: [
          'reklama55 е отворен код. Изворниот код е достапен на GitHub под лиценца MIT.',
        ],
        href: 'https://github.com/antonio-ivanovski/reklama55',
        linkLabel: 'github.com/antonio-ivanovski/reklama55',
        rel: 'noopener noreferrer',
      },
      {
        heading: 'Официјален сајт на Reklama5',
        paragraphs: [
          'За авторитативни огласи, управување со сметка, објавување огласи, плаќања и платени услуги, користи го официјалниот сајт на Reklama5.',
        ],
        href: 'https://reklama5.mk/',
        linkLabel: 'reklama5.mk',
      },
    ],
  },
  en: {
    eyebrow: 'About this project',
    title: 'Notice and attribution',
    intro:
      'reklama55 is an independent, non-commercial experiment using listing data from Reklama5. With sincere thanks to the Reklama5 team.',
    sections: [
      {
        heading: 'With thanks to the Reklama5 team',
        paragraphs: [
          'This project would not exist without the work of the Reklama5 team on the Reklama5 service and API. Sincere thanks for building and maintaining a useful local service and for making listing data available to explore through this experiment.',
        ],
      },
      {
        heading: 'Independence and non-commercial scope',
        paragraphs: [
          'reklama55 is not affiliated with, sponsored by, or endorsed by Reklama5.',
          'The project has no ads, subscriptions, fees, paid placements, sale of data, or plans to monetize. Promoted labels in the interface only reflect listing data from Reklama5; reklama55 does not sell promotion.',
          'Listings are third-party content; verify details with the seller before acting.',
        ],
      },
      {
        heading: 'Trademarks and license scope',
        paragraphs: [
          "The Reklama5 name, service, API, listings, listing content, and related trademarks belong to Reklama5 and their respective owners. They are not covered by this repository's MIT license and are not relicensed by it.",
          'The MIT license applies to the original source code and original project assets in this repository. Third-party packages, fonts, brand marks, and other assets remain under their own licenses (see THIRD_PARTY_NOTICES.md).',
        ],
      },
      {
        heading: 'Open source',
        paragraphs: [
          'reklama55 is open source. The source code is available on GitHub under the MIT license.',
        ],
        href: 'https://github.com/antonio-ivanovski/reklama55',
        linkLabel: 'github.com/antonio-ivanovski/reklama55',
        rel: 'noopener noreferrer',
      },
      {
        heading: 'Official Reklama5 site',
        paragraphs: [
          'For authoritative listings, account management, posting, payments, or paid services, use the official Reklama5 site.',
        ],
        href: 'https://reklama5.mk/',
        linkLabel: 'reklama5.mk',
      },
    ],
  },
}

export function NoticePage({ locale }: { locale: Locale }) {
  const copy = NOTICE_COPY[locale]

  return (
    <article className="mx-auto w-full max-w-[920px] px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <header className="border-ink bg-surface shadow-card rounded-[28px] border-2 p-6 sm:p-10">
        <p className="text-signal inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
          <HeartHandshake aria-hidden="true" className="size-4 shrink-0" />
          {copy.eyebrow}
        </p>
        <h1 className="font-display mt-3 text-[clamp(2rem,5vw,3.4rem)] leading-[1.05] font-extrabold tracking-[-0.04em]">
          {copy.title}
        </h1>
        <p className="text-muted mt-4 max-w-2xl text-base leading-relaxed">{copy.intro}</p>
      </header>

      <div className="mt-6 flex flex-col gap-4">
        {copy.sections.map((section) => (
          <section
            key={section.heading}
            className="border-line bg-surface rounded-card border p-5 sm:p-6"
          >
            <h2 className="text-lg font-extrabold tracking-[-0.02em]">{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="text-muted mt-2 text-sm leading-relaxed">
                {paragraph}
              </p>
            ))}
            {section.href ? (
              <a
                href={section.href}
                target="_blank"
                rel={section.rel ?? 'noopener noreferrer nofollow'}
                className="text-cobalt hover:text-cobalt-deep mt-3 inline-flex items-center gap-1.5 text-sm font-extrabold underline underline-offset-2"
              >
                {section.linkLabel}
                <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
              </a>
            ) : null}
          </section>
        ))}
      </div>
    </article>
  )
}
