import { resolveBrandHub, type BrandHubSeed } from './brand-hubs'
import { curatedCategoryTitle, getCuratedCategoryBySlug } from './catalog'
import type { AdSummary, Locale } from './domain'
import { t } from './i18n'
import type { ComparableCriterion, PriceStats } from './price-context'
import type { SearchUrlState } from './search-params'
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  searchItemListJsonLd,
  type BreadcrumbItem,
  type JsonLdNode,
} from './seo'

/**
 * Curated static registry of car-model price guides served at
 * `/{locale}/prices/{slug}`. Every guide reuses a live-verified car brand hub
 * value (`BRAND_HUBS`, category 24, brand control `f31`, model control `f32`);
 * model option ids are never hardcoded and are resolved at runtime from the
 * live filter schema under that brand using `modelLabels` aliases.
 */
export interface PriceGuideSeed {
  /** Unique URL slug under `/{locale}/prices/<slug>`. */
  slug: string
  brandName: string
  modelName: string
  categoryId: 24
  categoryHubSlug: string
  brandHubSlug: string
  brandFilterKey: 'f31'
  brandValue: string
  modelControlKey: 'f32'
  /** Alias labels tried in order against live model options parented to the brand. */
  modelLabels: readonly string[]
  /** Optional localized display aliases (e.g. local spelling). */
  displayAliases?: Partial<Record<Locale, readonly string[]>>
  /** Optional localized short description override for the guides index card. */
  description?: Partial<Record<Locale, string>>
}

interface PriceGuideDefinition {
  slug: string
  brandHubSlug: string
  modelName: string
  modelLabels: readonly string[]
  displayAliases?: Partial<Record<Locale, readonly string[]>>
  description?: Partial<Record<Locale, string>>
}

const CAR_CATEGORY_ID = 24 as const
const CAR_BRAND_FILTER_KEY = 'f31' as const
const CAR_MODEL_CONTROL_KEY = 'f32' as const

function carBrandHub(slug: string): BrandHubSeed {
  const hub = resolveBrandHub(slug)
  if (!hub) throw new Error(`Price guide references unknown brand hub: ${slug}`)
  if (
    hub.categoryId !== CAR_CATEGORY_ID ||
    hub.filterKey !== CAR_BRAND_FILTER_KEY ||
    hub.modelControlKey !== CAR_MODEL_CONTROL_KEY
  ) {
    throw new Error(`Price guide brand hub is not a verified car seed: ${slug}`)
  }
  return hub
}

function buildSeed(definition: PriceGuideDefinition): PriceGuideSeed {
  const hub = carBrandHub(definition.brandHubSlug)
  return {
    slug: definition.slug,
    brandName: hub.displayName,
    modelName: definition.modelName,
    categoryId: CAR_CATEGORY_ID,
    categoryHubSlug: hub.categoryHubSlug,
    brandHubSlug: hub.slug,
    brandFilterKey: CAR_BRAND_FILTER_KEY,
    brandValue: hub.value,
    modelControlKey: CAR_MODEL_CONTROL_KEY,
    modelLabels: definition.modelLabels,
    ...(definition.displayAliases ? { displayAliases: definition.displayAliases } : {}),
    ...(definition.description ? { description: definition.description } : {}),
  }
}

const DEFINITIONS: readonly PriceGuideDefinition[] = [
  {
    slug: 'bmw-118',
    brandHubSlug: 'bmw',
    modelName: '118',
    modelLabels: ['118'],
  },
  {
    slug: 'vw-golf',
    brandHubSlug: 'volkswagen',
    modelName: 'Golf',
    modelLabels: ['Golf', 'Golf 7', 'Golf 6', 'Golf 5', 'Golf 4'],
  },
  {
    slug: 'audi-a4',
    brandHubSlug: 'audi',
    modelName: 'A4',
    modelLabels: ['A4'],
  },
  {
    slug: 'renault-clio',
    brandHubSlug: 'renault',
    modelName: 'Clio',
    modelLabels: ['Clio', 'Clio 5', 'Clio 4', 'Clio 3', 'Clio 2'],
  },
  {
    slug: 'skoda-octavia',
    brandHubSlug: 'skoda',
    modelName: 'Octavia',
    modelLabels: ['Octavia', 'Octavia 4', 'Octavia 3', 'Octavia 2', 'Octavia 1'],
  },
  {
    slug: 'opel-astra',
    brandHubSlug: 'opel',
    modelName: 'Astra',
    modelLabels: ['Astra', 'Astra K', 'Astra J', 'Astra H', 'Astra G'],
  },
  {
    slug: 'vw-passat',
    brandHubSlug: 'volkswagen',
    modelName: 'Passat',
    modelLabels: ['Passat'],
  },
  {
    slug: 'vw-polo',
    brandHubSlug: 'volkswagen',
    modelName: 'Polo',
    modelLabels: ['Polo'],
  },
  {
    slug: 'skoda-fabia',
    brandHubSlug: 'skoda',
    modelName: 'Fabia',
    modelLabels: ['Fabia'],
  },
  {
    slug: 'toyota-corolla',
    brandHubSlug: 'toyota',
    modelName: 'Corolla',
    modelLabels: ['Corolla'],
  },
  {
    slug: 'hyundai-tucson',
    brandHubSlug: 'hyundai',
    modelName: 'Tucson',
    modelLabels: ['Tucson'],
  },
]

export const PRICE_GUIDES: readonly PriceGuideSeed[] = DEFINITIONS.map(buildSeed)

/** Static bounded year bands used with the schema year range control. */
export interface PriceGuideYearBand {
  key: string
  from: number
  to: number
  label: string
  labelEn: string
}

