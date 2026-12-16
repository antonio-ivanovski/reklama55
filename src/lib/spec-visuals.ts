import { getCategoryIllustrationSlug } from './category-visuals'
import type { Locale } from './domain'
import type { CarBodyVariant } from './filter-heroes'
import { carBodyVariant, colorSwatchHex, fuelSubjectIcon, fuelVisualKey } from './filter-heroes'
import { foldText } from './search-text'
import { colorSwatch, specSubjectIcon, type SpecPill } from './spec-presentation'
import type { SubjectIconSlug } from './subject-icons'

export type SpecFamily =
  | 'cars'
  | 'motorcycles'
  | 'bicycles'
  | 'commercial'
  | 'property-apartment'
  | 'property-house'
  | 'property-land'
  | 'phones'
  | 'computers'
  | 'cameras'
  | 'tv'
  | 'home'
  | 'fashion'
  | 'sports'
  | 'kids'
  | 'jobs'
  | 'services'
  | 'business-tools'
  | 'watches'
  | 'pets'
  | 'food'
  | 'generic'

export type SpecFrame =
  | 'plain'
  | 'year'
  | 'odometer'
  | 'storage'
  | 'diagonal'
  | 'size'
  | 'registration'
  | 'stamp'

export type SpecVisual =
  | { kind: 'brand'; logoName: string }
  | { kind: 'glyph'; slug: SubjectIconSlug }
  | { kind: 'body'; variant: CarBodyVariant }
  | { kind: 'swatch'; hex: string }
  | { kind: 'floor'; level: number; label: string }
  | { kind: 'tally'; count: number; max: number; shape: 'block' | 'dot' }

export interface SpecToken extends SpecPill {
  visual: SpecVisual
  frame: SpecFrame
}

export type SpecIdentity =
  | { kind: 'brand'; logoName: string; text: string }
  | { kind: 'glyph'; slug: SubjectIconSlug; text: string }

export interface SpecView {
  identity: SpecIdentity | null
  /** Compact preview tokens in compact order, with identity consumed. */
  tokens: SpecToken[]
  /** All tokens in full relevance order, including identity tokens. */
  fullTokens: SpecToken[]
}

export interface SpecViewOptions {
  categoryId?: number | null
  categoryName?: string | null
  locale: Locale
}

interface SpecProfile {
  identityKeys: readonly string[]
  /** Compact inline preview order; identity tokens are omitted from previews. */
  priority: readonly string[]
  /** Optional full-surface override; defaults to identityKeys + priority. */
  fullPriority?: readonly string[]
}

const APARTMENT_SLUGS = new Set([
  'apartments',
  'rooms',
  'roommate-shared-flat',
  'travel-apartments',
  'travel-rooms',
  'houses-other',
  'property',
  'property-other',
  'garages',
  'rental',
  'new-construction',
])

const HOUSE_SLUGS = new Set(['houses', 'weekend-houses'])
const MOTORCYCLE_SLUGS = new Set([
  'motorcycles',
  'mopeds',
  'electric-scooters',
  'motorcycle-parts',
  'scooters-and-accessories',
])
const BICYCLE_SLUGS = new Set(['bicycles', 'bike-parts-and-accessories'])
const COMMERCIAL_SLUGS = new Set([
  'trucks',
  'trailers',
  'buses',
  'vans',
  'campers',
  'agricultural-vehicles',
  'boats',
])
const PHONE_SLUGS = new Set([
  'phones',
  'mobile-phones',
  'phones-other',
  'phone-accessories',
  'vintage-phones',
  'landline-phones',
  'tablets',
  'smartwatch',
])
const COMPUTER_SLUGS = new Set([
  'computers',
  'desktops',
  'laptops',
  'computers-other',
  'computer-parts-and-accessories',
  'laptop-parts-and-equipment',
  'servers-and-accessories',
  'gaming-and-gaming-accessories',
  'pc-and-video-games',
  'game-consoles',
  'bitcoin-mining-hardware',
])
const CAMERA_SLUGS = new Set([
  'cameras',
  'digital-video-cameras',
  'analog-video-cameras',
  'camera-accessories',
  'camera-drones',
  'optics',
  'optical-devices',
  'photo-video-and-audio-studio',
])

const TV_SLUG_PATTERN =
  /(?:^|-)tvs?$|tv-photo|home-cinema|hi-fi|hifi|audio-and-video-production|video-projectors|satellite-antennas|blu-ray|mp3-4-5|voice-recorders|vinyl-records|music-and-cd/
