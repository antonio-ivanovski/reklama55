import type { AdSpec, AdSummary, Locale, RowEnrichment } from './domain'
import type { SubjectIconSlug } from './subject-icons'
import { localizeUpstreamLabel, lookupEnglishLabel, type LocalizedLabel } from './taxonomy-i18n.en'

export type SpecIconName =
  | 'calendar'
  | 'gauge'
  | 'zap'
  | 'fuel'
  | 'cog'
  | 'ruler'
  | 'door'
  | 'layers'
  | 'flame'
  | 'sparkles'
  | 'palette'
  | 'memory'
  | 'hard-drive'
  | 'cpu'
  | 'smartphone'
  | 'tag'
  | 'map-pin'
  | 'building'
  | 'brand'
  | 'model'
  | 'engine'
  | 'drive'
  | 'doors'
  | 'wheel'
  | 'weight'
  | 'lift'
  | 'balcony'
  | 'document'
  | 'dimensions'
  | 'volume'
  | 'energy'
  | 'gpu'
  | 'battery'
  | 'panel'
  | 'network'
  | 'size'
  | 'material'
  | 'movement'
  | 'age'
  | 'employment'
  | 'experience'
  | 'remote'
  | 'schedule'
  | 'hours'
  | 'pet'
  | 'lens'
  | 'plot'
  | 'house-type'
  | 'bathroom'
  | 'parking'
  | 'furnishing'
  | 'orientation'
  | 'seats'
  | 'warranty'
  | 'resolution'
  | 'emissions'
  | 'registration'
  | 'body'
  | 'education'
  | 'license'
  | 'languages'
  | 'person'
  | 'salary'
  | 'type'

export type SpecTone = 'neutral' | 'cobalt' | 'butter' | 'mint' | 'peach' | 'lilac' | 'sky'

export interface SpecPill {
  key: string
  /** Semantic descriptor key resolved from the upstream field label. */
  descriptor: string
  /** Localized spec label (e.g. "Година" / "Year"). */
  label: string
  /** Localized value text; for labeled/generic specs this is only the value. */
  text: string
  /** True when the pill should show "label: value" instead of just the value. */
  labeled: boolean
  icon: SpecIconName
  tone: SpecTone
  swatch?: string
  boolean?: boolean
  /** True when English UI falls back to Macedonian source text. */
  fallback: boolean
}

export const SPEC_SUBJECT: Record<SpecIconName, SubjectIconSlug> = {
  calendar: 'year',
  gauge: 'mileage',
  zap: 'power',
  fuel: 'fuel',
  cog: 'transmission',
  ruler: 'area',
  door: 'rooms',
  layers: 'floor',
  flame: 'heating',
  sparkles: 'condition',
  palette: 'color',
  memory: 'memory',
  'hard-drive': 'hard-drive',
  cpu: 'cpu',
  smartphone: 'screen',
  tag: 'tag',
  'map-pin': 'map-pin',
  building: 'building',
  brand: 'brand',
  model: 'model',
  engine: 'engine',
  drive: 'drivetrain',
  doors: 'doors',
  wheel: 'wheel',
  weight: 'weight',
  lift: 'lift',
  balcony: 'balcony',
  document: 'document',
  dimensions: 'dimensions',
  volume: 'volume',
  energy: 'energy-class',
  gpu: 'gpu',
  battery: 'battery',
  panel: 'panel-type',
  network: 'network',
  size: 'size',
  material: 'material',
  movement: 'movement',
  age: 'age',
  employment: 'employment',
  experience: 'experience',
  remote: 'remote',
  schedule: 'schedule',
  hours: 'hours',
  pet: 'paw',
  lens: 'lens',
  plot: 'plot',
  'house-type': 'house-type',
  bathroom: 'bathroom',
  parking: 'parking',
  furnishing: 'furnishing',
  orientation: 'orientation',
  seats: 'seats',
  warranty: 'warranty',
  resolution: 'resolution',
  emissions: 'emissions',
  registration: 'registration',
  body: 'body',
  education: 'education',
  license: 'license',
  languages: 'languages',
  person: 'person',
  salary: 'price',
  type: 'tag',
}

