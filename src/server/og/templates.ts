import { createElement, type CSSProperties, type ReactNode } from 'react'

import type { BrandHubSeed } from '#/lib/brand-hubs'
import { brandHubHeading } from '#/lib/brand-hubs'
import type { CuratedCategory } from '#/lib/catalog'
import {
  categoryIconFor,
  curatedCategoryTitle,
  getCuratedCategoryBySlug,
  type CategoryTone,
} from '#/lib/catalog'
import type { AdDetail, Locale } from '#/lib/domain'
import { formatDate, formatPrice } from '#/lib/format'
import type { SummaryCardListing, SummaryCardModel } from '#/lib/page-summary'
import { stripDecorativeSymbols, toPlainLine } from '#/lib/text'

import type { OgStaticKind } from './routes'

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630
export const OG_FONT_DISPLAY = 'Unbounded'
export const OG_FONT_BODY = 'Onest'

export const OG_COLORS = {
  canvas: '#F2F4EF',
  surface: '#FFFFFF',
  ink: '#101417',
  muted: '#5B6562',
  border: '#D7DED8',
  cobalt: '#1F49FF',
  signal: '#FF5A2A',
  butter: '#FFD43B',
  success: '#0E8F62',
  sky: '#B9D8FF',
  mint: '#BFEAD5',
  peach: '#FFC9AE',
  lilac: '#D8CCFF',
} as const

const TONE_HEX: Record<CategoryTone, string> = {
  butter: OG_COLORS.butter,
  sky: OG_COLORS.sky,
  mint: OG_COLORS.mint,
  peach: OG_COLORS.peach,
  lilac: OG_COLORS.lilac,
}

interface StaticCardCopy {
  eyebrow: Record<Locale, string>
  title: Record<Locale, string>
  description: Record<Locale, string>
  tone: CategoryTone
}

export const STATIC_OG_CARDS: Record<OgStaticKind, StaticCardCopy> = {
  home: {
    eyebrow: { mk: 'Огласи', en: 'Classifieds' },
    title: { mk: 'Огласи низ Македонија', en: 'Classifieds across North Macedonia' },
    description: {
      mk: 'Пребарувај, зачувај и споредувај огласи на едно место.',
      en: 'Browse, save and compare listings in one place.',
    },
    tone: 'butter',
  },
  search: {
    eyebrow: { mk: 'Пребарување', en: 'Search' },
    title: { mk: 'Најди што бараш', en: 'Find what you are looking for' },
    description: {
      mk: 'Филтрирај по категорија, цена и локација.',
      en: 'Filter by category, price and location.',
    },
    tone: 'sky',
  },
  agent: {
    eyebrow: { mk: 'AI асистент', en: 'AI assistant' },
    title: { mk: 'Прашај на природен јазик', en: 'Ask in plain language' },
    description: {
      mk: 'Асистентот пронаоѓа огласи и објаснува филтри.',
      en: 'The assistant finds listings and explains filters.',
    },
    tone: 'lilac',
  },
  playground: {
    eyebrow: { mk: 'WebMCP', en: 'WebMCP' },
    title: { mk: 'Игралиште за алатки', en: 'Tool playground' },
    description: {
      mk: 'Истражи ги алатките достапни на страницата.',
      en: 'Explore the tools available on the page.',
    },
    tone: 'mint',
  },
  saved: {
    eyebrow: { mk: 'Зачувани', en: 'Saved' },
    title: { mk: 'Твоите зачувани огласи', en: 'Your saved listings' },
    description: {
      mk: 'Огласи и пребарувања на едно место.',
      en: 'Listings and searches in one place.',
    },
    tone: 'butter',
  },
  compare: {
    eyebrow: { mk: 'Спореди', en: 'Compare' },
    title: { mk: 'Спореди пред да одлучиш', en: 'Compare before you decide' },
    description: {
      mk: 'Спецификации и цени еден до друг.',
      en: 'Specs and prices side by side.',
    },
    tone: 'peach',
  },
  account: {
    eyebrow: { mk: 'Сметка', en: 'Account' },
    title: { mk: 'Твојата сметка', en: 'Your account' },
    description: {
      mk: 'Огласи, пораки и зачувани пребарувања.',
      en: 'Listings, messages and saved searches.',
    },
    tone: 'sky',
  },
  post: {
    eyebrow: { mk: 'Објави оглас', en: 'Post a listing' },
    title: { mk: 'Објави оглас', en: 'Post a listing' },
    description: {
      mk: 'Нов оглас за неколку чекори.',
      en: 'A new listing in a few steps.',
    },
    tone: 'butter',
  },
  edit: {
    eyebrow: { mk: 'Уреди оглас', en: 'Edit listing' },
    title: { mk: 'Уреди оглас', en: 'Edit a listing' },
    description: {
      mk: 'Ажурирај детали, цена и слики.',
      en: 'Update details, price and photos.',
    },
    tone: 'mint',
  },
  default: {
    eyebrow: { mk: 'Огласи', en: 'Classifieds' },
    title: { mk: 'Огласи низ Македонија', en: 'Classifieds across North Macedonia' },
    description: {
      mk: 'Цени, локации и спецификации на едно место.',
      en: 'Prices, locations and specs in one place.',
    },
    tone: 'butter',
  },
}