const WATCH_SLUG_PATTERN = /watch|jewel|clock/
const HOME_SLUG_PATTERN =
  /home|garden|kitchen|furniture|appliance|bathroom|bedroom|living-room|lamp|lighting|flooring|shelves|heating-and-air|household-supplies|tables-and-chairs|bedroom|textiles/
const FASHION_SLUG_PATTERN =
  /clothing|shoes|fashion|workwear|maternity|cosmetics|perfume|fragrance|makeup|hair-care|face-care|body-care|sun-protection|manicure|pedicure|beauty/
const KIDS_SLUG_PATTERN = /baby|kids|toy|children|kindergarten/
const SPORTS_SLUG_PATTERN =
  /sport|fitness|football|golf|tennis|fishing|camping|hunting|jogging|skiing|adventure|combat|equestrian|rollerblade|skateboard|archery|diving|cycling/
const PET_SLUG_PATTERN = /pets?|paw|animal|hobbies-pets|other-hobbies/
const FOOD_SLUG_PATTERN =
  /food|cooking|bakery|bakeries|cafe|restaurant|cheese|meat|fruit|vegetable|beverage|wine|beer|coffee|tea|spices|supermarket|grocery|frozen|prepared|butcher|dairy|dessert|snack|bread|seafood/
const SERVICE_SLUG_PATTERN =
  /service|agency|repair|salon|studio|hotel|motel|kindergarten|tutoring|transport|delivery|translation|photography|rental|rent-a|wedding|party|event|funeral|security|cleaning|construction|installation|maintenance|towing|storage-rental/
const BUSINESS_TOOLS_SLUG_PATTERN =
  /business|tool|industrial|machine|workshop|workroom|safety-and-security|electrical-and-electronic-equipment|power-and-generators|solar|metallurgy|manufacturing|raw-materials|wholesale|packaging|consumables|professional-tools|construction-equipment/
const FASHION_ROOT_ID = 396
const KIDS_ROOT_ID = 856
const SPORTS_ROOT_ID = 1063
const JOBS_ROOT_ID = 1256
const SERVICES_ROOT_ID = 1255
const BUSINESS_ROOT_ID = 1207
const WATCHES_ROOT_ID = 776
const PETS_ROOT_ID = 1032
const FOOD_ROOT_ID = 1235
const HOME_ROOT_ID = 189
const PROPERTY_ROOT_ID = 157

/**
 * Classifies a listing's category into a spec-presentation family using the
 * live taxonomy icon manifest (levels 1-4 inherit their primary glyph slug)
 * plus conservative title keyword fallbacks for unknown ids.
 */