export const PRICE_GUIDE_YEAR_BANDS: readonly PriceGuideYearBand[] = [
  { key: '2021-2026', from: 2021, to: 2026, label: '2021–2026', labelEn: '2021–2026' },
  { key: '2016-2020', from: 2016, to: 2020, label: '2016–2020', labelEn: '2016–2020' },
  { key: '2011-2015', from: 2011, to: 2015, label: '2011–2015', labelEn: '2011–2015' },
  { key: '2006-2010', from: 2006, to: 2010, label: '2006–2010', labelEn: '2006–2010' },
]

export const PRICE_GUIDE_MAX_YEAR_BANDS = 4

export interface PriceGuideLocalizedText {
  mk: string
  en: string
}

export interface PriceGuideEditorialDefinition {
  summary: PriceGuideLocalizedText
  overview: PriceGuideLocalizedText
  buyingTips: { mk: readonly string[]; en: readonly string[] }
  comparison: PriceGuideLocalizedText
  relatedSlugs: readonly string[]
}

/**
 * Original, model-specific bilingual editorial content. Summaries appear on the
 * guides index; the rest provides buying checks, comparison guidance and
 * related guide links. It deliberately avoids hardcoded prices or claims that
 * are not supported by the listing data or general model knowledge.
 */
export const PRICE_GUIDE_EDITORIAL: Readonly<Record<string, PriceGuideEditorialDefinition>> = {
  'bmw-118': {
    summary: {
      mk: 'BMW 118: проценети цени по години, што влијае на цената и споредба со ривалите.',
      en: 'BMW 118: estimated prices by year, what moves the price and how it compares with rivals.',
    },
    overview: {
      mk: 'BMW 118 е премиум компактен хечбек или седан од 1-серијата, со заден или преден погон зависно од генерацијата и избор на бензински и дизел мотори. Често се споредува и со поевтини компактни автомобили, но цената ја креваат премиум опремата и сервисните трошоци.',
      en: 'The BMW 118 is a premium compact hatchback or sedan from the 1 Series, with rear- or front-wheel drive depending on the generation and a choice of petrol and diesel engines. It is often compared with cheaper compact cars, while premium equipment and servicing costs lift the price.',
    },
    buyingTips: {
      mk: [
        'Провери го сервисното досие и интервалите за масло, филтри и менувач, особено кај дизел верзиите со DPF.',
        'Утврди дали возилото е од генерацијата со заден или преден погон и тестирај го однесувањето пред купување.',
        'Прегледај ја состојбата на турбо, каиш или ланец, ладењето и електрониката, вклучително и опремата.',
        'Спореди километражата со годините и побарај доказ за редовно сервисирање пред да ја прифатиш цената.',
      ],
      en: [
        'Check the service history and oil, filter and gearbox intervals, especially on diesel versions with a DPF.',
        'Confirm whether it is the rear- or front-wheel-drive generation and test the handling before buying.',
        'Inspect turbo, belt or chain, cooling and electronics, including the installed equipment.',
        'Compare mileage with age and ask for proof of regular servicing before accepting the price.',
      ],
    },
    comparison: {
      mk: 'Ако бараш поголем комфор и простор, Audi A4 и Volkswagen Passat се следниот чекор, додека Volkswagen Golf и Opel Astra нудат пониски трошоци за одржување за сличен буџет.',
      en: 'If you want more comfort and space, the Audi A4 and Volkswagen Passat are the next step, while the Volkswagen Golf and Opel Astra offer lower running costs for a similar budget.',
    },
    relatedSlugs: ['audi-a4', 'vw-golf', 'vw-passat', 'opel-astra'],
  },
  'vw-golf': {
    summary: {
      mk: 'Volkswagen Golf: проценети цени по генерации, клучни проверки при купување и споредба со Astra, Octavia и Clio.',
      en: 'Volkswagen Golf: estimated prices across generations, key buying checks and comparison with the Astra, Octavia and Clio.',
    },
    overview: {
      mk: 'Volkswagen Golf е севкупен компактен модел во хечбек и караван форма, со бројни генерации и мотори што значително влијаат на цената. Одговара на возачи што бараат практичност, стабилни делови и широка понуда на пазарот.',
      en: 'The Volkswagen Golf is an all-round compact hatchback and estate with many generations and engines that significantly affect the price. It suits drivers who want practicality, dependable parts and a broad choice on the market.',
    },
    buyingTips: {
      mk: [
        'Прво утврди ја генерацијата (Golf 4–8) и моторот, бидејќи разликите во цена и одржување се големи.',
        'За автоматски менувач (DSG) побарај доказ за менување на маслото по пропишаниот интервал.',
        'Провери каиш или ланец зависно од моторот, турбо, DPF кај дизел и состојба на подвозјето.',
        'Провери дали километражата одговара на годините и сервисните записи, особено кај увезени возила.',
      ],
      en: [
        'Identify the generation (Golf 4–8) and engine first, because price and maintenance differences are large.',
        'For an automatic (DSG) gearbox, ask for proof of gearbox oil changes at the recommended interval.',
        'Check the belt or chain for the engine version, plus turbo, diesel DPF and suspension condition.',
        'Check whether mileage matches age and service records, especially on imported cars.',
      ],
    },
    comparison: {
      mk: 'Golf е поскап за одржување од Renault Clio и Skoda Fabia, но е поблизок по простор и возни својства до Opel Astra и Skoda Octavia.',
      en: 'The Golf costs more to maintain than the Renault Clio and Skoda Fabia, but is closer in space and driving feel to the Opel Astra and Skoda Octavia.',
    },
    relatedSlugs: ['opel-astra', 'skoda-octavia', 'vw-polo', 'renault-clio'],
  },
  'audi-a4': {
    summary: {
      mk: 'Audi A4: проценети цени по години, што да проверите кај TDI/TFSI и quattro и споредба со Passat и Octavia.',
      en: 'Audi A4: estimated prices by year, what to check on TDI/TFSI and quattro versions, and comparison with the Passat and Octavia.',
    },
    overview: {
      mk: 'Audi A4 е премиум средно голем седан или караван, достапен со преден или quattro погон и повеќе бензински и дизел мотори. Цената најмногу зависи од генерацијата, моторот, опремата и сервисната историја.',
      en: 'The Audi A4 is a premium mid-size sedan or estate available with front-wheel or quattro drive and a range of petrol and diesel engines. Price depends most on generation, engine, equipment and service history.',
    },
    buyingTips: {
      mk: [
        'Провери дали е quattro или само преден погон и дали менувачот е рачен, S-tronic или multitronic, со доказ за сервис.',
        'Кај постарите генерации провери каиш или ланец, пумпа за вода и потрошувачка на масло кај TFSI моторите.',
        'Провери ја состојбата на подвозјето, електрониката и DPF/EGR кај дизелите.',
        'Спореди ја опремата (светла, спортски седишта, инфотејнмент) со цената и не плаќај за недокажани додатоци.',
      ],
      en: [
        'Check whether it is quattro or front-wheel drive and whether the gearbox is manual, S-tronic or multitronic, with service proof.',
        'On older generations check the belt or chain, water pump and oil consumption on TFSI engines.',
        'Inspect suspension, electronics and DPF/EGR condition on diesels.',
        'Compare equipment (lights, sport seats, infotainment) with the price and do not pay for undocumented extras.',
      ],
    },
    comparison: {
      mk: 'Audi A4 нуди повеќе премиум од Volkswagen Passat и Skoda Octavia, но тие се поевтини за одржување; BMW 118 е компактен премиум избор со помало купе.',
      en: 'The Audi A4 offers more premium feel than the Volkswagen Passat and Skoda Octavia, which cost less to maintain; the BMW 118 is a compact premium choice with a smaller body.',
    },
    relatedSlugs: ['vw-passat', 'skoda-octavia', 'bmw-118'],
  },
  'renault-clio': {
    summary: {
      mk: 'Renault Clio: проценети цени по години, практични проверки пред купување и споредба со Polo, Fabia и Golf.',
      en: 'Renault Clio: estimated prices by year, practical pre-purchase checks and comparison with the Polo, Fabia and Golf.',
    },
    overview: {
      mk: 'Renault Clio е популарен мал градски автомобил со повеќе генерации, бензински и дизел мотори и економични трошоци за возење. Најпогоден е за градска употреба и како прв автомобил.',
      en: 'The Renault Clio is a popular small city car with several generations, petrol and diesel engines and economical running costs. It is best suited to urban use and first-car buyers.',
    },
    buyingTips: {
      mk: [
        'Утврди ја генерацијата (Clio 2–5) и моторот; постарите дизели бараат посебна проверка на турбо и DPF.',
        'Провери каиш или ланец и сервисна историја, како и состојбата на менувачот и спојницата кај рачните верзии.',
        'Тестирај ја целата електроника (прозорци, клима, централно заклучување) бидејќи поправките можат да бидат скапи.',
        'Провери подвозје и рѓа на постарите примероци, особено на прагови и под.',
      ],
      en: [
        'Identify the generation (Clio 2–5) and engine; older diesels need a closer check of turbo and DPF.',
        'Check the belt or chain and service history, plus gearbox and clutch condition on manual versions.',
        'Test all electronics (windows, climate, central locking) because repairs can be expensive.',
        'Check suspension and rust on older examples, especially sills and underbody.',
      ],
    },
    comparison: {
      mk: 'Volkswagen Polo и Skoda Fabia се директни ривали со слична големина, додека Opel Astra и Volkswagen Golf нудат повеќе простор за малку повисок буџет.',
      en: 'The Volkswagen Polo and Skoda Fabia are direct rivals of similar size, while the Opel Astra and Volkswagen Golf offer more space for a slightly higher budget.',
    },
    relatedSlugs: ['vw-polo', 'skoda-fabia', 'opel-astra', 'vw-golf'],
  },
  'skoda-octavia': {
    summary: {
      mk: 'Skoda Octavia: проценети цени по години, совети за проверка на TDI/TSI и споредба со Golf, Passat и A4.',
      en: 'Skoda Octavia: estimated prices by year, checks for TDI/TSI versions and comparison with the Golf, Passat and A4.',
    },
    overview: {
      mk: 'Skoda Octavia е просторен компактен или средно голем автомобил, често во караван форма, познат по практичноста и големото багажно одделение. Цената варира според генерацијата, моторот, опремата и историјата на користење.',
      en: 'The Skoda Octavia is a spacious compact or mid-size car, often as an estate, known for practicality and a large boot. Price varies with generation, engine, equipment and ownership history.',
    },
    buyingTips: {
      mk: [
        'Провери дали е користена како службено возило или такси, бидејќи големата километража влијае на цената и одржувањето.',
        'Кај DSG менувачот побарај доказ за сервис, а кај дизелите провери DPF, EGR и турбо.',
        'Провери каиш или ланец зависно од моторот и состојба на подвозје и сопирачки.',
        'Провери дали опремата (греење на седишта, навигација, камери) е навистина присутна и исправна.',
      ],
      en: [
        'Check whether it was used as a fleet or taxi car, because high mileage affects price and maintenance.',
        'For the DSG gearbox ask for service proof, and on diesels check DPF, EGR and turbo.',
        'Check the belt or chain for the engine version, plus suspension and brakes.',
        'Confirm that equipment (heated seats, navigation, cameras) is actually fitted and working.',
      ],
    },
    comparison: {
      mk: 'Octavia дели платформа со Volkswagen Golf, но нуди повеќе простор; Volkswagen Passat и Audi A4 се поголеми и поскапи, а Opel Astra е поевтина алтернатива.',
      en: 'The Octavia shares its platform with the Volkswagen Golf but offers more space; the Volkswagen Passat and Audi A4 are larger and dearer, while the Opel Astra is a cheaper alternative.',
    },
    relatedSlugs: ['vw-golf', 'vw-passat', 'audi-a4', 'opel-astra'],
  },
  'opel-astra': {
    summary: {
      mk: 'Opel Astra: проценети цени по години, клучни проверки пред купување и споредба со Golf, Octavia и Corolla.',
      en: 'Opel Astra: estimated prices by year, key checks before buying and comparison with the Golf, Octavia and Corolla.',
    },
    overview: {
      mk: 'Opel Astra е компактен хечбек или караван со неколку генерации и широк избор на бензински и дизел мотори. Често е достапен по пристапна цена во споредба со германските ривали.',
      en: 'The Opel Astra is a compact hatchback or estate with several generations and a wide choice of petrol and diesel engines. It is often available at an approachable price compared with German rivals.',
    },
    buyingTips: {
      mk: [
        'Утврди ја генерацијата (Astra G/H/J/K) и моторот, бидејќи разликите во цена и делови се значителни.',
        'Провери каиш или ланец, пумпа за вода и сервисна историја, особено кај дизел верзиите.',
        'Тестирај ја електрониката, климата и автоматскиот менувач ако е присутен.',
        'Провери подвозје, сопирачки и рѓа на постарите модели пред договор.',
      ],
      en: [
        'Identify the generation (Astra G/H/J/K) and engine, because price and parts differences are significant.',
        'Check belt or chain, water pump and service history, especially on diesel versions.',
        'Test electronics, climate control and the automatic gearbox if fitted.',
        'Check suspension, brakes and rust on older models before agreeing a deal.',
      ],
    },
    comparison: {
      mk: 'Volkswagen Golf и Skoda Octavia се поскапи, но имаат поширока сервисна мрежа и побарувачка; Renault Clio е помал и поевтин, а Toyota Corolla е силна алтернатива за ниски трошоци за одржување.',
      en: 'The Volkswagen Golf and Skoda Octavia cost more but have wider service coverage and demand; the Renault Clio is smaller and cheaper, while the Toyota Corolla is a strong alternative for low running costs.',
    },
    relatedSlugs: ['vw-golf', 'skoda-octavia', 'renault-clio', 'toyota-corolla'],
  },
  'vw-passat': {
    summary: {
      mk: 'Volkswagen Passat: проценети цени по години, што да проверите кај TDI/TSI и споредба со Octavia и A4.',
      en: 'Volkswagen Passat: estimated prices by year, what to check on TDI/TSI versions and comparison with the Octavia and A4.',
    },
    overview: {
      mk: 'Volkswagen Passat е средно голем седан или караван со простор за семејство и долги патувања. Постарите генерации се пристапни, додека поновите со повеќе опрема и посилни мотори значително го креваат буџетот.',
      en: 'The Volkswagen Passat is a mid-size sedan or estate with room for a family and long journeys. Older generations are accessible, while newer cars with more equipment and stronger engines raise the budget considerably.',
    },
    buyingTips: {
      mk: [
        'Провери дали е возено како службено возило или такси и побарај целосна сервисна историја со доказ за километража.',
        'Кај DSG менувачот провери сервис на масло, а кај дизелите DPF, EGR и турбо.',
        'Провери каиш или ланец, подвозје и електроника (мултимедија, клима, сензори).',
        'Спореди ги трошоците за одржување со поновите генерации пред да избереш постар модел со повеќе опрема.',
      ],
      en: [
        'Check whether it was used as a fleet or taxi car and ask for a full service history with mileage proof.',
        'For the DSG gearbox check oil service, and on diesels check DPF, EGR and turbo.',
        'Check belt or chain, suspension and electronics (infotainment, climate, sensors).',
        'Compare maintenance costs with newer generations before choosing an older, highly equipped car.',
      ],
    },
    comparison: {
      mk: 'Skoda Octavia нуди сличен простор по пониска цена, Audi A4 е премиум алтернатива, а Toyota Corolla е поекономична за градска употреба.',
      en: 'The Skoda Octavia offers similar space at a lower price, the Audi A4 is a premium alternative, and the Toyota Corolla is more economical for urban use.',
    },
    relatedSlugs: ['skoda-octavia', 'audi-a4', 'toyota-corolla', 'hyundai-tucson'],
  },
  'vw-polo': {
    summary: {
      mk: 'Volkswagen Polo: проценети цени по години, практични проверки и споредба со Clio и Fabia.',
      en: 'Volkswagen Polo: estimated prices by year, practical checks and comparison with the Clio and Fabia.',
    },
    overview: {
      mk: 'Volkswagen Polo е мал градски хечбек со цврста изработка и широка понуда на бензински и дизел мотори. Погоден е за градско возење, но просторот е ограничен за подолги семејни патувања.',
      en: 'The Volkswagen Polo is a small city hatchback with solid build quality and a wide choice of petrol and diesel engines. It suits urban driving, though space is limited for longer family trips.',
    },
    buyingTips: {
      mk: [
        'Утврди ја генерацијата (9N, 6R, 6C или понова) и моторот пред да ја споредиш цената.',
        'Кај 1.2/1.4 TSI моторите провери ланец и сервисна историја; кај DSG провери масло на менувач.',
        'Провери клима, електроника, подвозје и рѓа на постарите примероци.',
        'Тестирај го возилото во градски услови и провери дали километражата одговара на сервисните записи.',
      ],
      en: [
        'Identify the generation (9N, 6R, 6C or newer) and engine before comparing the price.',
        'On 1.2/1.4 TSI engines check the chain and service history; on DSG check gearbox oil.',
        'Check climate control, electronics, suspension and rust on older examples.',
        'Test the car in city conditions and verify that mileage matches service records.',
      ],
    },
    comparison: {
      mk: 'Renault Clio и Skoda Fabia се директни ривали со слична големина и пониска цена, додека Volkswagen Golf нуди повеќе простор и удобност.',
      en: 'The Renault Clio and Skoda Fabia are direct rivals of similar size and lower price, while the Volkswagen Golf offers more space and comfort.',
    },
    relatedSlugs: ['renault-clio', 'skoda-fabia', 'vw-golf'],
  },
  'skoda-fabia': {
    summary: {
      mk: 'Skoda Fabia: проценети цени по години, што да проверите при купување и споредба со Polo и Clio.',
      en: 'Skoda Fabia: estimated prices by year, what to check when buying and comparison with the Polo and Clio.',
    },
    overview: {
      mk: 'Skoda Fabia е практичен мал автомобил со хечбек и караван верзии, познат по големиот простор во класата и достапните делови. Често е избор за градско возење и семејство со помал буџет.',
      en: 'The Skoda Fabia is a practical small car in hatchback and estate forms, known for generous space in its class and accessible parts. It is often chosen for city driving and families on a smaller budget.',
    },
    buyingTips: {
      mk: [
        'Провери ја генерацијата (Mk1–Mk4) и моторот, особено кај 1.2 TSI бензинските верзии.',
        'Побарај доказ за менување на каиш или ланец, масло и редовно сервисирање.',
        'Провери рѓа на под и прагови кај постарите модели и состојба на подвозје.',
        'Тестирај клима, електроника и рачен или автоматски менувач пред да ја прифатиш цената.',
      ],
      en: [
        'Identify the generation (Mk1–Mk4) and engine, especially on 1.2 TSI petrol versions.',
        'Ask for proof of belt or chain changes, oil service and regular maintenance.',
        'Check rust on the floor and sills of older models, plus suspension condition.',
        'Test climate control, electronics and the manual or automatic gearbox before accepting the price.',
      ],
    },
    comparison: {
      mk: 'Volkswagen Polo дели многу делови со Fabia, но е поскап; Renault Clio е слична алтернатива, а Toyota Corolla нуди поголем простор и понови хибридни опции.',
      en: 'The Volkswagen Polo shares many parts with the Fabia but costs more; the Renault Clio is a similar alternative, while the Toyota Corolla offers more space and newer hybrid options.',
    },
    relatedSlugs: ['vw-polo', 'renault-clio', 'toyota-corolla'],
  },
  'toyota-corolla': {
    summary: {
      mk: 'Toyota Corolla: проценети цени по години, проверки за хибрид и бензин и споредба со Golf и Astra.',
      en: 'Toyota Corolla: estimated prices by year, hybrid and petrol checks, and comparison with the Golf and Astra.',
    },
    overview: {
      mk: 'Toyota Corolla е еден од најпознатите компактни автомобили, достапен како седан или хечбек со бензински и хибридни погонски системи. Побараните хибридни верзии често имаат повисока цена, но и пониска потрошувачка.',
      en: 'The Toyota Corolla is one of the best-known compact cars, sold as a sedan or hatchback with petrol and hybrid powertrains. Hybrid versions often carry a higher asking price but use less fuel.',
    },
    buyingTips: {
      mk: [
        'Кај хибрид верзиите провери состојба на батеријата, сервисна историја и километража и побарај доказ за сервисирање на хибридниот систем.',
        'Кај бензинските верзии провери каиш или ланец, сервисна историја и состојба на CVT или автоматски менувач.',
        'Провери дали возилото е користено за такси или возен парк и спореди ја километражата со годините.',
        'Тестирај ја електрониката, климата и подвозјето и провери рѓа на постарите модели.',
      ],
      en: [
        'On hybrids, check battery condition, service history and mileage, and ask for proof of hybrid system servicing.',
        'On petrol versions check belt or chain, service history and CVT or automatic gearbox condition.',
        'Check whether the car was used as a taxi or fleet vehicle and compare mileage with age.',
        'Test electronics, climate control and suspension, and check rust on older models.',
      ],
    },
    comparison: {
      mk: 'Volkswagen Golf и Opel Astra нудат слична практичност, но Corolla е почесто избирана поради хибридните верзии и ниските трошоци за одржување; Skoda Octavia е поголема за семејства.',
      en: 'The Volkswagen Golf and Opel Astra offer similar practicality, but the Corolla is often chosen for its hybrid versions and low running costs; the Skoda Octavia is larger for families.',
    },
    relatedSlugs: ['opel-astra', 'vw-golf', 'skoda-octavia', 'hyundai-tucson'],
  },
  'hyundai-tucson': {
    summary: {
      mk: 'Hyundai Tucson: проценети цени по години, што да проверите кај SUV и споредба со Passat и Octavia.',
      en: 'Hyundai Tucson: estimated prices by year, what to check on an SUV and comparison with the Passat and Octavia.',
    },
    overview: {
      mk: 'Hyundai Tucson е популарен компактен SUV со преден или погон на сите тркала и избор на бензински, дизел и хибридни верзии во поновите генерации. Нуди високо седење и повеќе простор од хечбек, но трошоците зависат од погонот и опремата.',
      en: 'The Hyundai Tucson is a popular compact SUV with front- or all-wheel drive and petrol, diesel and hybrid versions in newer generations. It offers a higher seating position and more space than a hatchback, while costs depend on drivetrain and equipment.',
    },
    buyingTips: {
      mk: [
        'Провери дали е преден или 4x4 погон и тестирај го механизмот на погонот пред купување.',
        'Кај дизелите провери DPF, EGR и турбо; кај хибридните верзии провери батерија и сервисна историја.',
        'Провери автоматски менувач, клима и електроника и побарај доказ за редовно сервисирање.',
        'Провери подвозје и рѓа на постарите модели и спореди ја опремата со цената.',
      ],
      en: [
        'Check whether it is front- or 4x4 drive and test the drivetrain before buying.',
        'On diesels check DPF, EGR and turbo; on hybrids check battery and service history.',
        'Check automatic gearbox, climate control and electronics, and ask for proof of regular servicing.',
        'Check suspension and rust on older models, and compare equipment with the price.',
      ],
    },
    comparison: {
      mk: 'Hyundai Tucson е SUV избор, додека Volkswagen Passat и Skoda Octavia нудат пониско седење и помала потрошувачка за сличен буџет; Toyota Corolla е помала и поекономична алтернатива.',
      en: 'The Hyundai Tucson is the SUV choice, while the Volkswagen Passat and Skoda Octavia offer a lower seating position and lower fuel use for a similar budget; the Toyota Corolla is a smaller, more economical alternative.',
    },
    relatedSlugs: ['vw-passat', 'skoda-octavia', 'toyota-corolla'],
  },
}

