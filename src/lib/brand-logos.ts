/**
 * Monochrome brand-logo resolution for upstream filter option labels.
 * Logos are self-hosted SVGs under `public/logos/brands/` (Simple Icons, CC0);
 * see `THIRD_PARTY_NOTICES.md`. Unknown brands fall back to a monogram tile.
 */
export function normalizeBrandName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Normalized upstream label or alias -> Simple Icons slug.
 * Every slug here must have a matching `public/logos/brands/<slug>.svg` asset.
 */
const BRAND_ALIASES: Record<string, string> = {
  // Cars (f31)
  Acura: 'acura',
  'Alfa Romeo': 'alfaromeo',
  Alfa: 'alfaromeo',
  'Aston Martin': 'astonmartin',
  Audi: 'audi',
  Bentley: 'bentley',
  BMW: 'bmw',
  Cadillac: 'cadillac',
  Chevrolet: 'chevrolet',
  Chevy: 'chevrolet',
  Chrysler: 'chrysler',
  Citroen: 'citroen',
  Citroën: 'citroen',
  Dacija: 'dacia',
  Dacia: 'dacia',
  'DS Automobiles': 'dsautomobiles',
  DS: 'dsautomobiles',
  Ferrari: 'ferrari',
  Fiat: 'fiat',
  Ford: 'ford',
  Honda: 'honda',
  Hyundai: 'hyundai',
  Infiniti: 'infiniti',
  Jaguar: 'jaguar',
  Jeep: 'jeep',
  Kia: 'kia',
  Lada: 'lada',
  Lamborghini: 'lamborghini',
  LandRover: 'landrover',
  'Land Rover': 'landrover',
  Maserati: 'maserati',
  Mazda: 'mazda',
  'Mercedes-Benz': 'mercedes',
  'Mercedes Benz': 'mercedes',
  Mercedes: 'mercedes',
  MG: 'mg',
  Mini: 'mini',
  Mitsubishi: 'mitsubishi',
  Nissan: 'nissan',
  Opel: 'opel',
  Peugeot: 'peugeot',
  Porsche: 'porsche',
  Proton: 'proton',
  Renault: 'renault',
  'Rolls-Royce': 'rollsroyce',
  'Rolls Royce': 'rollsroyce',
  Seat: 'seat',
  SEAT: 'seat',
  Skoda: 'skoda',
  Škoda: 'skoda',
  Smart: 'smart',
  Subaru: 'subaru',
  Suzuki: 'suzuki',
  Tesla: 'tesla',
  Toyota: 'toyota',
  'VW Volkswagen': 'volkswagen',
  Volkswagen: 'volkswagen',
  VW: 'volkswagen',
  Volvo: 'volvo',

  // Motorcycles (f131)
  Ducati: 'ducati',
  Husqvarna: 'husqvarna',
  KTM: 'ktm',
  Piaggio: 'piaggiogroup',
  'Piaggio Group': 'piaggiogroup',
  Vespa: 'vespa',
  Yamaha: 'yamahamotorcorporation',
  'Yamaha Motor': 'yamahamotorcorporation',
  'Yamaha Motor Corporation': 'yamahamotorcorporation',

  // Phones (f39), laptops (f172), tablets (f10004), TVs (f183), cameras (f182)
  Acer: 'acer',
  Apple: 'apple',
  'Apple ( iPhone)': 'apple',
  'Apple iPhone': 'apple',
  Asus: 'asus',
  ASUS: 'asus',
  BlackBerry: 'blackberry',
  Ericsson: 'ericsson',
  Google: 'google',
  HTC: 'htc',
  Huawei: 'huawei',
  HONOR: 'honor',
  Honor: 'honor',
  Lenovo: 'lenovo',
  LG: 'lg',
  Microsoft: 'microsoft',
  Motorola: 'motorola',
  Nokia: 'nokia',
  'T-Mobile': 'deutschetelekom',
  'Deutsche Telekom': 'deutschetelekom',
  Oppo: 'oppo',
  OPPO: 'oppo',
  Siemens: 'siemens',
  Samsung: 'samsung',
  Sony: 'sony',
  Vodafone: 'vodafone',
  Xiaomi: 'xiaomi',
  Dell: 'dell',
  HP: 'hp',
  'Hewlett-Packard': 'hp',
  'Hewlett Packard': 'hp',
  Toshiba: 'toshiba',
  Wacom: 'wacom',
  Hitachi: 'hitachi',
  Panasonic: 'panasonic',
  Sharp: 'sharp',
  Fujifilm: 'fujifilm',
  Kodak: 'kodak',
  Nikon: 'nikon',

  // Project links
  GitHub: 'github',
}

const NORMALIZED_TO_SLUG = new Map<string, string>()
for (const [alias, slug] of Object.entries(BRAND_ALIASES)) {
  NORMALIZED_TO_SLUG.set(normalizeBrandName(alias), slug)
}

export function brandLogoSlug(name: string): string | null {
  const normalized = normalizeBrandName(name)
  if (!normalized) return null
  return NORMALIZED_TO_SLUG.get(normalized) ?? null
}

export function brandLogoUrl(slug: string): string {
  return `/logos/brands/${slug}.svg`
}

/** Two-character monogram used when no brand logo is available. */
export function brandMonogram(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, ' ').trim()
  if (!cleaned) return '·'
  const words = cleaned
    .split(/[\s\-/]+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
  if (words.length === 0) return '·'
  const first = words[0] ?? ''
  if (words.length === 1) return first.slice(0, 2).toUpperCase()
  const second = words[1] ?? ''
  return `${first.slice(0, 1)}${second.slice(0, 1)}`.toUpperCase()
}