export function specFamilyFor(
  categoryId: number | null | undefined,
  categoryName?: string | null,
): SpecFamily {
  const slug = getCategoryIllustrationSlug(categoryId, categoryName)
  const foldedName = foldText(categoryName ?? '')

  if (
    slug === 'cars' ||
    slug === 'damaged-vehicles' ||
    slug === 'vehicle-buyout' ||
    slug === 'vehicles'
  ) {
    return 'cars'
  }
  if (MOTORCYCLE_SLUGS.has(slug)) return 'motorcycles'
  if (BICYCLE_SLUGS.has(slug)) return 'bicycles'
  if (COMMERCIAL_SLUGS.has(slug)) return 'commercial'
  if (slug === 'land') return 'property-land'
  if (HOUSE_SLUGS.has(slug)) return 'property-house'
  if (APARTMENT_SLUGS.has(slug) || categoryId === PROPERTY_ROOT_ID) return 'property-apartment'
  if (PHONE_SLUGS.has(slug)) return 'phones'
  if (COMPUTER_SLUGS.has(slug)) return 'computers'
  if (CAMERA_SLUGS.has(slug)) return 'cameras'
  if (TV_SLUG_PATTERN.test(slug)) return 'tv'
  if (WATCH_SLUG_PATTERN.test(slug) || categoryId === WATCHES_ROOT_ID) return 'watches'
  if (
    slug === 'jobs' ||
    slug === 'job-offered' ||
    slug === 'job-wanted' ||
    categoryId === JOBS_ROOT_ID
  ) {
    return 'jobs'
  }
  if (HOME_SLUG_PATTERN.test(slug) || categoryId === HOME_ROOT_ID) return 'home'
  if (FASHION_SLUG_PATTERN.test(slug) || categoryId === FASHION_ROOT_ID) return 'fashion'
  if (KIDS_SLUG_PATTERN.test(slug) || categoryId === KIDS_ROOT_ID) return 'kids'
  if (SPORTS_SLUG_PATTERN.test(slug) || categoryId === SPORTS_ROOT_ID) return 'sports'
  if (PET_SLUG_PATTERN.test(slug) || categoryId === PETS_ROOT_ID) return 'pets'
  if (FOOD_SLUG_PATTERN.test(slug) || categoryId === FOOD_ROOT_ID) return 'food'
  if (BUSINESS_TOOLS_SLUG_PATTERN.test(slug) || categoryId === BUSINESS_ROOT_ID) {
    return 'business-tools'
  }
  if (SERVICE_SLUG_PATTERN.test(slug) || categoryId === SERVICES_ROOT_ID) return 'services'

  // Category title fallback for unknown / unmapped ids.
  if (/avtomobil|\bcars?\b/.test(foldedName)) return 'cars'
  if (/motorcikl|motorcycle|skuter|scooter/.test(foldedName)) return 'motorcycles'
  if (/velosiped|bicycle|\bbikes?\b/.test(foldedName)) return 'bicycles'
  if (/kukja|villa|house/.test(foldedName)) return 'property-house'
  if (/apartman|\bstan|apartment|\bflat\b/.test(foldedName)) return 'property-apartment'
  if (/zemjishte|plac|parcel|\bland\b|plot/.test(foldedName)) return 'property-land'
  if (/telefon|phone|tablet/.test(foldedName)) return 'phones'
  if (/kompjuter|computer|laptop|desktop/.test(foldedName)) return 'computers'
  if (/kamera|camera|foto|photo/.test(foldedName)) return 'cameras'
  if (/televizor|\btv\b|audio/.test(foldedName)) return 'tv'
  if (/rabota|vrabotuvanje|\bjob/.test(foldedName)) return 'jobs'
  if (/usluga|service/.test(foldedName)) return 'services'
  if (/moda|oblek|obleka|clothing|fashion|shoe/.test(foldedName)) return 'fashion'
  if (/sport/.test(foldedName)) return 'sports'
  if (/bebe|det|baby|kid|toy/.test(foldedName)) return 'kids'
  if (/milenik|zhivotni|\bpets?\b|animal/.test(foldedName)) return 'pets'
  if (/hrana|gotvenje|food|cook/.test(foldedName)) return 'food'
  if (/chasovnik|nakit|watch|jewel/.test(foldedName)) return 'watches'
  if (/dom|gradina|home|garden/.test(foldedName)) return 'home'
  if (/biznis|alat|business|tool/.test(foldedName)) return 'business-tools'
  return 'generic'
}

