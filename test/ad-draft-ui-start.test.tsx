import { beforeEach, describe, expect, test } from 'bun:test'

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import {
  AdDraftStart,
  type AdDraftRequestInput,
  type AdDraftRequester,
} from '#/features/account/AdDraftStart'
import type { AdDraftSuggestion } from '#/lib/ad-drafting'
import { createEmptyAdFormValues, type AdFormImage } from '#/lib/ad-form'

const EMPTY_IMAGES: AdFormImage[] = []
const EMPTY_THUMBNAILS: ReadonlyMap<string, File> = new Map()
const noop = () => undefined

function makeSuggestion(categoryId = 24, title = 'Нацрт'): AdDraftSuggestion {
  const values = {
    ...createEmptyAdFormValues(categoryId),
    adTitle: title,
    adDescription: 'Нацрт генериран од AI за тестирање.',
    adPrice: '5200',
  }
  return { categoryId, values, photoFields: [] }
}

const draftCalls: AdDraftRequestInput[] = []
let draftHandler: AdDraftRequester = async () => makeSuggestion()

const defaultRequester: AdDraftRequester = (input) => {
  draftCalls.push(input)
  return draftHandler(input)
}

function makeImage(name: string, index: number): AdFormImage {
  return {
    name,
    previewUrl: `https://cdn.example.test/${index}.jpg`,
    existing: false,
  }
}