/** Maps a semantic spec icon name to its custom subject glyph. */
export function specSubjectIcon(icon: SpecIconName): SubjectIconSlug {
  return SPEC_SUBJECT[icon]
}

interface SpecDescriptor {
  key: string
  pattern: RegExp
  icon: SpecIconName
  tone: SpecTone
}

const DESCRIPTORS: SpecDescriptor[] = [
  { key: 'year', pattern: /година|\byear\b/, icon: 'calendar', tone: 'cobalt' },
  { key: 'mileage', pattern: /километр|mileage|\bkm\b|\bкм\b/, icon: 'gauge', tone: 'cobalt' },
  {
    key: 'schedule',
    pattern: /работно време|работни часови|working hours|schedule|смени|shift work/,
    icon: 'schedule',
    tone: 'cobalt',
  },
  {
    key: 'hours',
    pattern: /моточасови|hour meter|engine hours|(?:^|\s)hours(?:\s|$)/,
    icon: 'hours',
    tone: 'butter',
  },
  {
    key: 'power',
    pattern: /сила на мотор|моќност|снага|power|\bkw\b|\bкс\b|\bhp\b/,
    icon: 'zap',
    tone: 'butter',
  },
  {
    key: 'engine',
    pattern:
      /(?:^|\s)мотор(?:\s|$)|моторот|модел на мотор|волумен на мотор|engine|работна зафатнина|кубика|\bcc\b|\bcm3\b/,
    icon: 'engine',
    tone: 'butter',
  },
  { key: 'fuel', pattern: /гориво|fuel/, icon: 'fuel', tone: 'peach' },
  {
    key: 'transmission',
    pattern: /менувач|трансмисија|transmission|gearbox/,
    icon: 'cog',
    tone: 'cobalt',
  },
  {
    key: 'drivetrain',
    pattern: /погон|drivetrain|\b4x4\b|\bawd\b|\bfwd\b|\brwd\b|4wd/,
    icon: 'drive',
    tone: 'cobalt',
  },
  { key: 'doors', pattern: /врати|doors?/, icon: 'doors', tone: 'neutral' },
  {
    key: 'registration',
    pattern: /регистрација|регистриран|registration|registered/,
    icon: 'registration',
    tone: 'neutral',
  },
  { key: 'emission', pattern: /емисија|emission|еуро|euro\s*\d/, icon: 'emissions', tone: 'mint' },
  { key: 'body', pattern: /каросерија|body type|body/, icon: 'body', tone: 'neutral' },
  {
    key: 'houseType',
    pattern: /тип на (?:дом|стан)|вид на (?:дом|стан)|house type|apartment type|home type/,
    icon: 'house-type',
    tone: 'sky',
  },
  {
    key: 'landType',
    pattern: /тип на земјиште|вид на земјиште|land type/,
    icon: 'plot',
    tone: 'mint',
  },
  { key: 'lift', pattern: /лифт|lift|elevator/, icon: 'lift', tone: 'lilac' },
  { key: 'balcony', pattern: /балкон|тераса|balcony|terrace/, icon: 'balcony', tone: 'mint' },
  {
    key: 'document',
    pattern: /документ|имотен лист|deed|title deed|documentation/,
    icon: 'document',
    tone: 'butter',
  },
  { key: 'bathrooms', pattern: /бањи|бања|bathrooms?/, icon: 'bathroom', tone: 'sky' },
  { key: 'plot', pattern: /парцела|plot/, icon: 'ruler', tone: 'mint' },
  {
    key: 'area',
    pattern:
      /површина|area|m²|m2|квадрат|изградена|квадратура|големина на (?:стан|куќа|дом|земјиште|парцела)/,
    icon: 'ruler',
    tone: 'mint',
  },
  { key: 'rooms', pattern: /соби|rooms?|соба/, icon: 'door', tone: 'mint' },
  { key: 'floor', pattern: /спрат|floor|(?:^|\s)кат(?:\s|$)/, icon: 'layers', tone: 'lilac' },
  { key: 'heating', pattern: /греење|heating/, icon: 'flame', tone: 'peach' },
  { key: 'condition', pattern: /состојба|condition/, icon: 'sparkles', tone: 'butter' },
  {
    key: 'furnishing',
    pattern: /опрема|furnishing|equipment|намест/,
    icon: 'furnishing',
    tone: 'lilac',
  },
  { key: 'color', pattern: /боја|color|colour/, icon: 'palette', tone: 'sky' },
  {
    key: 'material',
    pattern: /материјал|material|состав|fabric|ткаенина/,
    icon: 'material',
    tone: 'peach',
  },
  {
    key: 'dimensions',
    pattern: /димензии|dimensions?|мерења/,
    icon: 'dimensions',
    tone: 'mint',
  },
  {
    key: 'battery',
    pattern: /батерија|battery|автономија|kwh|mah/,
    icon: 'battery',
    tone: 'mint',
  },
  {
    key: 'volume',
    pattern: /волумен|зафатнина|volume|капацитет|capacity|литри|litres?/,
    icon: 'volume',
    tone: 'sky',
  },
  {
    key: 'energyClass',
    pattern: /енергетска класа|енергетски разред|energy class|energy rating|енергетска/,
    icon: 'energy',
    tone: 'mint',
  },
  { key: 'gpu', pattern: /графичка|gpu|graphics/, icon: 'gpu', tone: 'cobalt' },
  { key: 'cpu', pattern: /процесор|processor|\bcpu\b/, icon: 'cpu', tone: 'cobalt' },
  {
    key: 'memory',
    pattern: /(?:^|\s)рам(?:\s|$)|рам меморија|\bram\b|memory/,
    icon: 'memory',
    tone: 'lilac',
  },
  {
    key: 'hardDrive',
    pattern: /хард диск|hard drive|drive type|storage|меморија|ssd|hdd/,
    icon: 'hard-drive',
    tone: 'neutral',
  },
  {
    key: 'screen',
    pattern: /екран|screen|display|дисплеј/,
    icon: 'smartphone',
    tone: 'sky',
  },
  {
    key: 'resolution',
    pattern: /резолуција|resolution|мегапиксел|megapixels?/,
    icon: 'resolution',
    tone: 'sky',
  },
  {
    key: 'panel',
    pattern: /тип на панел|panel type|панел|технологија на екран/,
    icon: 'panel',
    tone: 'sky',
  },
  {
    key: 'network',
    pattern: /мрежа|network|5g|4g|\bsim\b|конекција/,
    icon: 'network',
    tone: 'cobalt',
  },
  { key: 'lens', pattern: /објектив|lens|бајонет|mount/, icon: 'lens', tone: 'cobalt' },
  {
    key: 'weight',
    pattern: /тежина|weight|маса|носивост|payload|tonnage|тонова/,
    icon: 'weight',
    tone: 'neutral',
  },
  {
    key: 'wheel',
    pattern: /тркало|wheels?|rim|rim size|димензија на гума|guma/,
    icon: 'wheel',
    tone: 'cobalt',
  },
  { key: 'size', pattern: /големина|\bsize\b|confect/, icon: 'size', tone: 'lilac' },
  {
    key: 'movement',
    pattern: /механизам|movement|кварц|quartz/,
    icon: 'movement',
    tone: 'butter',
  },
  {
    key: 'age',
    pattern: /возраст|\bage\b|години за деца|age range/,
    icon: 'age',
    tone: 'peach',
  },
  { key: 'pet', pattern: /раса|breed|вид на миленик|pet type/, icon: 'pet', tone: 'peach' },
  { key: 'parking', pattern: /паркинг|parking|гаража|garage/, icon: 'parking', tone: 'neutral' },
  { key: 'orientation', pattern: /ориентација|orientation/, icon: 'orientation', tone: 'neutral' },
  { key: 'seats', pattern: /седишта|седиште|seats?/, icon: 'seats', tone: 'peach' },
  { key: 'warranty', pattern: /гаранција|warranty/, icon: 'warranty', tone: 'butter' },
  {
    key: 'employment',
    pattern: /вработување|employment|тип на вработување/,
    icon: 'employment',
    tone: 'cobalt',
  },
  { key: 'experience', pattern: /искуство|experience/, icon: 'experience', tone: 'lilac' },
  {
    key: 'remote',
    pattern: /работа од далечина|remote|work from home/,
    icon: 'remote',
    tone: 'mint',
  },
  {
    key: 'salary',
    pattern: /плата|salary|\bpay\b/,
    icon: 'salary',
    tone: 'butter',
  },
  { key: 'education', pattern: /образование|education/, icon: 'education', tone: 'mint' },
  { key: 'license', pattern: /возачка|license|licence/, icon: 'license', tone: 'sky' },
  { key: 'languages', pattern: /јазиц|languages?/, icon: 'languages', tone: 'sky' },
  { key: 'person', pattern: /^пол(?:\s|$)|gender/, icon: 'person', tone: 'peach' },
  {
    key: 'brand',
    pattern: /^марка(?:\s|$)|^бренд(?:\s|$)|^производител(?:\s|$)|^brand\b|^manufacturer\b/,
    icon: 'brand',
    tone: 'neutral',
  },
  { key: 'model', pattern: /^модел(?:\s|$)|^model\b/, icon: 'model', tone: 'neutral' },
  {
    key: 'type',
    pattern: /^тип(?:\s|$)|^вид(?:\s|$)|^type\b|^kind\b/,
    icon: 'type',
    tone: 'neutral',
  },
]

