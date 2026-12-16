import { Check, FileText, ListChecks, MapPin } from 'lucide-react'

import { AdGallery } from '#/components/AdGallery'
import { AdPriceTag } from '#/components/AdStamps'
import { CategoryVisual } from '#/components/CategoryVisual'
import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { ListingFallback } from '#/components/ListingFallback'
import { SpecGrid, SpecTiles } from '#/components/SpecPills'
import {
  adFormControlLabel,
  parseAdPriceInput,
  type AdFormImage,
  type AdFormSchema,
  type AdFormValues,
} from '#/lib/ad-form'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { AdSpec, Locale, Price, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { imageSetFromUrl } from '#/lib/images'
import { presentSpecs } from '#/lib/spec-presentation'
import { buildSpecTokens } from '#/lib/spec-visuals'

interface BuyerPreviewCopy {
  previewLabel: string
  category: string
  untitled: string
  noPrice: string
  typeSell: string
  typeBuy: string
  isNew: string
  isTrade: string
  isSuggestPrice: string
  showDDV: string
  cargoReady: string
  descriptionEmpty: string
  detailsEmpty: string
  locationEmpty: string
  priceLabel: string
  youtube: string
}

function copyFor(locale: Locale): BuyerPreviewCopy {
  if (locale === 'en') {
    return {
      previewLabel: 'Buyer preview',
      category: 'Category',
      untitled: 'Ad title',
      noPrice: 'No price entered',
      typeSell: 'Selling',
      typeBuy: 'Looking to buy',
      isNew: 'New',
      isTrade: 'Trade accepted',
      isSuggestPrice: 'Negotiable',
      showDDV: 'Price includes VAT',
      cargoReady: 'Ready for shipping',
      descriptionEmpty: 'Description is still empty.',
      detailsEmpty: 'No details entered yet.',
      locationEmpty: 'No location selected.',
      priceLabel: 'Price',
      youtube: 'YouTube video',
    }
  }
  return {
    previewLabel: 'Преглед за купувач',
    category: 'Категорија',
    untitled: 'Наслов на огласот',
    noPrice: 'Цена не е внесена',
    typeSell: 'Продавам',
    typeBuy: 'Купувам',
    isNew: 'Ново',
    isTrade: 'Прифаќам замена',
    isSuggestPrice: 'По договор',
    showDDV: 'Со ДДВ',
    cargoReady: 'Подготвено за товар',
    descriptionEmpty: 'Описот сè уште е празен.',
    detailsEmpty: 'Нема внесени детали.',
    locationEmpty: 'Нема избрана локација.',
    priceLabel: 'Цена',
    youtube: 'YouTube видео',
  }
}

function orderImages(images: AdFormImage[], headfile: string | null): AdFormImage[] {
  if (images.length <= 1) return images
  const mainName = headfile ?? images[0]?.name ?? null
  const mainIndex = mainName != null ? images.findIndex((image) => image.name === mainName) : -1
  if (mainIndex <= 0) return images
  const main = images[mainIndex]
  if (!main) return images
  return [main, ...images.filter((_, index) => index !== mainIndex)]
}

function PreviewPriceSticker({
  price,
  rawPrice,
  locale,
  noPrice,
  variant,
  className,
}: {
  price: Price | null
  rawPrice: string
  locale: Locale
  noPrice: string
  variant: 'photo' | 'rail'
  className?: string
}) {
  if (price) {
    return (
      <AdPriceTag
        price={price}
        locale={locale}
        displayCurrency={price.currency === 'MKD' ? 'MKD' : 'EUR'}
        variant={variant}
        className={className}
      />
    )
  }
  return (
    <span
      className={cn(
        'border-ink/40 bg-surface text-ink rounded-tag inline-flex w-fit max-w-full items-center border-2 border-dashed leading-tight font-extrabold break-words',
        variant === 'photo'
          ? 'shadow-tag-sm px-2.5 py-1 text-[13px]'
          : 'shadow-tag px-3 py-2 text-sm',
        className,
      )}
    >
      {rawPrice || noPrice}
    </span>
  )
}

export interface AdBuyerPreviewProps {
  locale: Locale
  taxonomy: Taxonomy
  categoryId: number | null
  values: AdFormValues
  images: AdFormImage[]
  headfile: string | null
  schema: AdFormSchema | null
  compact?: boolean
}

export function AdBuyerPreview({
  locale,
  taxonomy,
  categoryId,
  values,
  images,
  headfile,
  schema,
  compact = false,
}: AdBuyerPreviewProps) {
  const copy = copyFor(locale)
  const categoryPath = categoryBreadcrumb(taxonomy.categories, categoryId)
  const categoryNames = categoryPath.map((category) => categoryOptionLabel(locale, category))
  const categoryLabel = categoryNames.join(' › ')
  const categoryTitle = categoryPath.at(-1)?.title ?? null

  const rawTitle = values.adTitle.trim()
  const hasTitle = rawTitle.length > 0
  const title = hasTitle ? rawTitle : copy.untitled
  const description = values.adDescription.trim()
  const youtube = values.adYoutubeLink.trim()

  const city =
    values.adCity != null
      ? (taxonomy.cities.find((item) => item.id === values.adCity) ?? null)
      : null
  const municipality =
    values.opstina != null
      ? (taxonomy.cities.find((item) => item.id === values.opstina) ?? null)
      : null
  const locationNames: string[] = []
  if (city?.name) locationNames.push(city.name)
  if (municipality?.name && municipality.name !== city?.name) locationNames.push(municipality.name)
  const locationText = locationNames.join(' · ')

  const rawPrice = values.adPrice.trim()
  const parsedPrice = parseAdPriceInput(rawPrice)
  const price: Price | null =
    parsedPrice !== null
      ? { kind: 'fixed', amount: parsedPrice, currency: values.adCurrency, previousAmount: null }
      : values.isSuggestPrice
        ? { kind: 'negotiable', amount: null, currency: values.adCurrency, previousAmount: null }
        : null

  const adTypeLabel = values.adType === 'buy' ? copy.typeBuy : copy.typeSell
  const flagChips = [
    values.isNew ? copy.isNew : null,
    values.isTrade ? copy.isTrade : null,
    values.isSuggestPrice ? copy.isSuggestPrice : null,
    values.showDDV ? copy.showDDV : null,
    values.cargoReady ? copy.cargoReady : null,
  ].filter((flag): flag is string => Boolean(flag))

  const orderedImages = orderImages(images, headfile)
  const galleryImages = orderedImages.flatMap((image) => {
    const set = imageSetFromUrl(image.previewUrl)
    return set ? [set] : []
  })

  const specs: AdSpec[] = []
  for (const control of schema?.controls ?? []) {
    const raw = values.properties[control.key]?.trim() ?? ''
    if (!raw) continue
    const display = adFormControlLabel(control, raw, locale) ?? raw
    specs.push({ propertyId: control.propertyId, label: control.label, value: display })
  }
  const specTokens = buildSpecTokens(presentSpecs(specs, locale), categoryId, categoryTitle)
  const hasSchemaControls = Boolean(schema && schema.controls.length > 0)
  const priceSticker = (
    <PreviewPriceSticker
      price={price}
      rawPrice={rawPrice}
      locale={locale}
      noPrice={copy.noPrice}
      variant={compact ? 'photo' : 'rail'}
    />
  )

  if (compact) {
    return (
      <section
        aria-label={copy.previewLabel}
        className="border-ink/10 bg-surface shadow-card overflow-hidden rounded-[24px] border"
      >
        <div className="border-line bg-canvas/60 flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="font-display text-base font-extrabold tracking-[-0.02em]">
            {copy.previewLabel}
          </h2>
        </div>

        <div className="bg-canvas relative aspect-[4/3] overflow-hidden">
          {galleryImages.length > 0 ? (
            <GalleryCarousel
              images={galleryImages}
              title={title}
              locale={locale}
              priority
              arrowVariant="card"
              className="size-full"
              frameClassName="size-full"
              counterClassName="bottom-2.5 left-2.5"
            />
          ) : (
            <ListingFallback categoryId={categoryId} categoryName={categoryTitle} locale={locale} />
          )}
          <div className="pointer-events-none absolute right-2.5 bottom-2.5 z-20 max-w-[calc(100%-4.75rem)]">
            {priceSticker}
          </div>
        </div>

        <div className="flex flex-col gap-2.5 p-4">
          <p className="text-muted flex items-center gap-1.5 text-[11.5px] font-semibold">
            {categoryId != null && (
              <CategoryVisual
                categoryId={categoryId}
                title={categoryTitle ?? categoryLabel}
                size="2xs"
                className="shrink-0"
              />
            )}
            <span className="min-w-0 truncate">{categoryLabel || copy.category}</span>
          </p>
          <p
            className={cn(
              'text-[15.5px] leading-snug font-bold tracking-[-0.01em] break-words',
              hasTitle ? 'text-ink' : 'text-muted',
            )}
          >
            {title}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="border-line bg-canvas text-ink rounded-full border px-2.5 py-1 text-[11px] font-bold">
              {adTypeLabel}
            </span>
            {flagChips.map((flag) => (
              <span
                key={flag}
                className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold"
              >
                <Check aria-hidden="true" className="text-success size-3 shrink-0" />
                {flag}
              </span>
            ))}
          </div>
          {locationText && (
            <p className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
              <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              <span className="min-w-0 break-words">{locationText}</span>
            </p>
          )}
          <div className="border-line border-t pt-2.5">
            <p
              className={cn(
                'text-xs leading-relaxed break-words whitespace-pre-line',
                description ? 'text-ink/80 line-clamp-3' : 'text-muted font-semibold',
              )}
            >
              {description || copy.descriptionEmpty}
            </p>
          </div>
          {specTokens.length > 0 && (
            <div className="border-line border-t pt-2.5">
              <p className="text-muted text-[10.5px] font-extrabold tracking-[0.08em] uppercase">
                {t(locale, 'ad.specs')}
              </p>
              <SpecTiles
                tokens={specTokens}
                fullTokens={specTokens}
                locale={locale}
                max={4}
                variant="compact"
                className="mt-1.5"
              />
            </div>
          )}
          {youtube && (
            <p className="text-muted text-[11px] leading-snug font-semibold break-all">
              {copy.youtube}: {youtube}
            </p>
          )}
        </div>
      </section>
    )
  }

  return (
    <article aria-label={copy.previewLabel} className="flex min-w-0 flex-col gap-5">
      <header className="border-ink bg-surface shadow-card rounded-[24px] border-2 p-5 sm:p-7">
        <p className="text-cobalt flex items-center gap-1.5 text-xs font-extrabold tracking-[0.08em] uppercase">
          {categoryId != null && (
            <CategoryVisual
              categoryId={categoryId}
              title={categoryTitle ?? categoryLabel}
              size="2xs"
              className="shrink-0"
            />
          )}
          <span className="min-w-0 break-words">{categoryLabel || copy.category}</span>
        </p>
        <h2
          className={cn(
            'font-display mt-2 text-2xl leading-snug font-extrabold tracking-[-0.03em] break-words',
            hasTitle ? 'text-ink' : 'text-muted',
          )}
        >
          {title}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="border-line bg-canvas text-ink rounded-full border px-3 py-1 text-xs font-bold">
            {adTypeLabel}
          </span>
          {flagChips.map((flag) => (
            <span
              key={flag}
              className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold"
            >
              <Check aria-hidden="true" className="text-success size-3.5 shrink-0" />
              {flag}
            </span>
          ))}
        </div>
        <div className="text-muted mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
          {locationText ? (
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              {locationText}
            </span>
          ) : (
            <span>{copy.locationEmpty}</span>
          )}
          <span>{values.adCurrency}</span>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="overflow-hidden rounded-[24px]">
            <AdGallery
              images={galleryImages}
              title={title}
              locale={locale}
              categoryId={categoryId}
              categoryName={categoryTitle}
            />
          </div>

          <section className="border-ink/10 bg-surface shadow-card rounded-[24px] border p-5 sm:p-7">
            {hasSchemaControls && (
              <div>
                <h3 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em]">
                  <ListChecks aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                  {t(locale, 'ad.specs')}
                </h3>
                {specs.length > 0 ? (
                  <SpecGrid
                    specs={specs}
                    locale={locale}
                    categoryId={categoryId}
                    categoryName={categoryTitle}
                  />
                ) : (
                  <p className="text-muted mt-2 text-sm font-semibold">{copy.detailsEmpty}</p>
                )}
              </div>
            )}
            <div className={cn(hasSchemaControls && 'border-ink/10 mt-5 border-t pt-5')}>
              <h3 className="font-display flex items-center gap-2 text-xl font-extrabold tracking-[-0.03em]">
                <FileText aria-hidden="true" className="text-cobalt size-5 shrink-0" />
                {t(locale, 'ad.description')}
              </h3>
              {description ? (
                <p className="text-ink/85 mt-3 text-sm leading-relaxed break-words whitespace-pre-line sm:text-[15px] sm:leading-[1.75]">
                  {description}
                </p>
              ) : (
                <p className="text-muted mt-2 text-sm font-semibold">{copy.descriptionEmpty}</p>
              )}
            </div>
            {youtube && (
              <p className="text-muted border-ink/10 mt-4 border-t pt-4 text-xs font-semibold break-all">
                {copy.youtube}: {youtube}
              </p>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
          <section className="border-ink/10 bg-surface shadow-card rounded-[24px] border p-4">
            <h3 className="text-muted text-[11px] font-extrabold tracking-[0.1em] uppercase">
              {copy.priceLabel}
            </h3>
            <div className="mt-2">{priceSticker}</div>
          </section>
        </aside>
      </div>
    </article>
  )
}