const PROFILES: Record<SpecFamily, SpecProfile> = {
  cars: {
    identityKeys: ['brand', 'model'],
    priority: [
      'body',
      'year',
      'mileage',
      'fuel',
      'transmission',
      'power',
      'engine',
      'registration',
      'color',
      'doors',
      'drivetrain',
      'emission',
      'weight',
      'warranty',
    ],
    fullPriority: [
      'brand',
      'model',
      'year',
      'mileage',
      'body',
      'fuel',
      'transmission',
      'power',
      'engine',
      'emission',
      'registration',
      'color',
      'doors',
      'drivetrain',
      'weight',
      'warranty',
    ],
  },
  motorcycles: {
    identityKeys: ['brand', 'model'],
    priority: [
      'type',
      'year',
      'mileage',
      'engine',
      'power',
      'fuel',
      'color',
      'registration',
      'warranty',
    ],
  },
  bicycles: {
    identityKeys: ['brand', 'model'],
    priority: ['type', 'wheel', 'size', 'color', 'weight', 'condition', 'warranty'],
  },
  commercial: {
    identityKeys: ['brand', 'model', 'type'],
    priority: [
      'year',
      'mileage',
      'fuel',
      'transmission',
      'power',
      'weight',
      'doors',
      'drivetrain',
      'registration',
      'color',
    ],
  },
  'property-apartment': {
    identityKeys: ['houseType', 'rooms', 'area'],
    priority: [
      'floor',
      'heating',
      'condition',
      'parking',
      'furnishing',
      'lift',
      'balcony',
      'bathrooms',
      'orientation',
      'document',
      'warranty',
    ],
    fullPriority: [
      'houseType',
      'area',
      'rooms',
      'floor',
      'condition',
      'heating',
      'parking',
      'furnishing',
      'lift',
      'balcony',
      'bathrooms',
      'orientation',
      'document',
      'warranty',
    ],
  },
  'property-house': {
    identityKeys: ['houseType', 'rooms', 'area', 'plot'],
    priority: [
      'floor',
      'heating',
      'condition',
      'parking',
      'furnishing',
      'lift',
      'balcony',
      'bathrooms',
      'orientation',
      'document',
      'warranty',
    ],
    fullPriority: [
      'houseType',
      'area',
      'plot',
      'rooms',
      'condition',
      'heating',
      'floor',
      'parking',
      'furnishing',
      'lift',
      'balcony',
      'bathrooms',
      'orientation',
      'document',
      'warranty',
    ],
  },
  'property-land': {
    identityKeys: ['landType', 'plot', 'area'],
    priority: ['orientation', 'document', 'condition', 'warranty'],
    fullPriority: ['landType', 'plot', 'area', 'document', 'orientation', 'condition', 'warranty'],
  },
  phones: {
    identityKeys: ['brand', 'model'],
    priority: [
      'hardDrive',
      'memory',
      'screen',
      'color',
      'battery',
      'condition',
      'network',
      'resolution',
      'warranty',
    ],
    fullPriority: [
      'brand',
      'model',
      'hardDrive',
      'memory',
      'condition',
      'battery',
      'screen',
      'color',
      'network',
      'resolution',
      'warranty',
    ],
  },
  computers: {
    identityKeys: ['brand', 'model'],
    priority: [
      'cpu',
      'gpu',
      'memory',
      'hardDrive',
      'screen',
      'resolution',
      'battery',
      'weight',
      'color',
      'condition',
      'warranty',
    ],
  },
  cameras: {
    identityKeys: ['brand', 'model'],
    priority: ['resolution', 'lens', 'screen', 'battery', 'condition', 'color', 'warranty'],
  },
  tv: {
    identityKeys: ['brand', 'model'],
    priority: ['screen', 'size', 'resolution', 'panel', 'network', 'condition', 'warranty'],
  },
  home: {
    identityKeys: ['brand', 'type', 'model'],
    priority: [
      'dimensions',
      'energyClass',
      'volume',
      'color',
      'material',
      'weight',
      'condition',
      'warranty',
    ],
    fullPriority: [
      'brand',
      'model',
      'type',
      'volume',
      'energyClass',
      'dimensions',
      'color',
      'material',
      'weight',
      'condition',
      'warranty',
    ],
  },
  fashion: {
    identityKeys: ['brand', 'model', 'type', 'size'],
    priority: ['color', 'material', 'condition'],
    fullPriority: ['brand', 'type', 'size', 'model', 'condition', 'material', 'color'],
  },
  sports: {
    identityKeys: ['brand', 'type', 'size'],
    priority: ['weight', 'color', 'condition', 'material', 'warranty'],
  },
  kids: {
    identityKeys: ['brand', 'type', 'age'],
    priority: ['size', 'color', 'condition'],
  },
  jobs: {
    identityKeys: [],
    priority: [
      'salary',
      'employment',
      'experience',
      'schedule',
      'remote',
      'education',
      'license',
      'languages',
      'person',
    ],
  },
  services: {
    identityKeys: [],
    priority: [
      'salary',
      'experience',
      'schedule',
      'remote',
      'license',
      'languages',
      'education',
      'condition',
      'warranty',
      'area',
    ],
  },
  'business-tools': {
    identityKeys: ['brand', 'model', 'type'],
    priority: ['power', 'battery', 'hours', 'weight', 'size', 'material', 'condition', 'warranty'],
  },
  watches: {
    identityKeys: ['brand', 'model'],
    priority: ['material', 'movement', 'size', 'color', 'condition', 'warranty'],
  },
  pets: {
    identityKeys: ['brand', 'pet', 'age'],
    priority: ['type', 'size', 'weight', 'condition', 'warranty'],
  },
  food: {
    identityKeys: ['brand', 'type', 'volume'],
    priority: ['weight', 'material', 'condition'],
  },
  generic: {
    identityKeys: ['brand', 'model'],
    priority: [],
  },
}

function fullPriorityFor(profile: SpecProfile): readonly string[] {
  return profile.fullPriority ?? [...profile.identityKeys, ...profile.priority]
}