export type PriceGuideUnavailableReason =
  | 'unknown-guide'
  | 'model-unavailable'
  | 'upstream-unavailable'

export interface PriceGuideUnavailableData {
  available: false
  reason: PriceGuideUnavailableReason
}

export interface PriceGuideYearBandData {
  key: string
  label: string
  labelEn: string
  from: number
  to: number
  stats: PriceStats
}

export interface PriceGuideAvailableData {
  available: true
  seed: PriceGuideSeed
  filters: Record<string, string>
  criteria: ComparableCriterion[]
  stats: PriceStats | null
  yearBands: PriceGuideYearBandData[]
  activeListings: AdSummary[]
  activeListingsUnavailable: boolean
  sourceTotal: number
  searchState: SearchUrlState
  searchQuery: string
}

export type PriceGuideData = PriceGuideUnavailableData | PriceGuideAvailableData

const BY_SLUG = new Map(PRICE_GUIDES.map((seed) => [seed.slug, seed]))

/** Resolves a URL slug (case-insensitive, trimmed) to a curated price guide. */
export function resolvePriceGuide(slug: string | null | undefined): PriceGuideSeed | null {
  if (!slug) return null
  return BY_SLUG.get(slug.trim().toLowerCase()) ?? null
}

/** Canonical path for one price guide in a locale. */
export function priceGuidePath(locale: Locale, slug: string): string {
  return `/${locale}/prices/${slug}`
}

