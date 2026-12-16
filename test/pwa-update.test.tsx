import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { PwaControls } from '#/components/PwaControls'
import {
  ensureLocalStoreHydrated,
  flushLocalStoreWrites,
  resetLocalStoreForTests,
  setDraft,
} from '#/lib/local-store'

const originalReload = window.location.reload.bind(window.location)
const originalServiceWorkerDescriptor = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
const originalProd = (import.meta.env as Record<string, unknown>).PROD

let reloadCalls: number[] = []
let reloadLocalStorage: (string | null)[] = []

function createFakeWorker(initialState = 'installing') {
  const listeners = new Map<string, Set<() => void>>()
  const messages: unknown[] = []
  const worker = {
    state: initialState,
    messages,
    postMessage(message: unknown) {
      messages.push(message)
    },
    addEventListener(type: string, listener: () => void) {
      const set = listeners.get(type) ?? new Set<() => void>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: () => void) {
      listeners.get(type)?.delete(listener)
    },
    setState(next: string) {
      worker.state = next
      for (const listener of listeners.get('statechange') ?? []) listener()
    },
  }
  return worker
}

function createFakeRegistration() {
  const listeners = new Map<string, Set<(event: Event) => void>>()
  const registration = {
    installing: null as ReturnType<typeof createFakeWorker> | null,
    waiting: null as ReturnType<typeof createFakeWorker> | null,
    active: null as ReturnType<typeof createFakeWorker> | null,
    addEventListener(type: string, listener: (event: Event) => void) {
      const set = listeners.get(type) ?? new Set<(event: Event) => void>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      listeners.get(type)?.delete(listener)
    },
    update: async () => {},
  }
  return {
    registration,
    emitUpdateFound() {
      for (const listener of listeners.get('updatefound') ?? []) listener(new Event('updatefound'))
    },
  }
}

function createFakeServiceWorker(
  options: {
    controller?: ReturnType<typeof createFakeWorker> | null
    registration?: ReturnType<typeof createFakeRegistration>['registration']
  } = {},
) {
  const listeners = new Map<string, Set<(event: Event) => void>>()
  const registerCalls: { url: string; options?: RegistrationOptions }[] = []
  const registration = options.registration ?? createFakeRegistration().registration
  let controller = options.controller ?? null
  const container = {
    get controller() {
      return controller
    },
    addEventListener(type: string, listener: (event: Event) => void) {
      const set = listeners.get(type) ?? new Set<(event: Event) => void>()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: (event: Event) => void) {
      listeners.get(type)?.delete(listener)
    },
    register(url: string, registerOptions?: RegistrationOptions) {
      registerCalls.push({ url, options: registerOptions })
      return Promise.resolve(registration)
    },
  }
  return {
    container,
    registration,
    registerCalls,
    emitControllerChange(nextController: ReturnType<typeof createFakeWorker>) {
      controller = nextController
      for (const listener of listeners.get('controllerchange') ?? []) {
        listener(new Event('controllerchange'))
      }
    },
  }
}

function installServiceWorker(container: ReturnType<typeof createFakeServiceWorker>['container']) {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: container,
  })
}

beforeEach(async () => {
  reloadCalls = []
  reloadLocalStorage = []
  ;(import.meta.env as Record<string, unknown>).PROD = true
  window.location.reload = () => {
    reloadCalls.push(Date.now())
    reloadLocalStorage.push(window.localStorage.getItem('reklama55:data:v1'))
  }
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  ;(import.meta.env as Record<string, unknown>).PROD = originalProd
  window.location.reload = originalReload
  if (originalServiceWorkerDescriptor) {
    Object.defineProperty(navigator, 'serviceWorker', originalServiceWorkerDescriptor)
  } else {
    Reflect.deleteProperty(navigator, 'serviceWorker')
  }
  await flushLocalStoreWrites()
  await resetLocalStoreForTests()
})

describe('PwaControls service worker updates', () => {
  test('does not reload or prompt for the first install claim', async () => {
    const fake = createFakeServiceWorker({ controller: null })
    installServiceWorker(fake.container)

    render(<PwaControls locale="en" />)
    await waitFor(() => expect(fake.registerCalls).toHaveLength(1))
    expect(fake.registerCalls[0]).toEqual({ url: '/sw.js', options: { scope: '/' } })

    act(() => {
      fake.emitControllerChange(createFakeWorker('activated'))
    })

    expect(reloadCalls).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
  })

  test('waits for user-confirmed refresh, flushes writes and messages the waiting worker', async () => {
    await ensureLocalStoreHydrated()
    setDraft('test-draft', { value: 1 })

    const registration = createFakeRegistration()
    const waiting = createFakeWorker('installed')
    registration.registration.waiting = waiting
    const fake = createFakeServiceWorker({
      controller: createFakeWorker('activated'),
      registration: registration.registration,
    })
    installServiceWorker(fake.container)

    render(<PwaControls locale="en" />)
    const refreshButton = await screen.findByRole('button', { name: 'Refresh' })
    expect(reloadCalls).toHaveLength(0)
    expect(waiting.messages).toEqual([])

    const user = userEvent.setup()
    await user.click(refreshButton)
    await waitFor(() => expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]))
    expect(reloadCalls).toHaveLength(0)

    await act(async () => {
      fake.emitControllerChange(createFakeWorker('activated'))
      await Promise.resolve()
    })
    await waitFor(() => expect(reloadCalls).toHaveLength(1))
    expect(reloadLocalStorage[0]).toContain('test-draft')
  })

  test('offers refresh without forcing a reload when another tab activates an update', async () => {
    const fake = createFakeServiceWorker({ controller: createFakeWorker('activated') })
    installServiceWorker(fake.container)

    render(<PwaControls locale="mk" />)
    await waitFor(() => expect(fake.registerCalls).toHaveLength(1))

    act(() => {
      fake.emitControllerChange(createFakeWorker('activated'))
    })

    expect(reloadCalls).toHaveLength(0)
    const refreshButton = await screen.findByRole('button', { name: 'Освежи' })
    expect(screen.getByText(/нова верзија/)).toBeTruthy()
    expect(fake.registration.waiting).toBeNull()

    const user = userEvent.setup()
    await user.click(refreshButton)
    await waitFor(() => expect(reloadCalls).toHaveLength(1))
  })

  test('allows deferring an update prompt without reloading or skipping waiting', async () => {
    const registration = createFakeRegistration()
    const waiting = createFakeWorker('installed')
    registration.registration.installing = waiting
    const fake = createFakeServiceWorker({
      controller: createFakeWorker('activated'),
      registration: registration.registration,
    })
    installServiceWorker(fake.container)

    render(<PwaControls locale="en" />)
    await waitFor(() => expect(fake.registerCalls).toHaveLength(1))

    await act(async () => {
      registration.registration.installing = null
      registration.registration.waiting = waiting
      waiting.setState('installed')
      await Promise.resolve()
    })

    const closeButton = await screen.findByRole('button', { name: 'Close' })
    const user = userEvent.setup()
    await user.click(closeButton)

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull())
    expect(reloadCalls).toHaveLength(0)
    expect(waiting.messages).toEqual([])
  })
})