export function profileForFamily(family: SpecFamily): SpecProfile {
  return PROFILES[family]
}

/** Full-surface relevance order (identity first, then key buying facts). */
export function fullPriorityForFamily(family: SpecFamily): readonly string[] {
  return fullPriorityFor(PROFILES[family])
}

export function parseCountValue(raw: string): number | null {
  const folded = foldText(raw)
  const match = folded.match(/\d+(?:[.,]\d+)?/)
  if (!match?.[0]) return null
  const value = Number(match[0].replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0 || value > 50) return null
  return Math.max(1, Math.round(value))
}

export function parseYearValue(raw: string): number | null {
  const match = raw.match(/\b((?:19|20)\d{2})\b/)
  if (!match?.[1]) return null
  return Number(match[1])
}

export function parseStorageValue(raw: string): number | null {
  const folded = foldText(raw)
  const match = folded.match(/(\d+(?:[.,]\d+)?)\s*(tb|gb|mb)/)
  if (!match?.[1] || !match[2]) return null
  const value = Number(match[1].replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) return null
  const factor = match[2] === 'tb' ? 1024 : match[2] === 'mb' ? 1 / 1024 : 1
  return value * factor
}

export function parseInchesValue(raw: string): number | null {
  const lower = raw.trim().toLowerCase()
  const match = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:″|"|''|инч|инчи|inch|inches|\bin\b)/)
  const bare = !match ? lower.match(/^(\d+(?:[.,]\d+)?)$/) : null
  const token = match?.[1] ?? bare?.[1]
  if (!token) return null
  const value = Number(token.replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0 || value > 150) return null
  return value
}

/**
 * Maps a floor value to a visual stack index: 0 basement, 1 ground floor,
 * 2 first floor, 3 second floor, 4 third+/attic. Returns null when unknown.
 */
export function parseFloorLevel(raw: string): number | null {
  const folded = foldText(raw)
  if (!folded) return null
  if (/podrum|suteren|basement|cellar/.test(folded)) return 0
  if (/prizemje|ground/.test(folded)) return 1
  if (/potkrovje|mansarda|attic/.test(folded)) return 4
  const match = folded.match(/\d+/)
  if (!match?.[0]) return null
  const floor = Number(match[0])
  if (!Number.isFinite(floor) || floor < 0 || floor > 100) return null
  return Math.min(4, 1 + Math.floor(floor))
}

const MATERIAL_SWATCHES: ReadonlyArray<{ pattern: RegExp; hex: string }> = [
  { pattern: /zlat|gold/, hex: '#d4af37' },
  { pattern: /srebr|silver/, hex: '#cbd5e1' },
  { pattern: /celik|steel|inox/, hex: '#94a3b8' },
  { pattern: /drvo|wood|dab|orev/, hex: '#b45309' },
  { pattern: /koza|leather/, hex: '#8b5e3c' },
  { pattern: /pamuk|cotton|bela|white/, hex: '#f8fafc' },
  { pattern: /crna|black|karbon|carbon/, hex: '#101417' },
  { pattern: /platno|canvas|len|linen|svila|silk/, hex: '#e7d8b1' },
]

export function materialSwatchHex(raw: string): string | null {
  const folded = foldText(raw)
  if (!folded) return null
  return MATERIAL_SWATCHES.find((entry) => entry.pattern.test(folded))?.hex ?? null
}

export function conditionGlyphFor(localeText: string): SubjectIconSlug {
  const folded = foldText(localeText)
  if (/renovir|renovat/.test(folded)) return 'condition-renovated'
  if (/izgradba|gradba|construction|new build/.test(folded)) return 'condition-building'
  if (/stara|star|polovn|koristen|\bold\b|\bused\b/.test(folded)) return 'condition-old'
  if (/nova|novo|nov\b|\bnew\b/.test(folded)) return 'condition-new'
  return 'condition'
}

export function homeTypeGlyphFor(value: string): SubjectIconSlug {
  const folded = foldText(value)
  if (/ostanato|\bother\b|\bdrugo\b/.test(folded)) return 'home-other'
  if (/multi|povekje|kolektiv/.test(folded)) return 'home-multifamily'
  if (/dupleks|duplex|lepena|townhouse/.test(folded)) return 'home-townhouse'
  if (/polovina|\bhalf\b/.test(folded)) return 'home-half'
  if (/vila|villa/.test(folded)) return 'home-villa'
  if (/dvo-semejna|dvo semejna|two-family|two family/.test(folded)) return 'home-duplex'
  if (/edna semejna|edna-semejna|samostojna|single|detached/.test(folded)) return 'home-single'
  if (/zgrada|building|block|zgrad/.test(folded)) return 'building'
  if (/kukja|house/.test(folded)) return 'house-type'
  if (/(?:^|\s)stan(?:\s|$)|apartment|flat|garson|garsona/.test(folded)) return 'building'
  return 'home-other'
}

