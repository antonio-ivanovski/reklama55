import { describe, expect, test } from 'bun:test'

import {
  IMAGE_VARIANT_WIDTHS,
  imageSetFromUrl,
  imageSrcSet,
  imageVariantUrl,
  photoUrlVariant,
} from '#/lib/images'

const image = {
  small: 'https://reklama5.mk/photos/small/car.jpg',
  big: 'https://reklama5.mk/photos/big/car.jpg',
}

describe('image variants', () => {
  test('derives the medium variant from the normalized small/big pair', () => {
    expect(imageVariantUrl(image, 'small')).toBe(image.small)
    expect(imageVariantUrl(image, 'medium')).toBe('https://reklama5.mk/photos/medium/car.jpg')
    expect(imageVariantUrl(image, 'big')).toBe(image.big)
    expect(photoUrlVariant(image.big, 'medium')).toBe('https://reklama5.mk/photos/medium/car.jpg')
  })

  test('keeps unsized fallback URLs unchanged and collapses duplicate srcset entries', () => {
    const unsized = {
      small: 'https://example.test/photo.jpg',
      big: 'https://example.test/photo.jpg',
    }
    expect(imageVariantUrl(unsized, 'medium')).toBe('https://example.test/photo.jpg')
    expect(imageSrcSet(unsized)).toBe('')
    expect(imageSrcSet(imageSetFromUrl('https://example.test/photo.jpg') ?? image)).toBe('')
  })

  test('uses the measured upstream widths and includes big by default', () => {
    expect(IMAGE_VARIANT_WIDTHS).toEqual({ small: 100, medium: 200, big: 640 })
    expect(imageSrcSet(image)).toBe(
      `${image.small} 100w, https://reklama5.mk/photos/medium/car.jpg 200w, ${image.big} 640w`,
    )
    expect(imageSrcSet(image, ['small', 'medium'])).not.toContain('/photos/big/')
  })
})
