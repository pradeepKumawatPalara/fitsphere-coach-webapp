import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { renderApp } from '@/test/render-app'

async function openGallery() {
  const view = renderApp('/dev/ui', createFakeAuth())
  await screen.findByRole('heading', { name: 'UI gallery' })
  return view
}

const firstOf = (name: string) => screen.getAllByRole('button', { name })[0] as HTMLElement

describe('UI gallery', () => {
  it('shows every building block in light and dark side by side', async () => {
    await openGallery()
    expect(screen.getByRole('heading', { name: 'Light' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Dark' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Buttons and badges (light)' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Buttons and badges (dark)' })).toBeInTheDocument()
    expect(screen.getAllByRole('region', { name: /^Overlays/ })).toHaveLength(2)
  })

  it('scopes the dark colours to the dark panel only', async () => {
    const { container } = await openGallery()
    expect(container.querySelectorAll('.dark')).toHaveLength(1)
  })

  it('keeps focus inside a modal and closes it with Esc, returning focus to where it came from', async () => {
    await openGallery()
    const user = userEvent.setup()
    const trigger = firstOf('Open modal')
    await user.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Modal' })
    for (let i = 0; i < 6; i++) {
      await user.tab()
      expect(dialog).toContainElement(document.activeElement as HTMLElement)
    }
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Modal' })).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  it('keeps focus inside a drawer and closes it with Esc', async () => {
    await openGallery()
    const user = userEvent.setup()
    await user.click(firstOf('Open drawer'))
    const drawer = await screen.findByRole('dialog', { name: 'Drawer' })
    for (let i = 0; i < 4; i++) {
      await user.tab()
      expect(drawer).toContainElement(document.activeElement as HTMLElement)
    }
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Drawer' })).not.toBeInTheDocument())
  })

  it('opens a menu, moves through it with the arrow keys, and closes it with Esc', async () => {
    await openGallery()
    const user = userEvent.setup()
    await user.click(firstOf('Open menu'))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Edit', 'Copy', 'Delete'])
    await user.keyboard('{ArrowDown}')
    expect(within(menu).getAllByRole('menuitem')[0]).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  })

  it('shows a toast, and a toast with Undo puts a deleted item back where it was', async () => {
    await openGallery()
    const user = userEvent.setup()
    await user.click(firstOf('Show toast'))
    expect(await screen.findByText('Saved')).toBeInTheDocument()

    const list = screen.getAllByRole('list', { name: 'Workouts' })[0] as HTMLElement
    expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['Upper A ×', 'Lower A ×', 'Engine ×'])
    await user.click(within(list).getByRole('button', { name: 'Delete Lower A' }))
    expect(within(list).queryByRole('button', { name: 'Delete Lower A' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(within(list).getAllByRole('button').map((b) => b.textContent)).toEqual(['Upper A ×', 'Lower A ×', 'Engine ×']))
  })

  it('has no accessibility violations', async () => {
    const { container } = await openGallery()
    expect(await axe(container)).toHaveNoViolations()
  })
})