export function landTypeGlyphFor(value: string): SubjectIconSlug {
  const folded = foldText(value)
  if (/gradezhno|gradеzhno|construction|building/.test(folded)) return 'land-construction'
  if (/zemjodelsko|agricultural|farm/.test(folded)) return 'land-agricultural'
  return 'land-other'
}

function motoTypeGlyphFor(folded: string): SubjectIconSlug {
  if (/skuter|scooter/.test(folded)) return 'moto-scooter'
  if (/choper|chopper/.test(folded)) return 'moto-chopper'
  if (/\batv\b|chetiri trkala|quad/.test(folded)) return 'moto-atv'
  if (/terenski|offroad|off-road/.test(folded)) return 'moto-offroad'
  if (/turing|touring/.test(folded)) return 'moto-touring'
  if (/sportski|\bsport\b/.test(folded)) return 'moto-sport'
  if (/kros|enduro|motocross/.test(folded)) return 'moto-enduro'
  return 'moto-other'
}

function bikeTypeGlyphFor(folded: string): SubjectIconSlug {
  if (/elektric|electric|e-bike/.test(folded)) return 'bike-electric'
  return 'bike-mechanical'
}

function glyphVisual(slug: SubjectIconSlug): SpecVisual {
  return { kind: 'glyph', slug }
}

function defaultFrameFor(descriptor: string): SpecFrame {
  switch (descriptor) {
    case 'year':
      return 'year'
    case 'mileage':
      return 'odometer'
    case 'registration':
      return 'registration'
    case 'condition':
      return 'stamp'
    case 'size':
      return 'size'
    default:
      return 'plain'
  }
}