/** Canonical path for the price guides index in a locale. */
export function priceGuideIndexPath(locale: Locale): string {
  return `/${locale}/prices`
}

export interface PriceGuidePair {
  slug: string
  mk: string
  en: string
}

/**
 * Locale pairs for hreflang/sitemap entries: the `/prices` index pair first,
 * then one pair per curated guide.
 */
export function listPriceGuidePairs(): PriceGuidePair[] {
  return [
    { slug: 'index', mk: priceGuideIndexPath('mk'), en: priceGuideIndexPath('en') },
    ...PRICE_GUIDES.map((seed) => ({
      slug: seed.slug,
      mk: priceGuidePath('mk', seed.slug),
      en: priceGuidePath('en', seed.slug),
    })),
  ]
}

/** Normalized, diacritic- and punctuation-insensitive matching text. */
export function foldPriceGuideText(value: string): string {
  return value
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('mk-MK')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function brandMatchNames(seed: PriceGuideSeed): Set<string> {
  const hub = resolveBrandHub(seed.brandHubSlug)
  const names = [
    seed.brandName,
    ...(hub ? [hub.displayName, hub.brandLabel, hub.value, ...hub.aliases] : []),
  ]
  return new Set(names.map(foldPriceGuideText).filter(Boolean))
}

function modelMatchNames(seed: PriceGuideSeed): Set<string> {
  const names = [
    seed.modelName,
    ...seed.modelLabels,
    ...(seed.displayAliases?.mk ?? []),
    ...(seed.displayAliases?.en ?? []),
  ]
  return new Set(names.map(foldPriceGuideText).filter(Boolean))
}

const BRAND_MATCH_BY_SLUG = new Map(
  PRICE_GUIDES.map((seed) => [seed.slug, brandMatchNames(seed)] as const),
)
const MODEL_MATCH_BY_SLUG = new Map(
  PRICE_GUIDES.map((seed) => [seed.slug, modelMatchNames(seed)] as const),
)

export interface PriceGuideComparableRef {
  brand?: string | null
  model?: string | null
}

/**
 * Finds the curated guide matching an ad's normalized comparable fields.
 * Requires both a confident brand match (brand hub label/display name/aliases)
 * and a confident model alias match; ambiguous or partial matches return null.
 */
export function findPriceGuideForComparable(
  comparable: PriceGuideComparableRef,
): PriceGuideSeed | null {
  const brand = comparable.brand ? foldPriceGuideText(comparable.brand) : ''
  const model = comparable.model ? foldPriceGuideText(comparable.model) : ''
  if (!brand || !model) return null
  const matches = PRICE_GUIDES.filter(
    (seed) =>
      BRAND_MATCH_BY_SLUG.get(seed.slug)?.has(brand) === true &&
      MODEL_MATCH_BY_SLUG.get(seed.slug)?.has(model) === true,
  )
  return matches.length === 1 ? (matches[0] ?? null) : null
}

function guideCategoryName(seed: PriceGuideSeed, locale: Locale): string {
  const category = getCuratedCategoryBySlug(seed.categoryHubSlug)
  return category ? curatedCategoryTitle(category, locale) : seed.categoryHubSlug
}

/** Visible page heading, e.g. „Цени за BMW 118 по години“. */
export function priceGuideHeading(locale: Locale, seed: PriceGuideSeed): string {
  return locale === 'mk'
    ? `Цени за ${seed.brandName} ${seed.modelName} по години`
    : `${seed.brandName} ${seed.modelName} prices by year`
}

export function priceGuideTitle(locale: Locale, seed: PriceGuideSeed): string {
  return `${priceGuideHeading(locale, seed)} | reklama55`
}

export function priceGuideDescription(locale: Locale, seed: PriceGuideSeed): string {
  const label = `${seed.brandName} ${seed.modelName}`
  if (locale === 'mk') {
    return `Проценет ценовен опсег за ${label} по годишни групи врз основа на слични активни огласи на reklama55, со големина на примерок и линкови до филтрирани резултати. Не е официјална проценка на вредноста.`
  }
  return `Estimated price range for the ${label} by year band based on comparable active listings on reklama55, with sample sizes and links to filtered results. Not an official valuation.`
}

export function priceGuideSummary(locale: Locale, seed: PriceGuideSeed): string {
  const override = seed.description?.[locale]
  if (override) return override
  const editorial = PRICE_GUIDE_EDITORIAL[seed.slug]
  if (editorial) return editorial.summary[locale]
  const label = `${seed.brandName} ${seed.modelName}`
  return locale === 'mk'
    ? `Проценети цени по години од слични активни огласи за ${label}.`
    : `Estimated prices by year from comparable active listings for the ${label}.`
}

export interface PriceGuideEditorialCopy {
  summary: string
  overview: string
  buyingTips: readonly string[]
  comparison: string
  relatedSeeds: readonly PriceGuideSeed[]
}

/** Model-specific buying and comparison copy plus curated related guides. */
export function priceGuideEditorial(locale: Locale, seed: PriceGuideSeed): PriceGuideEditorialCopy {
  const editorial = PRICE_GUIDE_EDITORIAL[seed.slug]
  const relatedSeeds = (editorial?.relatedSlugs ?? [])
    .map((slug) => resolvePriceGuide(slug))
    .filter((related): related is PriceGuideSeed => related !== null && related.slug !== seed.slug)
  return {
    summary: editorial?.summary[locale] ?? priceGuideSummary(locale, seed),
    overview: editorial?.overview[locale] ?? '',
    buyingTips: editorial?.buyingTips[locale] ?? [],
    comparison: editorial?.comparison[locale] ?? '',
    relatedSeeds,
  }
}

export function priceGuideModelGuideHeading(locale: Locale, seed: PriceGuideSeed): string {
  const label = `${seed.brandName} ${seed.modelName}`
  return locale === 'mk' ? `Што да знаете за ${label}` : `${label}: what to know`
}

export function priceGuideBuyingHeading(locale: Locale): string {
  return locale === 'mk' ? 'Што да проверите при купување' : 'What to check when buying'
}

export function priceGuideComparisonHeading(locale: Locale): string {
  return locale === 'mk' ? 'Споредба со слични модели' : 'How it compares'
}

export function priceGuideRelatedHeading(locale: Locale): string {
  return locale === 'mk' ? 'Слични модели за споредба' : 'Similar models to compare'
}

export function priceGuideRelatedIntro(locale: Locale): string {
  return locale === 'mk'
    ? 'Спореди проценети цени и совети за купување за блиски модели пред да одлучиш.'
    : 'Compare estimated prices and buying guidance for close alternatives before deciding.'
}

export interface PriceGuideInfoStep {
  title: string
  body: string
}

export function priceGuideMethodologyTitle(locale: Locale): string {
  return locale === 'mk' ? 'Како се пресметуваат проценките' : 'How these estimates are calculated'
}

export function priceGuideMethodologyIntro(locale: Locale): string {
  return locale === 'mk'
    ? 'Опсезите доаѓаат од активни огласи на Reklama5 за конкретниот модел и се менуваат како што се менува понудата. Не претставуваат официјална експертска проценка.'
    : 'The ranges come from active Reklama5 listings for this specific model and change as supply changes. They are not a formal appraisal.'
}

export function priceGuideMethodologySteps(locale: Locale): readonly PriceGuideInfoStep[] {
  if (locale === 'mk') {
    return [
      {
        title: 'Споредливи активни огласи',
        body: 'Се земаат само активни огласи со фиксна цена за моделот, претворени во EUR по фиксниот курс од 61,5 МКД за 1 EUR. Огласи со цена по договор или невалидна цена се изоставуваат.',
      },
      {
        title: 'Ограничено земање примероци',
        body: 'За секоја група се читаат најмногу три страници подредени по цена (прва, средна и последна), до 60 цени. Не се проверува секој оглас поединечно.',
      },
      {
        title: 'Отстранување на екстреми и статистика',
        body: 'Екстремно ниските и високите цени се отстрануваат врз основа на логаритамската распределба. Медијаната е средна цена, а типичниот опсег ги прикажува 25-тиот и 75-тиот перцентил на задржаните цени.',
      },
      {
        title: 'Минимален примерок и годишни групи',
        body: 'Проценка се прикажува само кога има најмалку 4 задржани споредливи огласи. Годишните групи се 2021–2026, 2016–2020, 2011–2015 и 2006–2010 и се прикажуваат само кога имаат доволно примероци.',
      },
      {
        title: 'Активни огласи и изворен вкупен број',
        body: 'Најновите огласи се прикажуваат од една страница (најмногу 6 картички). Бројот означен како изворен вкупен број доаѓа од Reklama5 и не е проверен збир на филтрираните резултати.',
      },
    ]
  }
  return [
    {
      title: 'Comparable active listings',
      body: 'Only active fixed-price listings for the model are used, converted to EUR at the fixed 61.5 MKD/EUR rate. Negotiable or invalid prices are left out.',
    },
    {
      title: 'Bounded sampling',
      body: 'Each cohort reads at most three price-sorted pages (first, middle and last), collecting up to 60 prices. Individual listings are not verified one by one.',
    },
    {
      title: 'Outlier trimming and statistics',
      body: 'Extreme low and high prices are trimmed using a log-price fence. The median is the middle price, and the typical range shows the 25th and 75th percentiles of the retained prices.',
    },
    {
      title: 'Minimum sample and year bands',
      body: 'An estimate is shown only when at least 4 retained comparable listings are available. Year bands are 2021–2026, 2016–2020, 2011–2015 and 2006–2010 and appear only when they have enough samples.',
    },
    {
      title: 'Active listings and source total',
      body: 'Recent listings come from one newest-sorted page (up to 6 cards). The source total is the unverified count from Reklama5, not a filtered result count.',
    },
  ]
}

export function priceGuideLimitationsTitle(locale: Locale): string {
  return locale === 'mk' ? 'Ограничувања' : 'Limitations'
}

export function priceGuideLimitationsIntro(locale: Locale): string {
  return locale === 'mk'
    ? 'Проценките се корисна ориентација, но не можат да го заменат прегледот на возилото ниту да ја доловат целосната состојба на пазарот.'
    : 'These estimates are a useful starting point, but they cannot replace an inspection or capture the full state of the market.'
}

export function priceGuideLimitations(locale: Locale): readonly string[] {
  if (locale === 'mk') {
    return [
      'Се работи за барани цени од активни огласи, не за остварени продажни цени.',
      'Не се прилагодуваат поединечно за километража, опрема, состојба, историја на оштетувања, сопственост, регистрација или гаранција; годишните групи се широки.',
      'Малиот примерок е помалку сигурен, а огласите можат да бидат отстранети или продадени во секое време.',
      'Огласите со цена по договор, неспоредливи валути или невалидна цена не влијаат на статистиката.',
      'Податоците доаѓаат од Reklama5; reklama55 е независен, некомерцијален експеримент со благодарност до тимот на Reklama5 и не е поврзан, спонзориран или одобрен од Reklama5.',
    ]
  }
  return [
    'They reflect asking prices on active listings, not completed sale prices.',
    'They do not adjust individually for mileage, equipment, condition, accident history, ownership, registration or warranty; year bands are broad.',
    'Small samples are less reliable, and listings can be removed or sold at any time.',
    'Negotiable listings, incomparable currencies or invalid prices do not affect the statistics.',
    'Data comes from Reklama5; reklama55 is an independent, non-commercial experiment with thanks to the Reklama5 team and is not affiliated with, sponsored by, or endorsed by Reklama5.',
  ]
}

export function priceGuideIndexHeading(locale: Locale): string {
  return locale === 'mk' ? 'Цени за автомобили по модел и години' : 'Car prices by model and year'
}

export function priceGuideIndexTitle(locale: Locale): string {
  return `${priceGuideIndexHeading(locale)} | reklama55`
}

export function priceGuideIndexDescription(locale: Locale): string {
  if (locale === 'mk') {
    return 'Прегледај проценети ценовни опсези за популарни автомобилски модели по годишни групи, врз основа на слични активни огласи на reklama55. Статистички проценки, не официјална проценка на вредноста.'
  }
  return 'Browse estimated price ranges for popular car models by year band, based on comparable active listings on reklama55. Statistical estimates, not an official valuation.'
}

export function priceGuideYearBandLabel(band: PriceGuideYearBand, locale: Locale): string {
  return locale === 'mk' ? band.label : band.labelEn
}

export function priceGuideIndexBreadcrumbItems(locale: Locale): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: priceGuideIndexHeading(locale), path: priceGuideIndexPath(locale) },
  ]
}

