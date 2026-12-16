import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { brandLogoSlug, brandLogoUrl, brandMonogram, normalizeBrandName } from '#/lib/brand-logos'

const BRANDS_DIR = join(import.meta.dir, '..', 'public', 'logos', 'brands')

describe('brand logo resolution', () => {
  test('normalizes upstream labels', () => {
    expect(normalizeBrandName('VW Volkswagen')).toBe('vw volkswagen')
    expect(normalizeBrandName('Mercedes-Benz')).toBe('mercedes benz')
    expect(normalizeBrandName('Apple ( iPhone)')).toBe('apple iphone')
    expect(normalizeBrandName('Škoda')).toBe('skoda')
  })

  test('resolves actual upstream labels across categories', () => {
    expect(brandLogoSlug('VW Volkswagen')).toBe('volkswagen')
    expect(brandLogoSlug('Audi ')).toBe('audi')
    expect(brandLogoSlug('Dacija')).toBe('dacia')
    expect(brandLogoSlug('DS Automobiles')).toBe('dsautomobiles')
    expect(brandLogoSlug('Rolls-Royce')).toBe('rollsroyce')
    expect(brandLogoSlug('Mercedes-Benz')).toBe('mercedes')
    expect(brandLogoSlug('Alfa Romeo ')).toBe('alfaromeo')
    expect(brandLogoSlug('LandRover')).toBe('landrover')
    expect(brandLogoSlug('Jaguar')).toBe('jaguar')
    expect(brandLogoSlug('Skoda')).toBe('skoda')
    expect(brandLogoSlug('Ducati')).toBe('ducati')
    expect(brandLogoSlug('Yamaha')).toBe('yamahamotorcorporation')
    expect(brandLogoSlug('Piaggio')).toBe('piaggiogroup')
    expect(brandLogoSlug('KTM')).toBe('ktm')
    expect(brandLogoSlug('Apple ( iPhone)')).toBe('apple')
    expect(brandLogoSlug('HONOR')).toBe('honor')
    expect(brandLogoSlug('Sony Ericsson')).toBeNull()
    expect(brandLogoSlug('Microsoft')).toBe('microsoft')
    expect(brandLogoSlug('T-Mobile')).toBe('deutschetelekom')
    expect(brandLogoSlug('Toshiba    ')).toBe('toshiba')
    expect(brandLogoSlug('ASUS')).toBe('asus')
    expect(brandLogoSlug('Wacom')).toBe('wacom')
    expect(brandLogoSlug('Panasonic ')).toBe('panasonic')
    expect(brandLogoSlug('Sharp')).toBe('sharp')
    expect(brandLogoSlug('Fujifilm')).toBe('fujifilm')
    expect(brandLogoSlug('Kodak')).toBe('kodak')
    expect(brandLogoSlug('Nikon')).toBe('nikon')
  })

  test('supports common aliases', () => {
    expect(brandLogoSlug('VW')).toBe('volkswagen')
    expect(brandLogoSlug('Chevy')).toBe('chevrolet')
    expect(brandLogoSlug('Dacia')).toBe('dacia')
    expect(brandLogoSlug('DS')).toBe('dsautomobiles')
    expect(brandLogoSlug('Land Rover')).toBe('landrover')
    expect(brandLogoSlug('Rolls Royce')).toBe('rollsroyce')
    expect(brandLogoSlug('Mercedes Benz')).toBe('mercedes')
    expect(brandLogoSlug('Alfa')).toBe('alfaromeo')
    expect(brandLogoSlug('Yamaha Motor')).toBe('yamahamotorcorporation')
    expect(brandLogoSlug('Hewlett-Packard')).toBe('hp')
    expect(brandLogoSlug('GitHub')).toBe('github')
  })

  test('falls back to monogram for unknown and uncovered brands', () => {
    expect(brandLogoSlug('Reklama55 Motors')).toBeNull()
    expect(brandLogoSlug('Zastava')).toBeNull()
    expect(brandLogoSlug('Yugo')).toBeNull()
    expect(brandLogoSlug('Saab')).toBeNull()
    expect(brandLogoSlug('Lexus')).toBeNull()
    expect(brandLogoSlug('BYD')).toBeNull()
    expect(brandLogoSlug('Dodge')).toBeNull()
    expect(brandLogoSlug('Fujitsu-Siemens')).toBeNull()
    expect(brandLogoSlug('Sony Ericsson')).toBeNull()
    expect(brandLogoSlug('')).toBeNull()
    expect(brandLogoSlug('   ')).toBeNull()
  })

  test('builds monograms for fallback tiles', () => {
    expect(brandMonogram('Zastava')).toBe('ZA')
    expect(brandMonogram('Mercedes-Benz')).toBe('MB')
    expect(brandMonogram('Alfa Romeo ')).toBe('AR')
    expect(brandMonogram('Sony Ericsson')).toBe('SE')
    expect(brandMonogram('Fujitsu-Siemens')).toBe('FS')
    expect(brandMonogram('Apple ( iPhone)')).toBe('AP')
    expect(brandMonogram('VW Volkswagen')).toBe('VV')
    expect(brandMonogram('BMW')).toBe('BM')
    expect(brandMonogram('')).toBe('·')
    expect(brandMonogram('***')).toBe('·')
  })

  test('every matched sample slug has a valid SVG asset', () => {
    const labels = [
      'Acura',
      'Alfa Romeo',
      'Aston Martin',
      'Audi',
      'Bentley',
      'BMW',
      'Cadillac',
      'Chevrolet',
      'Chrysler',
      'Citroen',
      'Dacija',
      'DS Automobiles',
      'Ferrari',
      'Fiat',
      'Ford',
      'Honda',
      'Hyundai',
      'Infiniti',
      'Jaguar',
      'Jeep',
      'Kia',
      'Lada',
      'Lamborghini',
      'LandRover',
      'Maserati',
      'Mazda',
      'Mercedes-Benz',
      'MG',
      'Mini',
      'Mitsubishi',
      'Nissan',
      'Opel',
      'Peugeot',
      'Porsche',
      'Proton',
      'Renault',
      'Rolls-Royce',
      'Seat',
      'Skoda',
      'Smart',
      'Subaru',
      'Suzuki',
      'Tesla',
      'Toyota',
      'VW Volkswagen',
      'Volvo',
      'Ducati',
      'Husqvarna',
      'KTM',
      'Piaggio',
      'Vespa',
      'Yamaha',
      'Acer',
      'Apple ( iPhone)',
      'Asus',
      'BlackBerry',
      'Ericsson',
      'Google',
      'HTC',
      'Huawei',
      'HONOR',
      'Lenovo',
      'LG',
      'Microsoft',
      'Motorola',
      'Nokia',
      'T-Mobile',
      'Oppo',
      'Siemens',
      'Samsung',
      'Sony',
      'Vodafone',
      'Xiaomi',
      'Dell',
      'HP',
      'Toshiba',
      'Wacom',
      'Hitachi',
      'Panasonic',
      'Sharp',
      'Fujifilm',
      'Kodak',
      'Nikon',
    ]
    const slugs = new Set<string>()
    for (const label of labels) {
      const slug = brandLogoSlug(label)
      expect(slug).not.toBeNull()
      if (slug) slugs.add(slug)
    }
    for (const slug of slugs) {
      expect(brandLogoUrl(slug)).toBe(`/logos/brands/${slug}.svg`)
      const file = join(BRANDS_DIR, `${slug}.svg`)
      expect(existsSync(file)).toBe(true)
      const svg = readFileSync(file, 'utf8')
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">')).toBe(
        true,
      )
      expect(svg).toContain('<path fill="#000000" d="')
      expect(svg).not.toContain('<script')
      expect(svg.length).toBeGreaterThan(50)
      expect(svg.length).toBeLessThan(4096)
    }
  })
})