function resolveVisual(
  pill: SpecPill,
  family: SpecFamily,
): { visual: SpecVisual; frame: SpecFrame } {
  const value = pill.text.trim()
  const folded = foldText(value)
  const baseFrame = defaultFrameFor(pill.descriptor)

  switch (pill.descriptor) {
    case 'brand':
      return { visual: { kind: 'brand', logoName: value }, frame: 'plain' }
    case 'body': {
      if (family === 'cars' || family === 'commercial' || family === 'generic') {
        const variant = carBodyVariant(value)
        if (variant !== 'other' || /^(?:other|drugo|ostanato)$/.test(folded)) {
          return { visual: { kind: 'body', variant }, frame: 'plain' }
        }
      }
      return { visual: glyphVisual(specSubjectIcon(pill.icon)), frame: 'plain' }
    }
    case 'fuel': {
      const fuelKey = fuelVisualKey(value)
      return {
        visual: glyphVisual(fuelKey === 'other' ? 'fuel' : fuelSubjectIcon(value)),
        frame: 'plain',
      }
    }
    case 'transmission': {
      if (/poluavtomat|semi/.test(folded))
        return { visual: glyphVisual('transmission'), frame: 'plain' }
      if (/avtomat|automatic|\bauto\b|dsg|tiptronic/.test(folded)) {
        return { visual: glyphVisual('gearbox-auto'), frame: 'plain' }
      }
      if (/rachen|rachn|manual|manue/.test(folded)) {
        return { visual: glyphVisual('gearbox-manual'), frame: 'plain' }
      }
      return { visual: glyphVisual('transmission'), frame: 'plain' }
    }
    case 'color': {
      const hex = pill.swatch ?? colorSwatch(value) ?? colorSwatchHex(value) ?? null
      return hex
        ? { visual: { kind: 'swatch', hex }, frame: 'plain' }
        : { visual: glyphVisual('color'), frame: 'plain' }
    }
    case 'material': {
      const hex = materialSwatchHex(value)
      return hex
        ? { visual: { kind: 'swatch', hex }, frame: 'plain' }
        : { visual: glyphVisual('material'), frame: 'plain' }
    }
    case 'rooms':
    case 'bathrooms':
    case 'seats': {
      const count = parseCountValue(value)
      if (count) {
        const max = pill.descriptor === 'rooms' ? 5 : pill.descriptor === 'seats' ? 6 : 4
        return {
          visual: {
            kind: 'tally',
            count,
            max,
            shape: pill.descriptor === 'seats' ? 'dot' : 'block',
          },
          frame: 'plain',
        }
      }
      return { visual: glyphVisual(specSubjectIcon(pill.icon)), frame: 'plain' }
    }
    case 'floor': {
      const level = parseFloorLevel(value)
      if (level !== null) return { visual: { kind: 'floor', level, label: value }, frame: 'plain' }
      return { visual: glyphVisual('floor'), frame: 'plain' }
    }
    case 'condition':
      return { visual: glyphVisual(conditionGlyphFor(value)), frame: 'stamp' }
    case 'houseType':
      return { visual: glyphVisual(homeTypeGlyphFor(value)), frame: 'plain' }
    case 'landType':
      return { visual: glyphVisual(landTypeGlyphFor(value)), frame: 'plain' }
    case 'hardDrive':
      return {
        visual: glyphVisual('hard-drive'),
        frame: parseStorageValue(value) !== null ? 'storage' : 'plain',
      }
    case 'screen': {
      const inches = parseInchesValue(value)
      return { visual: glyphVisual('screen'), frame: inches !== null ? 'diagonal' : 'plain' }
    }
    case 'size': {
      if (family === 'tv' || family === 'cameras') {
        const inches = parseInchesValue(value)
        if (inches !== null || /^\d+(?:[.,]\d+)?$/.test(value)) {
          return { visual: glyphVisual('screen'), frame: 'diagonal' }
        }
      }
      return { visual: glyphVisual('size'), frame: 'size' }
    }
    case 'plot':
      return { visual: glyphVisual('plot'), frame: 'plain' }
    case 'type': {
      if ((family === 'cars' || family === 'commercial') && folded) {
        const variant = carBodyVariant(value)
        if (variant !== 'other' || /^(?:other|drugo|ostanato)$/.test(folded)) {
          return { visual: { kind: 'body', variant }, frame: 'plain' }
        }
      }
      if (family === 'motorcycles')
        return { visual: glyphVisual(motoTypeGlyphFor(folded)), frame: 'plain' }
      if (family === 'bicycles')
        return { visual: glyphVisual(bikeTypeGlyphFor(folded)), frame: 'plain' }
      if (family === 'property-house' || family === 'property-apartment') {
        return { visual: glyphVisual(homeTypeGlyphFor(value)), frame: 'plain' }
      }
      if (family === 'property-land')
        return { visual: glyphVisual(landTypeGlyphFor(value)), frame: 'plain' }
      return { visual: glyphVisual('tag'), frame: 'plain' }
    }
    default:
      return {
        visual: glyphVisual(specSubjectIcon(pill.icon)),
        frame: baseFrame,
      }
  }
}

export function specVisualFor(
  pill: SpecPill,
  categoryId?: number | null,
  categoryName?: string | null,
): { visual: SpecVisual; frame: SpecFrame } {
  return resolveVisual(pill, specFamilyFor(categoryId, categoryName))
}

function makeToken(pill: SpecPill, family: SpecFamily): SpecToken {
  const { visual, frame } = resolveVisual(pill, family)
  return { ...pill, visual, frame }
}

function sortTokensByPriority(tokens: SpecToken[], priority: readonly string[]): SpecToken[] {
  if (priority.length === 0) return tokens
  const order = new Map(priority.map((key, index) => [key, index]))
  return tokens
    .map((token, index) => ({
      token,
      index,
      rank: order.get(token.descriptor) ?? priority.length,
    }))
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.token)
}

function identityValue(token: SpecToken, locale: Locale): string {
  const value = token.text.trim()
  if (token.descriptor === 'rooms' && /^\d+(?:[.,]\d+)?$/.test(value)) {
    return locale === 'mk' ? `${value} соби` : `${value} rooms`
  }
  if (
    (token.descriptor === 'area' || token.descriptor === 'plot') &&
    /^\d+(?:[.,]\d+)?$/.test(value)
  ) {
    return `${value} m²`
  }
  if (token.descriptor === 'plot' && !/m²|m2|квадрат|aar|ha|хектар/i.test(value)) {
    return value
  }
  return value
}

