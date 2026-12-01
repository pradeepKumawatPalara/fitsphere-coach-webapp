import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// Assign program and Clients on this program (Programs slice P4, spec section 7) in a real browser, against the
// stand-in API: assign to two clients, see Clients · 2, remove one. AC-ASG-08, 15, 16.

test.describe('assigning a program', () => {
  test('assigns to two clients, lists them, and removes one', async ({ page, api }) => {
    await page.goto('/programs/p1')
    await page.getByRole('button', { name: 'Assign program' }).click()
    const dialog = page.getByRole('dialog', { name: 'Assign Hypertrophy Block A' })
    await dialog.getByRole('checkbox', { name: /Aisha Khan/ }).check()
    await dialog.getByRole('checkbox', { name: /Isha Sen/ }).check()
    await expect(dialog.getByText('Selected · 2')).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
    await dialog.getByRole('button', { name: 'Assign to 2 clients' }).click()
    await expect(dialog).toBeHidden()
    expect(api.calls.some((c) => c.startsWith('POST /v1/coach/programs/p1/assign'))).toBe(true)

    await page.getByRole('button', { name: /^Clients · \d+$/ }).click()
    const clients = page.getByRole('dialog', { name: /^Clients on this program · 2$/ })
    await expect(clients.getByText('Aisha Khan')).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
    await clients.getByRole('button', { name: 'Remove Aisha Khan', exact: true }).click()
    await clients.getByRole('button', { name: 'Remove Aisha Khan?' }).click()
    await expect(page.getByRole('dialog', { name: /^Clients on this program · 1$/ })).toBeVisible()
  })
})
