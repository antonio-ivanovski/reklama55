import { describe, expect, test } from 'bun:test'

import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { FilterSheet } from '#/components/FilterSheet'
import type { Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'

const taxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [],
}

const schema: FilterSchema = { categoryId: 24, controls: [] }

function noop() {}

class MockVisualViewport extends EventTarget {
  width = 360
  height = 730
  offsetLeft = 0
  offsetTop = 0

  resize(box: { width: number; height: number; offsetLeft: number; offsetTop: number }) {
    Object.assign(this, box)
    this.dispatchEvent(new Event('resize'))
  }
}

function parseFlatSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
  const result: Record<string, unknown> = {}
  for (const [key, value] of params) result[key] = value
  return result
}

function stringifyFlatSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'string' || typeof value === 'number') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

async function renderSheet(onClose: () => void) {
  function Harness() {
    const search = searchRoute.useSearch()
    return (
      <FilterSheet
        open
        onClose={onClose}
        locale="mk"
        taxonomy={taxonomy}
        state={search}
        schema={schema}
      />
    )
  }

  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
    component: Harness,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([searchRoute])]),
    history: createMemoryHistory({ initialEntries: ['/mk/search?cat=24'] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('FilterSheet mobile viewport sizing', () => {
  test('fills the visual viewport and follows viewport resize and pan', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const viewport = new MockVisualViewport()
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: viewport,
    })
    try {
      await renderSheet(noop)

      const dialog = screen.getByRole('dialog', { name: 'Филтри' })
      const overlay = dialog.parentElement
      if (!overlay) throw new Error('missing sheet overlay')

      await waitFor(() => {
        expect(overlay.style.width).toBe('360px')
        expect(overlay.style.height).toBe('730px')
      })
      expect(dialog.className).toContain('h-full')
      expect(dialog.className).not.toContain('h-dvh')
      const closeButton = document.querySelector<HTMLButtonElement>('[data-autofocus]')
      expect(closeButton).toBeTruthy()

      viewport.resize({ width: 960, height: 1784, offsetLeft: 12, offsetTop: 24 })
      await waitFor(() => {
        expect(overlay.style.left).toBe('12px')
        expect(overlay.style.top).toBe('24px')
        expect(overlay.style.width).toBe('960px')
        expect(overlay.style.height).toBe('1784px')
      })
    } finally {
      if (original) Object.defineProperty(window, 'visualViewport', original)
      else Reflect.deleteProperty(window, 'visualViewport')
    }
  })

  test('closes from the header button', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: new MockVisualViewport(),
    })
    try {
      const user = userEvent.setup()
      let closed = 0
      await renderSheet(() => {
        closed += 1
      })
      const closeButton = document.querySelector<HTMLButtonElement>('[data-autofocus]')
      if (!closeButton) throw new Error('missing close button')
      await user.click(closeButton)
      expect(closed).toBe(1)
    } finally {
      if (original) Object.defineProperty(window, 'visualViewport', original)
      else Reflect.deleteProperty(window, 'visualViewport')
    }
  })
})