function box(style: CSSProperties, ...children: ReactNode[]): ReactNode {
  return createElement('div', { style }, ...children)
}

function cleanText(raw: string | null | undefined, maxLength: number): string {
  const plain = stripDecorativeSymbols(toPlainLine(raw))
  if (!plain) return ''
  if (plain.length <= maxLength) return plain
  return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

function localeLabel(locale: Locale): string {
  return locale === 'mk' ? 'МК' : 'EN'
}

function wordmark(size: number): ReactNode {
  return box(
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'baseline',
      fontFamily: OG_FONT_DISPLAY,
      fontWeight: 800,
      fontSize: `${size}px`,
      lineHeight: 1,
      letterSpacing: '-0.04em',
    },
    box({ color: OG_COLORS.ink }, 'reklama'),
    box({ color: OG_COLORS.cobalt }, '55'),
  )
}

function localePill(locale: Locale): ReactNode {
  return box(
    {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '5px 12px',
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '999px',
      backgroundColor: OG_COLORS.surface,
      fontFamily: OG_FONT_BODY,
      fontWeight: 700,
      fontSize: '14px',
      lineHeight: 1,
      letterSpacing: '0.1em',
      color: OG_COLORS.ink,
    },
    localeLabel(locale),
  )
}

function headerRow(locale: Locale, markSize: number): ReactNode {
  return box(
    {
      width: '100%',
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    wordmark(markSize),
    localePill(locale),
  )
}

function eyebrowRow(text: string, tone: CategoryTone): ReactNode {
  return box(
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: '16px',
    },
    box({
      width: '14px',
      height: '14px',
      backgroundColor: TONE_HEX[tone],
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '4px',
      marginRight: '10px',
      transform: 'rotate(-4deg)',
    }),
    box(
      {
        fontFamily: OG_FONT_BODY,
        fontWeight: 700,
        fontSize: '16px',
        lineHeight: 1,
        letterSpacing: '0.14em',
        textTransform: 'uppercase',
        color: OG_COLORS.cobalt,
      },
      text,
    ),
  )
}

function cardFrame(left: ReactNode, right: ReactNode): ReactNode {
  return box(
    {
      width: `${OG_WIDTH}px`,
      height: `${OG_HEIGHT}px`,
      boxSizing: 'border-box',
      display: 'flex',
      padding: '26px 34px 34px 26px',
      backgroundColor: OG_COLORS.canvas,
      color: OG_COLORS.ink,
      fontFamily: OG_FONT_BODY,
    },
    box(
      {
        width: '1140px',
        height: '570px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'row',
        backgroundColor: OG_COLORS.surface,
        border: `3px solid ${OG_COLORS.ink}`,
        borderRadius: '26px',
        overflow: 'hidden',
        boxShadow: `8px 8px 0 ${OG_COLORS.ink}`,
      },
      left,
      right,
    ),
  )
}

