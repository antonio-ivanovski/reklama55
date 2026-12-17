import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { AdPhotoError } from '#/features/account/ad-photo-core'
import * as photoProcess from '#/features/account/ad-photo-process'
import { AdPhotos } from '#/features/account/AdPhotos'
import type { AdFormImage } from '#/lib/ad-form'
import type { Locale } from '#/lib/domain'

interface FakePrepared {
  uploadFile: File
  thumbnailFile: File
  width: number
  height: number
  convertedFromHeic: boolean
}

interface PrepareOptions {
  onProgress?: (progress: number) => void
}

let prepareHandler: (file: File, options: PrepareOptions) => Promise<FakePrepared> = defaultPrepare
const prepareCalls: File[] = []
const EMPTY_IMAGES: AdFormImage[] = []

function nth<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new Error(`Missing item at index ${index}`)
  return item
}

function defaultPrepare(file: File, options: PrepareOptions): Promise<FakePrepared> {
  options.onProgress?.(25)
  options.onProgress?.(60)
  options.onProgress?.(88)
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo'
  return Promise.resolve({
    uploadFile: new File(['prepared-jpeg'], `${base}.jpg`, { type: 'image/jpeg' }),
    thumbnailFile: new File(['thumbnail-jpeg'], `${base}-thumb.jpg`, { type: 'image/jpeg' }),
    width: 1200,
    height: 900,
    convertedFromHeic: /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name),
  })
}

const originalFetch = globalThis.fetch
let uploadResponses: Array<Response | Promise<Response>> = []
let uploadedFiles: File[] = []

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function uploadSuccess(index: number): Response {
  const name = `uploaded-${String(index).padStart(4, '0')}.jpg`
  return jsonResponse({ name, previewUrl: `https://reklama5.mk/photos/medium/${name}` })
}

function uploadFailure(): Response {
  return jsonResponse({ error: { code: 'UPLOAD_FAILED', message: 'fail', retryable: true } }, 502)
}

function installUploadFetch(): void {
  const fetchMock: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/api/v1/account/uploads') && (init?.method ?? 'GET') === 'POST') {
        if (init?.body instanceof FormData) {
          const file = init.body.get('file')
          if (file instanceof File) uploadedFiles.push(file)
        }
        const next = uploadResponses.shift()
        if (next) return await next
        return uploadSuccess(uploadedFiles.length)
      }
      return jsonResponse({ error: { code: 'NOT_FOUND' } }, 404)
    },
    { preconnect: () => undefined },
  )
  globalThis.fetch = fetchMock
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeImage(name: string, index: number): AdFormImage {
  return {
    name,
    previewUrl: `https://reklama5.mk/photos/medium/${name}`,
    existing: index < 0,
  }
}

function selectFiles(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  fireEvent.change(input)
}

function Harness({
  locale = 'en',
  initialImages = EMPTY_IMAGES,
  initialHeadfile = null,
  disabled = false,
  onAdd,
  onRemove,
  onMove,
  onMain,
  onBusy,
}: {
  locale?: Locale
  initialImages?: AdFormImage[]
  initialHeadfile?: string | null
  disabled?: boolean
  onAdd?: (image: AdFormImage, thumbnail: File | null) => void
  onRemove?: (index: number) => void
  onMove?: (from: number, to: number) => void
  onMain?: (name: string) => void
  onBusy?: (busy: boolean) => void
}) {
  const [state, setState] = useState({ images: initialImages, headfile: initialHeadfile })
  return (
    <AdPhotos
      locale={locale}
      images={state.images}
      headfile={state.headfile}
      disabled={disabled}
      onAdd={(image, thumbnail) => {
        onAdd?.(image, thumbnail)
        setState((previous) => {
          if (previous.images.length >= 12) return previous
          return {
            images: [...previous.images, image],
            headfile: previous.headfile ?? image.name,
          }
        })
      }}
      onRemove={(index) => {
        onRemove?.(index)
        setState((previous) => {
          const removed = previous.images[index]
          const images = previous.images.filter((_, itemIndex) => itemIndex !== index)
          const headfile =
            removed && removed.name === previous.headfile
              ? (images[0]?.name ?? null)
              : (previous.headfile ?? images[0]?.name ?? null)
          return { images, headfile }
        })
      }}
      onMove={(from, to) => {
        onMove?.(from, to)
        setState((previous) => {
          if (
            from < 0 ||
            to < 0 ||
            from >= previous.images.length ||
            to >= previous.images.length
          ) {
            return previous
          }
          const images = [...previous.images]
          const [item] = images.splice(from, 1)
          if (!item) return previous
          images.splice(to, 0, item)
          return { ...previous, images }
        })
      }}
      onMain={(name) => {
        onMain?.(name)
        setState((previous) => ({ ...previous, headfile: name }))
      }}
      onBusy={(busy) => onBusy?.(busy)}
    />
  )
}

