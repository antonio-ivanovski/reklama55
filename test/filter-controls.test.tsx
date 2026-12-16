import { describe, expect, test } from 'bun:test'

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { FilterControlField } from '#/components/filters/FilterControls'
import type { SelectFilterControl } from '#/lib/filters'

const brand: SelectFilterControl = {
  kind: 'select',
  key: 'f31',
  propertyId: 31,
  label: 'Марка',
  multiple: false,
  display: 'chips',
  group: 'primary',
  options: [
    { value: '84', label: 'BMW' },
    { value: '85', label: 'Audi' },
  ],
}

const model: SelectFilterControl = {
  kind: 'select',
  key: 'f32',
  propertyId: 32,
  label: 'Модел',
  multiple: false,
  display: 'chips',
  group: 'primary',
  dependsOn: 'f31',
  options: [
    { value: '321', label: '320d', parentValue: '84' },
    { value: '322', label: 'A4', parentValue: '85' },
    { value: '999', label: 'Заеднички' },
  ],
}

const controls = [brand, model]

function ignoreChange() {}

describe('FilterControlField dependencies', () => {
  test('dependent chips hide and disable orphan options until a parent is selected', async () => {
    const user = userEvent.setup()
    const changes: Array<[string, string]> = []
    const onChange = (key: string, value: string) => changes.push([key, value])
    const { rerender } = render(
      <FilterControlField
        control={model}
        controls={controls}
        values={{}}
        locale="mk"
        idPrefix="chips"
        onChange={onChange}
      />,
    )

    expect(screen.queryByText('320d')).toBeNull()
    expect(screen.queryByText('A4')).toBeNull()
    expect(screen.queryByText('Заеднички')).toBeNull()
    expect(screen.getByText('Прво избери Марка')).toBeTruthy()
    const allRadio = screen.getByRole('radio', { name: 'Сите' }) as HTMLInputElement
    expect(allRadio.disabled).toBe(true)
    await user.click(allRadio)
    expect(changes).toEqual([])

    rerender(
      <FilterControlField
        control={model}
        controls={controls}
        values={{ f31: 'bogus' }}
        locale="mk"
        idPrefix="chips"
        onChange={onChange}
      />,
    )
    expect(screen.queryByText('Заеднички')).toBeNull()
    expect(screen.getByText('Прво избери Марка')).toBeTruthy()

    rerender(
      <FilterControlField
        control={model}
        controls={controls}
        values={{ f31: '84' }}
        locale="mk"
        idPrefix="chips"
        onChange={onChange}
      />,
    )

    expect(screen.queryByText('Прво избери Марка')).toBeNull()
    expect(screen.getByText('320d')).toBeTruthy()
    expect(screen.getByText('Заеднички')).toBeTruthy()
    expect(screen.queryByText('A4')).toBeNull()
    const modelRadio = screen.getByRole('radio', { name: '320d' }) as HTMLInputElement
    expect(modelRadio.disabled).toBe(false)
    await user.click(modelRadio)
    expect(changes).toEqual([['f32', '321']])
  })

  test('dependent combobox stays disabled without a parent and filters options after selection', async () => {
    const user = userEvent.setup()
    const comboboxModel: SelectFilterControl = { ...model, display: 'combobox' }
    const { rerender } = render(
      <FilterControlField
        control={comboboxModel}
        controls={controls}
        values={{}}
        locale="mk"
        idPrefix="combo"
        onChange={ignoreChange}
      />,
    )

    const disabledTrigger = screen.getByRole('button', { name: /Избери…/ }) as HTMLButtonElement
    expect(disabledTrigger.disabled).toBe(true)
    expect(screen.getByText('Прво избери Марка')).toBeTruthy()
    expect(screen.queryByText('320d')).toBeNull()

    rerender(
      <FilterControlField
        control={comboboxModel}
        controls={controls}
        values={{ f31: '85' }}
        locale="mk"
        idPrefix="combo"
        onChange={ignoreChange}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'Модел' }) as HTMLButtonElement
    expect(trigger.disabled).toBe(false)
    await user.click(trigger)
    const listbox = await screen.findByRole('listbox', { name: 'Опции' })
    await waitFor(() => {
      expect(listbox.textContent).toContain('A4')
    })
    expect(listbox.textContent).toContain('Заеднички')
    expect(listbox.textContent).not.toContain('320d')
  })
})