function posterDecor(): ReactNode {
  return box(
    {
      display: 'flex',
      width: '0px',
      height: '0px',
    },
    box({
      position: 'absolute',
      top: '-52px',
      right: '-46px',
      width: '190px',
      height: '190px',
      borderRadius: '999px',
      backgroundColor: OG_COLORS.cobalt,
      border: `3px solid ${OG_COLORS.ink}`,
    }),
    box({
      position: 'absolute',
      bottom: '-28px',
      left: '-22px',
      width: '116px',
      height: '116px',
      borderRadius: '20px',
      backgroundColor: OG_COLORS.butter,
      border: `3px solid ${OG_COLORS.ink}`,
      transform: 'rotate(12deg)',
    }),
    box({
      position: 'absolute',
      bottom: '38px',
      right: '32px',
      width: '50px',
      height: '50px',
      borderRadius: '999px',
      backgroundColor: OG_COLORS.signal,
      border: `3px solid ${OG_COLORS.ink}`,
    }),
  )
}

function posterPanel(tone: CategoryTone, tag: string): ReactNode {
  const toneHex = TONE_HEX[tone]
  return box(
    {
      width: '448px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: toneHex,
      borderLeft: `3px solid ${OG_COLORS.ink}`,
    },
    posterDecor(),
    box(
      {
        position: 'absolute',
        top: '26px',
        left: '26px',
        display: 'flex',
        alignItems: 'center',
        padding: '6px 13px',
        backgroundColor: OG_COLORS.surface,
        border: `2px solid ${OG_COLORS.ink}`,
        borderRadius: '999px',
        transform: 'rotate(-3deg)',
        fontFamily: OG_FONT_BODY,
        fontWeight: 700,
        fontSize: '13px',
        lineHeight: 1,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: OG_COLORS.ink,
      },
      tag,
    ),
    box(
      {
        width: '292px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        padding: '18px',
        backgroundColor: OG_COLORS.surface,
        border: `3px solid ${OG_COLORS.ink}`,
        borderRadius: '22px',
        boxShadow: `7px 7px 0 ${OG_COLORS.ink}`,
        transform: 'rotate(-2deg)',
      },
      box(
        {
          height: '132px',
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: OG_COLORS.canvas,
          border: `2px solid ${OG_COLORS.ink}`,
          borderRadius: '14px',
          overflow: 'hidden',
        },
        box({
          width: '64px',
          height: '64px',
          borderRadius: '999px',
          backgroundColor: OG_COLORS.cobalt,
          border: `2px solid ${OG_COLORS.ink}`,
          marginRight: '12px',
        }),
        box({
          width: '72px',
          height: '26px',
          borderRadius: '8px',
          backgroundColor: OG_COLORS.butter,
          border: `2px solid ${OG_COLORS.ink}`,
          transform: 'rotate(-9deg)',
        }),
      ),
      box({
        width: '82%',
        height: '12px',
        borderRadius: '999px',
        backgroundColor: OG_COLORS.ink,
        marginTop: '14px',
      }),
      box({
        width: '56%',
        height: '10px',
        borderRadius: '999px',
        backgroundColor: OG_COLORS.border,
        marginTop: '8px',
      }),
      box(
        {
          display: 'flex',
          alignSelf: 'flex-start',
          marginTop: '14px',
          padding: '7px 14px',
          backgroundColor: OG_COLORS.butter,
          border: `2px solid ${OG_COLORS.ink}`,
          borderRadius: '12px',
          boxShadow: `3px 3px 0 ${OG_COLORS.ink}`,
          transform: 'rotate(-2deg)',
        },
        box(
          {
            fontFamily: OG_FONT_DISPLAY,
            fontWeight: 800,
            fontSize: '26px',
            lineHeight: 1,
            letterSpacing: '-0.02em',
            color: OG_COLORS.ink,
          },
          '55',
        ),
      ),
    ),
  )
}

function panelStyle(width: string): CSSProperties {
  return {
    width,
    height: '564px',
    boxSizing: 'border-box',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    padding: '36px 38px',
    backgroundColor: OG_COLORS.surface,
  }
}

function staticTitleSize(text: string): number {
  const length = text.length
  if (length <= 18) return 56
  if (length <= 28) return 48
  if (length <= 40) return 40
  return 34
}

function brandTitleSize(text: string): number {
  const length = text.length
  if (length <= 8) return 68
  if (length <= 12) return 56
  if (length <= 16) return 46
  return 38
}