let restorePrepare: () => void

beforeEach(() => {
  const prepare = spyOn(photoProcess, 'prepareAdPhoto').mockImplementation((file, options) => {
    prepareCalls.push(file)
    return prepareHandler(file, options ?? {})
  })
  restorePrepare = () => prepare.mockRestore()
  prepareCalls.length = 0
  prepareHandler = defaultPrepare
  uploadResponses = []
  uploadedFiles = []
  installUploadFetch()
})

afterEach(() => {
  restorePrepare()
  globalThis.fetch = originalFetch
})

describe('AdPhotos upload queue', () => {
  test('prepares HEIC, uploads the JPEG, and hands a thumbnail to onAdd', async () => {
    const onAdd = mock((_image: AdFormImage, _thumbnail: File | null) => undefined)
    const busyCalls: boolean[] = []
    render(<Harness onAdd={onAdd} onBusy={(busy) => busyCalls.push(busy)} />)
    const input = screen.getByLabelText<HTMLInputElement>('Add photos')
    const heic = new File(['heic-bytes'], 'IMG_1001.HEIC', { type: 'image/heic' })
    selectFiles(input, [heic])
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    expect(prepareCalls).toEqual([heic])
    expect(uploadedFiles).toHaveLength(1)
    expect(uploadedFiles[0]?.name).toBe('IMG_1001.jpg')
    expect(uploadedFiles[0]?.type).toBe('image/jpeg')
    const [image, thumbnail] = onAdd.mock.calls[0] ?? []
    expect(image).toEqual({
      name: 'uploaded-0001.jpg',
      previewUrl: 'https://reklama5.mk/photos/medium/uploaded-0001.jpg',
      existing: false,
    })
    expect(thumbnail).toBeInstanceOf(File)
    expect(thumbnail?.name).toBe('IMG_1001-thumb.jpg')
    expect(thumbnail?.type).toBe('image/jpeg')
    await waitFor(() => expect(screen.getByText('1/12')).toBeTruthy())
    await waitFor(() => expect(busyCalls.at(-1)).toBe(false))
    expect(busyCalls).toContain(true)
    expect(screen.queryByText('Photos being prepared')).not.toBeTruthy()
  })

  test('shows individual progress and allows retrying a failed upload', async () => {
    const onAdd = mock((_image: AdFormImage, _thumbnail: File | null) => undefined)
    const pendingUpload = deferred<Response>()
    uploadResponses = [pendingUpload.promise]
    const user = userEvent.setup()
    render(<Harness onAdd={onAdd} />)
    const input = screen.getByLabelText<HTMLInputElement>('Add photos')
    selectFiles(input, [new File(['bytes'], 'photo.jpg', { type: 'image/jpeg' })])
    const progress = await screen.findByRole<HTMLProgressElement>('progressbar')
    expect(progress.value).toBe(90)
    expect(progress.max).toBe(100)
    expect(progress.getAttribute('aria-valuetext')).toContain('90% — Uploading…')
    expect(screen.getByText('Uploading…')).toBeTruthy()
    expect(screen.getByText('1 in progress')).toBeTruthy()
    pendingUpload.resolve(uploadFailure())
    const retryButton = await screen.findByRole('button', { name: 'Try again: photo.jpg' })
    expect(
      screen.getByText('The image could not be uploaded. Check type and size (up to 6 MB).'),
    ).toBeTruthy()
    expect(onAdd).not.toHaveBeenCalled()
    expect(uploadedFiles).toHaveLength(1)
    await user.click(retryButton)
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    expect(uploadedFiles).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Try again: photo.jpg' })).not.toBeTruthy()
  })

  test('shows localized permanent preparation errors without retry and supports dismiss', async () => {
    prepareHandler = () => Promise.reject(new AdPhotoError('unsupported_type'))
    const user = userEvent.setup()
    render(<Harness locale="mk" />)
    const input = screen.getByLabelText<HTMLInputElement>('Додај слики')
    selectFiles(input, [new File(['gif'], 'anim.gif', { type: 'image/gif' })])
    const errorText = await screen.findByText(
      'Овој тип не е поддржан. Дозволени се JPG, PNG, WebP, HEIC и HEIF.',
    )
    expect(errorText).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Пробај повторно/ })).not.toBeTruthy()
    expect(screen.getByText('Не успеа')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Отфрли: anim.gif' }))
    expect(screen.queryByText('Слики во подготовка')).not.toBeTruthy()
  })

  test('limits the queue to 12 photos and reports how many can be added', async () => {
    const initial = Array.from({ length: 10 }, (_, index) =>
      makeImage(`photo-${String(index + 1).padStart(2, '0')}.jpg`, index - 20),
    )
    const onAdd = mock((_image: AdFormImage, _thumbnail: File | null) => undefined)
    render(
      <Harness initialImages={initial} initialHeadfile={initial[0]?.name ?? null} onAdd={onAdd} />,
    )
    const input = screen.getByLabelText<HTMLInputElement>('Add photos')
    selectFiles(input, [
      new File(['one'], 'one.jpg', { type: 'image/jpeg' }),
      new File(['two'], 'two.jpg', { type: 'image/jpeg' }),
      new File(['three'], 'three.jpg', { type: 'image/jpeg' }),
    ])
    expect(await screen.findByText('You can add 2 more photos.')).toBeTruthy()
    expect(prepareCalls).toHaveLength(2)
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('12/12')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add photos' }).disabled).toBe(
      true,
    )
  })
})