function identityGlyphFor(token: SpecToken): SubjectIconSlug {
  if (token.visual.kind === 'glyph') return token.visual.slug
  if (token.visual.kind === 'body') return 'body'
  if (token.visual.kind === 'tally') {
    return token.descriptor === 'seats'
      ? 'seats'
      : token.descriptor === 'bathrooms'
        ? 'bathroom'
        : 'rooms'
  }
  if (token.visual.kind === 'floor') return 'floor'
  if (token.visual.kind === 'swatch') return token.descriptor === 'material' ? 'material' : 'color'
  if (token.visual.kind === 'brand') return 'brand'
  return specSubjectIcon(token.icon)
}

function brandDisplayName(raw: string): string {
  const cleaned = raw
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || raw.trim()
}

function buildIdentity(
  tokens: SpecToken[],
  profile: SpecProfile,
  locale: Locale,
): { identity: SpecIdentity | null; remaining: SpecToken[] } {
  if (profile.identityKeys.length === 0) return { identity: null, remaining: tokens }

  const consumed = new Map<string, SpecToken>()
  const remaining: SpecToken[] = []
  for (const token of tokens) {
    if (profile.identityKeys.includes(token.descriptor) && !consumed.has(token.descriptor)) {
      consumed.set(token.descriptor, token)
    } else {
      remaining.push(token)
    }
  }
  const ordered = profile.identityKeys
    .map((key) => consumed.get(key))
    .filter((token): token is SpecToken => token !== undefined)
  if (ordered.length === 0) return { identity: null, remaining: tokens }

  const brandToken = consumed.get('brand')
  if (brandToken) {
    const brandText = brandDisplayName(brandToken.text)
    const modelToken = consumed.get('model')
    const modelText = modelToken?.text.trim() ?? ''
    let primary = brandText
    if (modelText) {
      const lowerBrand = brandText.toLowerCase()
      const lowerModel = modelText.toLowerCase()
      if (lowerModel.startsWith(lowerBrand) || lowerBrand.startsWith(lowerModel)) {
        primary = modelText
      } else {
        primary = `${brandText} ${modelText}`
      }
    }
    const extras = ordered
      .filter((token) => token.descriptor !== 'brand' && token.descriptor !== 'model')
      .map((token) => identityValue(token, locale))
      .filter(Boolean)
    const text = [primary, ...extras].filter(Boolean).join(' · ')
    if (text) return { identity: { kind: 'brand', logoName: brandText, text }, remaining }
  }

  const parts = ordered.map((token) => identityValue(token, locale)).filter(Boolean)
  if (parts.length === 0) return { identity: null, remaining }
  const lead = ordered[0]
  if (!lead) return { identity: null, remaining }
  return {
    identity: {
      kind: 'glyph',
      slug: identityGlyphFor(lead),
      text: parts.join(' · '),
    },
    remaining,
  }
}

/**
 * Builds the visible spec view for a listing: a category-aware identity line
 * (brand logo + model, or property type/rooms/area) plus value-aware visual
 * tiles in profile priority order. Identity tokens are consumed out of the
 * tile list; everything unrecognized stays a plain semantic tile.
 */
export function buildSpecView(
  pills: SpecPill[],
  { categoryId, categoryName, locale }: SpecViewOptions,
): SpecView {
  const family = specFamilyFor(categoryId, categoryName)
  const profile = PROFILES[family]
  const tokens = pills.map((pill) => makeToken(pill, family))
  const { identity, remaining } = buildIdentity(tokens, profile, locale)
  return {
    identity,
    tokens: sortTokensByPriority(remaining, profile.priority),
    fullTokens: sortTokensByPriority(tokens, fullPriorityFor(profile)),
  }
}

export function identityRepeatsTitle(identity: SpecIdentity | null, title: string): boolean {
  if (!identity || identity.kind !== 'brand') return false
  const words = foldText(identity.text)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 2)
  if (words.length === 0) return false
  const titleText = ` ${foldText(title)} `
  return words.some(
    (word) => titleText.includes(` ${word} `) || (word.length >= 5 && titleText.includes(word)),
  )
}

/** Builds all specs as visual tokens in full relevance order (detail grids and compare). */
export function buildSpecTokens(
  pills: SpecPill[],
  categoryId?: number | null,
  categoryName?: string | null,
): SpecToken[] {
  const family = specFamilyFor(categoryId, categoryName)
  const profile = PROFILES[family]
  const tokens = pills.map((pill) => makeToken(pill, family))
  return sortTokensByPriority(tokens, fullPriorityFor(profile))
}