function staticLeftPanel(options: {
  locale: Locale
  eyebrow: string
  title: string
  description: string
  tone: CategoryTone
  titleSize: number
}): ReactNode {
  return box(
    panelStyle('686px'),
    headerRow(options.locale, 26),
    box(
      {
        flexGrow: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        paddingTop: '10px',
      },
      eyebrowRow(options.eyebrow, options.tone),
      box(
        {
          fontFamily: OG_FONT_DISPLAY,
          fontWeight: 800,
          fontSize: `${options.titleSize}px`,
          lineHeight: 1.1,
          letterSpacing: '-0.025em',
          color: OG_COLORS.ink,
          maxWidth: '600px',
          overflowWrap: 'break-word',
        },
        options.title,
      ),
      box(
        {
          marginTop: '18px',
          fontFamily: OG_FONT_BODY,
          fontWeight: 500,
          fontSize: '23px',
          lineHeight: 1.42,
          color: OG_COLORS.muted,
          maxWidth: '560px',
          overflowWrap: 'break-word',
        },
        options.description,
      ),
    ),
  )
}

export function buildStaticCardElement(kind: OgStaticKind, locale: Locale): ReactNode {
  const copy = STATIC_OG_CARDS[kind]
  const title = copy.title[locale]
  return cardFrame(
    staticLeftPanel({
      locale,
      eyebrow: copy.eyebrow[locale],
      title,
      description: copy.description[locale],
      tone: copy.tone,
      titleSize: staticTitleSize(title),
    }),
    posterPanel(copy.tone, 'reklama55'),
  )
}

export function buildCategoryCardElement(category: CuratedCategory, locale: Locale): ReactNode {
  const title = curatedCategoryTitle(category, locale)
  const eyebrow = locale === 'mk' ? 'Категорија' : 'Category'
  const description =
    locale === 'mk'
      ? 'Огласи, цени и локации во оваа категорија.'
      : 'Listings, prices and locations in this category.'
  return cardFrame(
    staticLeftPanel({
      locale,
      eyebrow,
      title,
      description,
      tone: category.tone,
      titleSize: staticTitleSize(title),
    }),
    posterPanel(category.tone, 'reklama55'),
  )
}

export function buildBrandCardElement(brand: BrandHubSeed, locale: Locale): ReactNode {
  const parent = getCuratedCategoryBySlug(brand.categoryHubSlug)
  const tone = parent?.tone ?? categoryIconFor(brand.categoryId).tone
  const eyebrow = locale === 'mk' ? 'Бренд' : 'Brand'
  const title = brand.displayName
  return cardFrame(
    staticLeftPanel({
      locale,
      eyebrow,
      title,
      description: brandHubHeading(locale, brand),
      tone,
      titleSize: brandTitleSize(title),
    }),
    posterPanel(tone, 'reklama55'),
  )
}

function summaryTitleSize(text: string): number {
  const length = text.length
  if (length <= 24) return 46
  if (length <= 38) return 39
  if (length <= 56) return 33
  if (length <= 80) return 28
  return 25
}

function summaryChip(label: string, tone: CategoryTone): ReactNode {
  return box(
    {
      display: 'flex',
      alignItems: 'center',
      padding: '5px 11px',
      marginRight: '7px',
      marginBottom: '7px',
      backgroundColor: OG_COLORS.surface,
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '999px',
      fontFamily: OG_FONT_BODY,
      fontWeight: 700,
      fontSize: '13px',
      lineHeight: 1.2,
      letterSpacing: '0.01em',
      color: OG_COLORS.ink,
      boxShadow: `2px 2px 0 ${TONE_HEX[tone]}`,
    },
    cleanText(label, 42),
  )
}