const GENERIC_DESCRIPTOR: SpecDescriptor = {
  key: 'generic',
  pattern: /$^/,
  icon: 'tag',
  tone: 'neutral',
}

const SEMANTIC_KEYS = new Set(DESCRIPTORS.map((descriptor) => descriptor.key))

function classifyLabel(label: string): SpecDescriptor {
  const lower = label.toLowerCase()
  return DESCRIPTORS.find((descriptor) => descriptor.pattern.test(lower)) ?? GENERIC_DESCRIPTOR
}

const SWATCH_BY_WORD: Record<string, string> = {
  црна: '#101417',
  црн: '#101417',
  црно: '#101417',
  black: '#101417',
  бела: '#f8fafc',
  бел: '#f8fafc',
  бело: '#f8fafc',
  white: '#f8fafc',
  сива: '#9ca3af',
  сив: '#9ca3af',
  сиво: '#9ca3af',
  grey: '#9ca3af',
  gray: '#9ca3af',
  silver: '#c0c5cc',
  сребрена: '#c0c5cc',
  сребрен: '#c0c5cc',
  сина: '#3b82f6',
  син: '#3b82f6',
  сино: '#3b82f6',
  blue: '#3b82f6',
  црвена: '#ef4444',
  црвен: '#ef4444',
  црвено: '#ef4444',
  red: '#ef4444',
  жолта: '#facc15',
  жолт: '#facc15',
  жолто: '#facc15',
  yellow: '#facc15',
  зелена: '#22c55e',
  зелен: '#22c55e',
  зелено: '#22c55e',
  green: '#22c55e',
  кафеава: '#92400e',
  кафеав: '#92400e',
  кафеаво: '#92400e',
  brown: '#92400e',
  портокалова: '#f97316',
  orange: '#f97316',
  виолетова: '#8b5cf6',
  violet: '#8b5cf6',
  purple: '#8b5cf6',
  розева: '#f472b6',
  pink: '#f472b6',
  rosa: '#f472b6',
  златна: '#d4af37',
  златен: '#d4af37',
  gold: '#d4af37',
  беж: '#e7d8b1',
  beige: '#e7d8b1',
}