describe('AdPhotos gallery controls', () => {
  test('selects cover, reorders with keyboard and pointer, and removes photos', async () => {
    const images = [
      makeImage('photo-01.jpg', -1),
      makeImage('photo-02.jpg', -1),
      makeImage('photo-03.jpg', -1),
    ]
    const onRemove = mock((_index: number) => undefined)
    const onMove = mock((_from: number, _to: number) => undefined)
    const onMain = mock((_name: string) => undefined)
    const user = userEvent.setup()
    render(
      <Harness
        initialImages={images}
        initialHeadfile={images[0]?.name ?? null}
        onRemove={onRemove}
        onMove={onMove}
        onMain={onMain}
      />,
    )
    const gallery = screen.getByRole('list', { name: 'Listing photos' })
    const galleryItems = () => within(gallery).getAllByRole<HTMLLIElement>('listitem')
    expect(galleryItems()).toHaveLength(3)
    expect(within(nth(galleryItems(), 0)).getByText('Main')).toBeTruthy()

    await user.click(
      within(nth(galleryItems(), 0)).getByRole('button', { name: 'Move photo right' }),
    )
    expect(onMove).toHaveBeenLastCalledWith(0, 1)
    expect(nth(galleryItems(), 0).querySelector('img')?.getAttribute('src')).toContain(
      'photo-02.jpg',
    )

    const itemsAfterMove = galleryItems()
    expect(within(nth(itemsAfterMove, 1)).getByText('Main')).toBeTruthy()
    await user.click(
      within(nth(itemsAfterMove, 0)).getByRole('button', { name: 'Set as main photo' }),
    )
    expect(onMain).toHaveBeenLastCalledWith('photo-02.jpg')

    const handle = within(gallery).getByRole('button', { name: 'Reorder photo 1' })
    fireEvent.keyDown(handle, { key: 'End' })
    expect(onMove).toHaveBeenLastCalledWith(0, 2)
    expect(screen.getByText('Photo moved to position 3.')).toBeTruthy()

    const itemsForPointer = galleryItems()
    const originalElementFromPoint = document.elementFromPoint.bind(document)
    document.elementFromPoint = () => itemsForPointer[1] ?? null
    try {
      const grip = within(gallery).getByRole('button', { name: 'Reorder photo 1' })
      fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
      fireEvent.pointerMove(grip, { pointerId: 1, clientX: 20, clientY: 20 })
      fireEvent.pointerUp(grip, { pointerId: 1, clientX: 20, clientY: 20 })
      expect(onMove).toHaveBeenLastCalledWith(0, 1)
    } finally {
      document.elementFromPoint = originalElementFromPoint
    }

    const itemsForRemove = galleryItems()
    await user.click(within(nth(itemsForRemove, 0)).getByRole('button', { name: 'Remove photo' }))
    expect(onRemove).toHaveBeenLastCalledWith(0)
    expect(galleryItems()).toHaveLength(2)
  })

  test('accepts dropped files and shows the active drop state', async () => {
    render(<Harness />)
    const dropzone = document.querySelector<HTMLElement>('[data-ad-photos-dropzone]')
    if (!dropzone) throw new Error('Missing dropzone')
    const file = new File(['bytes'], 'dropped.jpg', { type: 'image/jpeg' })
    fireEvent.dragEnter(dropzone, { dataTransfer: { types: ['Files'], files: [file] } })
    expect(screen.getAllByText('Drop to add photos').length).toBeGreaterThan(0)
    fireEvent.drop(dropzone, { dataTransfer: { types: ['Files'], files: [file] } })
    await waitFor(() => expect(prepareCalls).toEqual([file]))
    await waitFor(() => expect(screen.getByText('1/12')).toBeTruthy())
  })
})

describe('AdPhotos disabled state', () => {
  test('disables add and gallery actions when disabled', () => {
    const images = [makeImage('photo-01.jpg', -1)]
    render(<Harness initialImages={images} initialHeadfile="photo-01.jpg" disabled />)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add photos' }).disabled).toBe(
      true,
    )
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove photo' }).disabled).toBe(
      true,
    )
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Reorder photo 1' }).disabled,
    ).toBe(true)
    expect(screen.getByLabelText<HTMLInputElement>('Add photos').disabled).toBe(true)
  })
})