function summaryCountBadge(count: NonNullable<SummaryCardModel['count']>): ReactNode {
  const value = cleanText(count.value, 12) || '0'
  const label = cleanText(count.label, 24)
  return box(
    {
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'baseline',
      alignSelf: 'flex-start',
      marginTop: '16px',
      padding: '10px 16px 9px',
      backgroundColor: OG_COLORS.butter,
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '14px',
      boxShadow: `4px 4px 0 ${OG_COLORS.ink}`,
      transform: 'rotate(-1.5deg)',
    },
    box(
      {
        fontFamily: OG_FONT_DISPLAY,
        fontWeight: 800,
        fontSize: value.length > 7 ? '27px' : '33px',
        lineHeight: 1,
        letterSpacing: '-0.03em',
        color: OG_COLORS.ink,
        whiteSpace: 'nowrap',
      },
      value,
    ),
    box(
      {
        marginLeft: '9px',
        fontFamily: OG_FONT_BODY,
        fontWeight: 700,
        fontSize: '13px',
        lineHeight: 1.1,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: OG_COLORS.ink,
      },
      label,
    ),
  )
}

function summaryLeftPanel(model: SummaryCardModel): ReactNode {
  const title = cleanText(model.title, 140) || (model.locale === 'mk' ? 'Огласи' : 'Listings')
  const visibleChips = model.chips.slice(0, 4)
  const hiddenChipCount = Math.max(0, model.chips.length - visibleChips.length)
  return box(
    {
      width: '648px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      display: 'flex',
      flexDirection: 'column',
      padding: '32px 34px 30px',
      backgroundColor: OG_COLORS.surface,
    },
    headerRow(model.locale, 24),
    box(
      {
        flexGrow: 1,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        paddingTop: '8px',
      },
      eyebrowRow(cleanText(model.eyebrow, 32), model.tone),
      box(
        {
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          fontFamily: OG_FONT_DISPLAY,
          fontWeight: 800,
          fontSize: `${summaryTitleSize(title)}px`,
          lineHeight: 1.12,
          letterSpacing: '-0.025em',
          color: OG_COLORS.ink,
          maxWidth: '580px',
          overflowWrap: 'break-word',
        },
        title,
      ),
      model.count ? summaryCountBadge(model.count) : null,
      model.chips.length > 0
        ? box(
            {
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              marginTop: '18px',
              maxWidth: '580px',
            },
            ...visibleChips.map((chip) => summaryChip(chip, model.tone)),
            hiddenChipCount > 0 ? summaryChip(`+${hiddenChipCount}`, model.tone) : null,
          )
        : null,
    ),
  )
}

function summaryPromotedPill(locale: Locale): ReactNode {
  return box(
    {
      display: 'flex',
      alignItems: 'center',
      padding: '2px 7px',
      marginRight: '6px',
      backgroundColor: OG_COLORS.butter,
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '999px',
      fontFamily: OG_FONT_BODY,
      fontWeight: 700,
      fontSize: '9px',
      lineHeight: 1.1,
      letterSpacing: '0.06em',
      textTransform: 'uppercase',
      color: OG_COLORS.ink,
      whiteSpace: 'nowrap',
    },
    locale === 'mk' ? 'Промотирано' : 'Promoted',
  )
}