export function colorSwatch(value: string): string | undefined {
  const normalized = value.trim().toLowerCase()
  if (!normalized) return undefined
  for (const [word, hex] of Object.entries(SWATCH_BY_WORD)) {
    if (
      normalized === word ||
      normalized.startsWith(`${word} `) ||
      normalized.startsWith(`${word}/`) ||
      normalized.startsWith(`${word},`)
    ) {
      return hex
    }
  }
  return undefined
}

function parseBooleanValue(raw: string): boolean | null {
  const value = raw.trim().toLowerCase()
  if (value === 'да' || value === 'yes' || value === 'true') return true
  if (value === 'не' || value === 'no' || value === 'false') return false
  return null
}

function localizeValue(raw: string, locale: Locale): LocalizedLabel {
  const trimmed = raw.trim()
  if (locale === 'mk') return { text: trimmed, fallback: false }
  const english = lookupEnglishLabel(trimmed)
  if (english) return { text: english, fallback: false }
  return { text: trimmed, fallback: true }
}

function booleanText(value: boolean, locale: Locale): string {
  if (locale === 'mk') return value ? 'Да' : 'Не'
  return value ? 'Yes' : 'No'
}

export function presentSpecs(specs: AdSpec[], locale: Locale): SpecPill[] {
  const pills: SpecPill[] = []
  specs.forEach((spec, index) => {
    const labelSource = spec.label.trim()
    const rawValue = spec.value.trim()
    if (!labelSource || !rawValue) return
    const descriptor = classifyLabel(labelSource)
    const labelLoc = localizeUpstreamLabel(labelSource, locale)
    const booleanValue = parseBooleanValue(rawValue)
    const valueLoc = booleanValue !== null ? null : localizeValue(rawValue, locale)
    const semantic = SEMANTIC_KEYS.has(descriptor.key)
    const swatch = descriptor.key === 'color' ? colorSwatch(rawValue) : undefined
    const text =
      booleanValue !== null ? booleanText(booleanValue, locale) : (valueLoc?.text ?? rawValue)
    pills.push({
      key: `${descriptor.key}-${spec.propertyId ?? 'spec'}-${index}`,
      descriptor: descriptor.key,
      label: labelLoc.text,
      text,
      labeled: !semantic,
      icon: descriptor.icon,
      tone: descriptor.tone,
      ...(swatch ? { swatch } : {}),
      ...(booleanValue !== null ? { boolean: true } : {}),
      fallback: labelLoc.fallback || (booleanValue === null && (valueLoc?.fallback ?? false)),
    })
  })
  return pills
}

