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

  test('builds small/medium srcset by default and big only when requested', () => {
    expect(imageSrcSet(image)).toBe(
      `${image.small} ${IMAGE_VARIANT_WIDTHS.small}w, https://reklama5.mk/photos/medium/car.jpg ${IMAGE_VARIANT_WIDTHS.medium}w`,
    )
    expect(imageSrcSet(image)).not.toContain('/photos/big/')
    expect(imageSrcSet(image, ['small', 'medium', 'big'])).toContain(
      `${image.big} ${IMAGE_VARIANT_WIDTHS.big}w`,
    )
  })
})