function summaryListingRow(listing: SummaryCardListing, locale: Locale): ReactNode {
  const title = cleanText(listing.title, 90) || (locale === 'mk' ? 'Оглас' : 'Listing')
  const location = cleanText(listing.location, 34)
  const priceText =
    cleanText(listing.priceText, 24) || (locale === 'mk' ? 'Цена по барање' : 'Price on request')
  return box(
    {
      width: '100%',
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '12px 13px',
      marginBottom: '10px',
      backgroundColor: OG_COLORS.surface,
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '16px',
      boxShadow: `4px 4px 0 ${OG_COLORS.ink}`,
    },
    box(
      {
        flexGrow: 1,
        flexShrink: 1,
        display: 'flex',
        flexDirection: 'column',
        maxWidth: '272px',
        marginRight: '10px',
      },
      box(
        {
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          fontFamily: OG_FONT_BODY,
          fontWeight: 700,
          fontSize: '16px',
          lineHeight: 1.2,
          color: OG_COLORS.ink,
          overflowWrap: 'break-word',
        },
        title,
      ),
      box(
        {
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          marginTop: '5px',
          maxWidth: '272px',
          overflow: 'hidden',
        },
        listing.promoted ? summaryPromotedPill(locale) : null,
        location
          ? box(
              {
                fontFamily: OG_FONT_BODY,
                fontWeight: 500,
                fontSize: '12px',
                lineHeight: 1.15,
                color: OG_COLORS.muted,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
              location,
            )
          : null,
      ),
    ),
    box(
      {
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        maxWidth: '132px',
        fontFamily: OG_FONT_BODY,
        fontWeight: 800,
        fontSize: priceText.length > 14 ? '14px' : '17px',
        lineHeight: 1.1,
        color: OG_COLORS.ink,
        whiteSpace: 'nowrap',
      },
      priceText,
    ),
  )
}

function summaryEmptyTicket(model: SummaryCardModel): ReactNode {
  const countValue = cleanText(model.count?.value ?? '0', 10) || '0'
  const title =
    cleanText(model.emptyTitle, 76) || (model.locale === 'mk' ? 'Нема резултати.' : 'No results.')
  const body = cleanText(model.emptyBody, 150)
  return box(
    {
      width: '100%',
      boxSizing: 'border-box',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '28px 24px',
      backgroundColor: OG_COLORS.surface,
      border: `3px solid ${OG_COLORS.ink}`,
      borderRadius: '22px',
      boxShadow: `6px 6px 0 ${OG_COLORS.ink}`,
      transform: 'rotate(-1deg)',
    },
    box(
      {
        width: '70px',
        height: '70px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: OG_COLORS.butter,
        border: `3px solid ${OG_COLORS.ink}`,
        borderRadius: '18px',
        boxShadow: `3px 3px 0 ${OG_COLORS.ink}`,
        transform: 'rotate(4deg)',
      },
      box(
        {
          fontFamily: OG_FONT_DISPLAY,
          fontWeight: 800,
          fontSize: '28px',
          lineHeight: 1,
          letterSpacing: '-0.03em',
          color: OG_COLORS.ink,
        },
        countValue,
      ),
    ),
    box(
      {
        marginTop: '20px',
        fontFamily: OG_FONT_DISPLAY,
        fontWeight: 700,
        fontSize: '21px',
        lineHeight: 1.2,
        letterSpacing: '-0.02em',
        color: OG_COLORS.ink,
        textAlign: 'center',
        maxWidth: '360px',
      },
      title,
    ),
    body
      ? box(
          {
            marginTop: '10px',
            fontFamily: OG_FONT_BODY,
            fontWeight: 500,
            fontSize: '14px',
            lineHeight: 1.4,
            color: OG_COLORS.muted,
            textAlign: 'center',
            maxWidth: '360px',
          },
          body,
        )
      : null,
  )
}

function summaryRightPanel(model: SummaryCardModel): ReactNode {
  return box(
    {
      width: '492px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      position: 'relative',
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      padding: '24px 22px',
      backgroundColor: TONE_HEX[model.tone],
      borderLeft: `3px solid ${OG_COLORS.ink}`,
    },
    box({
      position: 'absolute',
      top: '-42px',
      right: '-32px',
      width: '138px',
      height: '138px',
      borderRadius: '999px',
      backgroundColor: OG_COLORS.surface,
      border: `3px solid ${OG_COLORS.ink}`,
    }),
    box({
      position: 'absolute',
      bottom: '-30px',
      left: '-24px',
      width: '104px',
      height: '104px',
      borderRadius: '20px',
      backgroundColor: OG_COLORS.butter,
      border: `3px solid ${OG_COLORS.ink}`,
      transform: 'rotate(11deg)',
    }),
    model.listings.length > 0
      ? box(
          {
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
          },
          ...model.listings.map((listing) => summaryListingRow(listing, model.locale)),
        )
      : summaryEmptyTicket(model),
  )
}

/** Dynamic results-board card for search, home, hubs and compare pages. */
export function buildSummaryCardElement(model: SummaryCardModel): ReactNode {
  return cardFrame(summaryLeftPanel(model), summaryRightPanel(model))
}

function adTitleSize(text: string): number {
  const length = text.length
  if (length <= 36) return 36
  if (length <= 60) return 31
  return 27
}

function priceSize(text: string): number {
  const length = text.length
  if (length <= 10) return 58
  if (length <= 14) return 48
  if (length <= 18) return 40
  if (length <= 22) return 34
  return 28
}

function priceSticker(text: string): ReactNode {
  return box(
    {
      display: 'flex',
      alignItems: 'baseline',
      alignSelf: 'flex-start',
      maxWidth: '540px',
      boxSizing: 'border-box',
      padding: '14px 24px',
      backgroundColor: OG_COLORS.butter,
      border: `2px solid ${OG_COLORS.ink}`,
      borderRadius: '16px',
      boxShadow: `5px 5px 0 ${OG_COLORS.ink}`,
      transform: 'rotate(-2deg)',
    },
    box(
      {
        fontFamily: OG_FONT_BODY,
        fontWeight: 700,
        fontSize: `${priceSize(text)}px`,
        lineHeight: 1,
        letterSpacing: '-0.02em',
        color: OG_COLORS.ink,
        whiteSpace: 'nowrap',
      },
      text,
    ),
  )
}

function adBadges(ad: AdDetail, locale: Locale): ReactNode[] {
  const labels: string[] = []
  if (ad.badges.promoted) labels.push(locale === 'mk' ? 'Промотирано' : 'Promoted')
  if (ad.badges.isNew) labels.push(locale === 'mk' ? 'Ново' : 'New')
  if (ad.badges.urgent) labels.push(locale === 'mk' ? 'Итно' : 'Urgent')
  if (ad.badges.company) labels.push(locale === 'mk' ? 'Компанија' : 'Company')
  return labels.map((label) =>
    box(
      {
        display: 'flex',
        alignItems: 'center',
        padding: '4px 10px',
        marginRight: '8px',
        marginBottom: '6px',
        backgroundColor: OG_COLORS.surface,
        border: `2px solid ${OG_COLORS.ink}`,
        borderRadius: '999px',
        fontFamily: OG_FONT_BODY,
        fontWeight: 700,
        fontSize: '12px',
        lineHeight: 1.1,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: OG_COLORS.ink,
      },
      label,
    ),
  )
}

function photoPanel(photoDataUri: string, tone: CategoryTone): ReactNode {
  return box(
    {
      width: '500px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: TONE_HEX[tone],
      borderLeft: `3px solid ${OG_COLORS.ink}`,
    },
    createElement('img', {
      src: photoDataUri,
      width: 497,
      height: 564,
      style: {
        width: '497px',
        height: '564px',
        objectFit: 'cover',
        display: 'flex',
      },
    }),
  )
}

function noPhotoPanel(tone: CategoryTone, locale: Locale): ReactNode {
  const label = locale === 'mk' ? 'Нема слика' : 'No photo'
  const toneHex = TONE_HEX[tone]
  return box(
    {
      width: '500px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: toneHex,
      borderLeft: `3px solid ${OG_COLORS.ink}`,
    },
    posterDecor(),
    box(
      {
        width: '310px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '20px',
        backgroundColor: OG_COLORS.surface,
        border: `3px solid ${OG_COLORS.ink}`,
        borderRadius: '22px',
        boxShadow: `7px 7px 0 ${OG_COLORS.ink}`,
        transform: 'rotate(-2deg)',
      },
      box(
        {
          width: '100%',
          height: '190px',
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
          backgroundColor: OG_COLORS.canvas,
          border: `2px solid ${OG_COLORS.ink}`,
          borderRadius: '14px',
          overflow: 'hidden',
        },
        box({
          position: 'absolute',
          top: '14px',
          right: '14px',
          width: '30px',
          height: '30px',
          borderRadius: '999px',
          backgroundColor: OG_COLORS.cobalt,
          border: `2px solid ${OG_COLORS.ink}`,
        }),
        box(
          {
            width: '92px',
            height: '92px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: OG_COLORS.butter,
            border: `2px solid ${OG_COLORS.ink}`,
            borderRadius: '24px',
            transform: 'rotate(-6deg)',
          },
          box(
            {
              fontFamily: OG_FONT_DISPLAY,
              fontWeight: 800,
              fontSize: '34px',
              lineHeight: 1,
              letterSpacing: '-0.03em',
              color: OG_COLORS.ink,
            },
            '55',
          ),
        ),
      ),
      box(
        {
          marginTop: '16px',
          fontFamily: OG_FONT_BODY,
          fontWeight: 700,
          fontSize: '20px',
          lineHeight: 1.2,
          color: OG_COLORS.ink,
        },
        label,
      ),
    ),
  )
}

function adSpecPills(ad: AdDetail): ReactNode[] {
  const pills: ReactNode[] = []
  const seen = new Set<string>()
  for (const spec of ad.specs) {
    const label = cleanText(spec.label, 18)
    const value = cleanText(spec.value, 32)
    if (!value) continue
    const text = label ? `${label}: ${value}` : value
    if (seen.has(text)) continue
    seen.add(text)
    pills.push(
      box(
        {
          display: 'flex',
          alignItems: 'center',
          padding: '4px 9px',
          marginRight: '6px',
          marginBottom: '5px',
          backgroundColor: OG_COLORS.canvas,
          border: `2px solid ${OG_COLORS.ink}`,
          borderRadius: '10px',
          fontFamily: OG_FONT_BODY,
          fontWeight: 600,
          fontSize: '11px',
          lineHeight: 1.1,
          color: OG_COLORS.ink,
          maxWidth: '272px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        },
        cleanText(text, 48),
      ),
    )
    if (pills.length >= 2) break
  }
  return pills
}

function adLeftPanel(ad: AdDetail, locale: Locale, tone: CategoryTone): ReactNode {
  const fallbackLabel = locale === 'mk' ? 'Оглас' : 'Listing'
  const categoryText = cleanText(ad.categoryName ?? ad.categoryText, 38) || fallbackLabel
  const title = cleanText(ad.title, 140) || fallbackLabel
  const priceText = cleanText(formatPrice(ad.price, locale), 32) || fallbackLabel
  const location = cleanText(ad.locationText ?? ad.cityName, 34)
  const date = formatDate(ad.publishedAt, locale) || cleanText(ad.dateLabel, 20)
  const meta = [location, date, `#${ad.id}`].filter(Boolean).join(' · ')
  const badges = adBadges(ad, locale)
  const specs = adSpecPills(ad)

  return box(
    {
      width: '634px',
      height: '564px',
      boxSizing: 'border-box',
      flexShrink: 0,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '34px 36px',
      backgroundColor: OG_COLORS.surface,
    },
    box(
      {
        display: 'flex',
        flexDirection: 'column',
      },
      headerRow(locale, 24),
      box(
        {
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          marginTop: '26px',
        },
        box(
          {
            display: 'flex',
            alignItems: 'center',
            maxWidth: '500px',
            padding: '6px 14px',
            backgroundColor: TONE_HEX[tone],
            border: `2px solid ${OG_COLORS.ink}`,
            borderRadius: '999px',
          },
          box(
            {
              fontFamily: OG_FONT_BODY,
              fontWeight: 700,
              fontSize: '14px',
              lineHeight: 1.1,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: OG_COLORS.ink,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            },
            categoryText,
          ),
        ),
      ),
      box(
        {
          marginTop: '16px',
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          fontFamily: OG_FONT_DISPLAY,
          fontWeight: 700,
          fontSize: `${adTitleSize(title)}px`,
          lineHeight: 1.18,
          letterSpacing: '-0.02em',
          color: OG_COLORS.ink,
          maxWidth: '560px',
          overflowWrap: 'break-word',
        },
        title,
      ),
      badges.length > 0
        ? box(
            {
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              marginTop: '14px',
              maxWidth: '560px',
            },
            ...badges,
          )
        : null,
      specs.length > 0
        ? box(
            {
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              marginTop: badges.length > 0 ? '10px' : '14px',
              maxWidth: '560px',
            },
            ...specs,
          )
        : null,
    ),
    box(
      {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
      },
      priceSticker(priceText),
      box(
        {
          marginTop: '22px',
          display: 'flex',
          fontFamily: OG_FONT_BODY,
          fontWeight: 500,
          fontSize: '18px',
          lineHeight: 1.2,
          color: OG_COLORS.muted,
          maxWidth: '560px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
        meta,
      ),
    ),
  )
}

export function buildAdCardElement(
  ad: AdDetail,
  locale: Locale,
  photoDataUri: string | null,
): ReactNode {
  const tone = categoryIconFor(ad.categoryId, ad.categoryName ?? ad.categoryText).tone
  return cardFrame(
    adLeftPanel(ad, locale, tone),
    photoDataUri ? photoPanel(photoDataUri, tone) : noPhotoPanel(tone, locale),
  )
}
