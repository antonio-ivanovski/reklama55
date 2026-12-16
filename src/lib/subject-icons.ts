/**
 * Custom subject-icon registry shared by filter controls, spec pills,
 * hero option chips and the content visual renderer.
 * Every slug has a matching SVG at `public/illustrations/subjects/<slug>.svg`.
 */
export const SUBJECT_ICON_SLUGS = [
  // core filter and spec subjects
  'brand',
  'model',
  'year',
  'mileage',
  'power',
  'fuel',
  'transmission',
  'color',
  'emissions',
  'registration',
  'body',
  'area',
  'rooms',
  'floor',
  'heating',
  'condition',
  'furnishing',
  'house-type',
  'hard-drive',
  'memory',
  'cpu',
  'screen',
  'bathroom',
  'parking',
  'orientation',
  'plot',
  'seats',
  'warranty',
  'engine',
  'price',
  'range',
  'unknown',
  'tag',
  'map-pin',
  'building',
  // fuel option glyphs
  'fuel-diesel',
  'fuel-electric',
  'fuel-hybrid',
  'fuel-lpg',
  'fuel-other',
  // motorcycle type glyphs
  'moto-scooter',
  'moto-chopper',
  'moto-atv',
  'moto-offroad',
  'moto-touring',
  'moto-sport',
  'moto-enduro',
  'moto-other',
  // home type glyphs
  'home-single',
  'home-duplex',
  'home-multifamily',
  'home-townhouse',
  'home-half',
  'home-villa',
  'home-other',
  // property condition glyphs
  'condition-old',
  'condition-renovated',
  'condition-building',
  // land type glyphs
  'land-construction',
  'land-agricultural',
  'land-other',
  // bike type glyphs
  'bike-mechanical',
  'bike-electric',
  // extra filter subject glyphs
  'search',
  'resolution',
  'person',
  'education',
  'license',
  'languages',
  'laptop',
  'all-categories',
  // value-aware vehicle & drivetrain subjects
  'gearbox-manual',
  'gearbox-auto',
  'drivetrain',
  'doors',
  'wheel',
  'weight',
  // property & home subjects
  'lift',
  'balcony',
  'document',
  'dimensions',
  'volume',
  'energy-class',
  // electronics & appliance subjects
  'gpu',
  'battery',
  'panel-type',
  'network',
  // style & life subjects
  'size',
  'material',
  'movement',
  'age',
  // jobs subjects
  'employment',
  'experience',
  'remote',
  'schedule',
  // extra descriptors
  'condition-new',
  'hours',
  'paw',
  'lens',
] as const

export type SubjectIconSlug = (typeof SUBJECT_ICON_SLUGS)[number]

export function subjectIconUrl(slug: SubjectIconSlug): string {
  return `/illustrations/subjects/${slug}.svg`
}