function makeImageSet(count: number) {
  const images = Array.from({ length: count }, (_, index) =>
    makeImage(`photo-${index + 1}.jpg`, index + 1),
  )
  const thumbnails = new Map(
    images.map((image) => [image.name, new File(['bytes'], image.name, { type: 'image/jpeg' })]),
  )
  return { images, thumbnails }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function Harness({
  initialNote = '',
  images = EMPTY_IMAGES,
  thumbnails = EMPTY_THUMBNAILS,
  disabled = false,
  onDraft,
  onManual,
  onNoteSpy,
}: {
  initialNote?: string
  images?: AdFormImage[]
  thumbnails?: ReadonlyMap<string, File>
  disabled?: boolean
  onDraft?: (suggestion: AdDraftSuggestion) => void
  onManual?: () => void
  onNoteSpy?: (note: string) => void
}) {
  const [note, setNote] = useState(initialNote)
  return (
    <AdDraftStart
      locale="mk"
      note={note}
      onNote={(value) => {
        setNote(value)
        onNoteSpy?.(value)
      }}
      images={images}
      thumbnails={thumbnails}
      disabled={disabled}
      onManual={onManual ?? noop}
      onDraft={onDraft ?? noop}
      requestDraft={defaultRequester}
    />
  )
}

beforeEach(() => {
  draftCalls.length = 0
  draftHandler = async () => makeSuggestion()
})

describe('AdDraftStart', () => {
  test('a seller can correct a visual guess without sending photos again', async () => {
    const user = userEvent.setup()
    const results: AdDraftSuggestion[] = []
    draftHandler = async () => ({
      ...makeSuggestion(24, 'Suzuki'),
      questions: [
        {
          kind: 'model',
          brand: 'Suzuki',
          choices: ['S-Cross'],
          models: ['Vitara', 'S-Cross'],
          carModelIds: ['1658', '11670'],
        },
      ],
    })
    render(<Harness initialNote="Продавам" onDraft={(result) => results.push(result)} />)
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    await user.type(await screen.findByLabelText('Пребарај или внеси модел'), 'vit')
    await user.click(screen.getByLabelText('Vitara'))
    await user.click(screen.getByRole('button', { name: 'Продолжи' }))
    expect(results[0]?.values).toMatchObject({
      adTitle: 'Suzuki Vitara',
      properties: { f32: '1658' },
    })
    expect(draftCalls).toHaveLength(1)
  })
  test('shortlists only candidates, searches other models and asks at most once', async () => {
    const user = userEvent.setup()
    const results: AdDraftSuggestion[] = []
    draftHandler = async () => ({
      ...makeSuggestion(),
      questions: [
        {
          kind: 'model',
          brand: 'Suzuki',
          choices: ['Vitara', 'S-Cross'],
          models: ['Vitara', 'S-Cross', 'Jimny'],
        },
        { kind: 'included', choices: ['Гуми', 'Бандажи'] },
      ],
    })
    render(<Harness initialNote="Продавам" onDraft={(result) => results.push(result)} />)
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    expect(await screen.findByText('Кој модел на Suzuki е ова?')).toBeTruthy()
    expect(screen.queryByText('Jimny')).toBeNull()
    await user.type(screen.getByLabelText('Пребарај или внеси модел'), 'jim')
    await user.click(screen.getByLabelText('Jimny'))
    expect(screen.getByLabelText<HTMLInputElement>('Jimny').checked).toBe(true)
    await user.click(screen.getByLabelText('Гуми'))
    await user.click(screen.getByRole('button', { name: 'Продолжи' }))
    await waitFor(() => expect(results).toHaveLength(1))
    expect(JSON.parse(draftCalls[1]?.answers ?? '{}')).toEqual({
      model: ['Suzuki', 'Jimny'],
      included: ['Гуми'],
    })
    expect(draftCalls).toHaveLength(2)
  })
  test('checks photos by default with the exact MK label and sends only on click', async () => {
    const user = userEvent.setup()
    const { images, thumbnails } = makeImageSet(4)
    const drafted: AdDraftSuggestion[] = []
    render(<Harness images={images} thumbnails={thumbnails} onDraft={(s) => drafted.push(s)} />)

    const usePhotos = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Користи ги фотографиите за автоматско пополнување на огласот',
    })
    expect(usePhotos.checked).toBe(true)
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 1' }).checked,
    ).toBe(true)
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 2' }).checked,
    ).toBe(true)
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 3' }).checked,
    ).toBe(true)
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 4' }).disabled,
    ).toBe(true)
    expect(screen.queryByText(/OpenCode Go|нацрт/i)).toBeNull()
    expect(draftCalls).toHaveLength(0)

    const textarea = screen.getByLabelText<HTMLTextAreaElement>('Што продаваш?')
    await user.type(textarea, 'Продавам Toyota Corolla 2018, бензин, одлична состојба')
    expect(draftCalls).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    await waitFor(() => expect(drafted).toHaveLength(1))
    expect(draftCalls).toHaveLength(1)
    expect(draftCalls[0]?.locale).toBe('mk')
    expect(draftCalls[0]?.note).toBe('Продавам Toyota Corolla 2018, бензин, одлична состојба')
    expect(draftCalls[0]?.photos.map((file) => file.name)).toEqual([
      'photo-1.jpg',
      'photo-2.jpg',
      'photo-3.jpg',
    ])
    expect(draftCalls[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(draftCalls[0]?.signal.aborted).toBe(false)
  })

  test('handles restored photos without a local copy and lets the user opt out of photos', async () => {
    const user = userEvent.setup()
    const { images, thumbnails } = makeImageSet(4)
    const restored = makeImage('restored-photo.jpg', 99)
    const restoredImages = [...images, { ...restored, existing: true }]
    const drafted: AdDraftSuggestion[] = []
    render(
      <Harness
        initialNote="Само опис"
        images={restoredImages}
        thumbnails={thumbnails}
        onDraft={(s) => drafted.push(s)}
      />,
    )

    expect(screen.getByText('Не е избрана')).toBeTruthy()
    expect(
      screen.getByText('Додај ги повторно претходните фотографии за да ги користиш со AI.'),
    ).toBeTruthy()
    expect(screen.getAllByRole('checkbox', { name: /Избери фотографија/ })).toHaveLength(4)

    await user.click(screen.getByRole('checkbox', { name: 'Избери фотографија 2' }))
    const fourth = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 4' })
    expect(fourth.disabled).toBe(false)
    await user.click(fourth)
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    await waitFor(() => expect(drafted).toHaveLength(1))
    expect(draftCalls[0]?.photos.map((file) => file.name)).toEqual([
      'photo-1.jpg',
      'photo-3.jpg',
      'photo-4.jpg',
    ])

    draftCalls.length = 0
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Користи ги фотографиите за автоматско пополнување на огласот',
      }),
    )
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Избери фотографија 1' }).disabled,
    ).toBe(true)
    expect(screen.getByText('Ќе се користи само описот.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    await waitFor(() => expect(draftCalls).toHaveLength(1))
    expect(draftCalls[0]?.photos).toEqual([])
    expect(draftCalls[0]?.note).toBe('Само опис')
  })

  test('trims the note at 2000 characters and supports manual fallback', async () => {
    const user = userEvent.setup()
    const notes: string[] = []
    let manual = 0
    render(
      <Harness
        images={[]}
        onNoteSpy={(value) => notes.push(value)}
        onManual={() => {
          manual += 1
        }}
      />,
    )

    expect(screen.getByText('Додај фотографија или напиши краток опис.')).toBeTruthy()
    expect(screen.queryByText('Можеш да продолжиш само со описот.')).toBeNull()

    const textarea = screen.getByLabelText<HTMLTextAreaElement>('Што продаваш?')
    expect(textarea.maxLength).toBe(2000)
    fireEvent.change(textarea, { target: { value: 'а'.repeat(2050) } })
    expect(textarea.value).toHaveLength(2000)
    expect(notes.at(-1)).toHaveLength(2000)
    expect(screen.getByText(/2000\/2000/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Пополни рачно' }))
    expect(manual).toBe(1)
    expect(draftCalls).toHaveLength(0)
  })

  test('shows errors with retry and ignores cancelled or stale draft results', async () => {
    const user = userEvent.setup()
    const { images, thumbnails } = makeImageSet(1)
    const drafted: AdDraftSuggestion[] = []
    render(
      <Harness
        initialNote="Тест оглас"
        images={images}
        thumbnails={thumbnails}
        onDraft={(s) => drafted.push(s)}
      />,
    )

    draftHandler = async () => {
      throw new Error('provider failed')
    }
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Не успеавме да го подготвиме огласот')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Пополни рачно' }).disabled).toBe(
      false,
    )

    const first = deferred<AdDraftSuggestion>()
    const second = deferred<AdDraftSuggestion>()
    let call = 0
    draftHandler = () => {
      call += 1
      return call === 1 ? first.promise : second.promise
    }
    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    expect(screen.getByRole('status').textContent ?? '').toContain('Ги разгледуваме деталите')
    const firstSignal = draftCalls.at(-1)?.signal
    await user.click(screen.getByRole('button', { name: 'Откажи' }))
    expect(firstSignal?.aborted).toBe(true)
    expect(screen.queryByRole('status')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Креирај со AI' }))
    expect(draftCalls).toHaveLength(3)
    const secondSignal = draftCalls.at(-1)?.signal
    expect(secondSignal?.aborted).toBe(false)

    const staleSuggestion = makeSuggestion(11, 'стар')
    const freshSuggestion = makeSuggestion(24, 'нов')
    await act(async () => {
      first.resolve(staleSuggestion)
      await Promise.resolve()
    })
    expect(drafted).toHaveLength(0)

    await act(async () => {
      second.resolve(freshSuggestion)
      await Promise.resolve()
    })
    expect(drafted).toEqual([freshSuggestion])
  })

  test('disables actions when the parent marks the step disabled', () => {
    const { images, thumbnails } = makeImageSet(2)
    render(
      <Harness
        initialNote="Опис"
        images={images}
        thumbnails={thumbnails}
        disabled
        onManual={noop}
      />,
    )
    expect(screen.getByLabelText<HTMLTextAreaElement>('Што продаваш?').disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Креирај со AI' }).disabled).toBe(
      true,
    )
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Пополни рачно' }).disabled).toBe(
      true,
    )
    expect(
      screen.getByRole<HTMLInputElement>('checkbox', {
        name: 'Користи ги фотографиите за автоматско пополнување на огласот',
      }).disabled,
    ).toBe(true)
  })
})