export function presentImmediateSpecs(specs: string[], locale: Locale): SpecPill[] {
  const pills: SpecPill[] = []
  specs.forEach((rawSpec, index) => {
    const raw = rawSpec.trim()
    if (!raw) return
    const colonIndex = raw.indexOf(':')
    let labelSource = ''
    let valuePart = raw
    if (colonIndex > 0 && colonIndex <= 30) {
      labelSource = raw.slice(0, colonIndex).trim()
      valuePart = raw.slice(colonIndex + 1).trim()
    }
    if (!valuePart) return
    const labelLoc = labelSource ? localizeUpstreamLabel(labelSource, locale) : null

    const roomsMatch = valuePart.match(/^([\d.,]+)\s*(соби|соба|rooms?)$/i)
    if (roomsMatch) {
      const count = roomsMatch[1] ?? ''
      const display = locale === 'mk' ? `${count} соби` : `${count} rooms`
      pills.push({
        key: `rooms-immediate-${index}`,
        descriptor: 'rooms',
        label: locale === 'mk' ? 'Соби' : 'Rooms',
        text: display,
        labeled: false,
        icon: 'door',
        tone: 'mint',
        fallback: false,
      })
      return
    }

    const push = (
      key: string,
      label: string,
      text: string,
      icon: SpecIconName,
      tone: SpecTone,
      labeled: boolean,
      fallback: boolean,
      extra: { swatch?: string; boolean?: boolean } = {},
    ) => {
      pills.push({
        key: `${key}-immediate-${index}`,
        descriptor: key,
        label,
        text,
        labeled,
        icon,
        tone,
        fallback,
        ...extra,
      })
    }

    if (!labelSource && /^(?:19|20)\d{2}$/.test(valuePart)) {
      push(
        'year',
        locale === 'mk' ? 'Година' : 'Year',
        valuePart,
        'calendar',
        'cobalt',
        false,
        false,
      )
      return
    }

    const kmMatch = valuePart.match(/^([\d.,]+)\s*(?:km|км|километри)$/i)
    if (kmMatch && !labelSource) {
      push(
        'mileage',
        locale === 'mk' ? 'Километри' : 'Mileage',
        `${kmMatch[1] ?? ''} km`,
        'gauge',
        'cobalt',
        false,
        false,
      )
      return
    }

    if (!labelSource && /^[\d.,]+\s*kw\b/i.test(valuePart)) {
      push('power', locale === 'mk' ? 'Моќност' : 'Power', valuePart, 'zap', 'butter', false, false)
      return
    }

    const transmissionMatch =
      /^(рачен|автоматски|полуавтоматски|manual|automatic|semi-automatic)$/i.test(valuePart)
    if (transmissionMatch && !labelSource) {
      const loc = localizeValue(valuePart, locale)
      push(
        'transmission',
        locale === 'mk' ? 'Менувач' : 'Transmission',
        loc.text,
        'cog',
        'cobalt',
        false,
        loc.fallback,
      )
      return
    }

    if (
      /^(бензин|дизел|електричен|хибрид|petrol|diesel|electric|hybrid)$/i.test(valuePart) &&
      !labelSource
    ) {
      const loc = localizeValue(valuePart, locale)
      push(
        'fuel',
        locale === 'mk' ? 'Гориво' : 'Fuel',
        loc.text,
        'fuel',
        'peach',
        false,
        loc.fallback,
      )
      return
    }

    const valueLoc = localizeValue(valuePart, locale)
    const labelText = labelLoc?.text ?? (locale === 'mk' ? 'Детали' : 'Details')
    const fallback = (labelLoc?.fallback ?? false) || valueLoc.fallback
    if (labelSource) {
      const descriptor = classifyLabel(labelSource)
      const swatch = descriptor.key === 'color' ? colorSwatch(valuePart) : undefined
      push(
        descriptor.key,
        labelText,
        valueLoc.text,
        descriptor.icon,
        descriptor.tone,
        true,
        fallback,
        swatch ? { swatch } : {},
      )
      return
    }
    const descriptor = classifyLabel(valuePart)
    const swatch = descriptor.key === 'color' ? colorSwatch(valuePart) : undefined
    push(
      descriptor.key,
      labelText,
      valueLoc.text,
      descriptor.icon,
      descriptor.tone,
      descriptor.key === 'generic',
      fallback,
      swatch ? { swatch } : {},
    )
  })
  return pills
}

export function presentAdSpecs(
  ad: Pick<AdSummary, 'specs'>,
  enrichment: RowEnrichment | null | undefined,
  locale: Locale,
): SpecPill[] {
  if (enrichment && enrichment.specs.length > 0) {
    const fromEnriched = presentSpecs(enrichment.specs, locale)
    if (fromEnriched.length > 0) return fromEnriched
  }
  return presentImmediateSpecs(ad.specs, locale)
}