export function priceGuideBreadcrumbItems(locale: Locale, seed: PriceGuideSeed): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    {
      name: guideCategoryName(seed, locale),
      path: `/${locale}/c/${seed.categoryHubSlug}`,
    },
    { name: seed.brandName, path: `/${locale}/b/${seed.brandHubSlug}` },
    {
      name: `${seed.brandName} ${seed.modelName}`,
      path: priceGuidePath(locale, seed.slug),
    },
  ]
}

/** Category label used for breadcrumb/hero copy. */
export function priceGuideCategoryTitle(seed: PriceGuideSeed, locale: Locale): string {
  return guideCategoryName(seed, locale)
}

function withoutContext(node: JsonLdNode): JsonLdNode {
  const clone: JsonLdNode = { ...node }
  delete clone['@context']
  return clone
}

const WEBSITE_NODE = {
  '@type': 'WebSite',
  '@id': `${SITE_URL}/#website`,
  name: 'reklama55',
  url: SITE_URL,
}

/**
 * Structured data for the static guides index: breadcrumb plus CollectionPage
 * whose mainEntity lists the curated guide pages only (no live counts).
 */
export function priceGuideIndexJsonLd(locale: Locale): JsonLdNode[] {
  const url = absoluteUrl(priceGuideIndexPath(locale))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: priceGuideIndexHeading(locale),
    description: priceGuideIndexDescription(locale),
    url,
    inLanguage: locale === 'mk' ? 'mk-MK' : 'en-GB',
    isPartOf: WEBSITE_NODE,
    mainEntity: {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      numberOfItems: PRICE_GUIDES.length,
      itemListElement: PRICE_GUIDES.map((seed, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: absoluteUrl(priceGuidePath(locale, seed.slug)),
        name: priceGuideHeading(locale, seed),
      })),
    },
  }
  return [breadcrumbJsonLd(priceGuideIndexBreadcrumbItems(locale)), collection]
}

/**
 * Structured data for one guide: breadcrumb plus CollectionPage whose
 * mainEntity is the truthful list of visible active listings when present.
 * Price statistics are estimates and are deliberately not emitted as Offer,
 * Product or aggregate valuation markup.
 */
export function priceGuideJsonLd(
  locale: Locale,
  seed: PriceGuideSeed,
  activeListings: readonly AdSummary[],
): JsonLdNode[] {
  const url = absoluteUrl(priceGuidePath(locale, seed.slug))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: priceGuideHeading(locale, seed),
    description: priceGuideDescription(locale, seed),
    url,
    inLanguage: locale === 'mk' ? 'mk-MK' : 'en-GB',
    isPartOf: WEBSITE_NODE,
    ...(activeListings.length > 0
      ? {
          mainEntity: withoutContext(searchItemListJsonLd(locale, { items: [...activeListings] })),
        }
      : {}),
  }
  return [breadcrumbJsonLd(priceGuideBreadcrumbItems(locale, seed)), collection]
}
