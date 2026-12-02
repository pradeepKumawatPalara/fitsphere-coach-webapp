import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// The Coaches page (head coach only), in a real browser: the Active / Deactivated filter, and each coach's
// invited clients under their clients. The API is a stand-in (see playwright.config.ts).
test.describe('the Coaches page', () => {
  test('starts on the active team, and the filter shows the deactivated coaches', async ({ page, api }) => {
    await page.goto('/coaches')
    await expect(page.getByRole('heading', { name: 'Your team' })).toBeVisible()
    const filter = page.getByRole('group', { name: 'Show coaches' })
    await expect(filter.getByRole('button', { name: /^Active\s*3$/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(filter.getByRole('button', { name: /^Deactivated\s*1$/ })).toHaveAttribute('aria-pressed', 'false')
    const list = page.getByRole('list', { name: 'Coaches' })
    await expect(list.getByText('Neha Kapoor')).toBeVisible()
    await expect(list.getByText('Priya Nair')).toHaveCount(0)

    await filter.getByRole('button', { name: /^Deactivated/ }).click()
    await expect(list.getByText('Priya Nair')).toBeVisible()
    await expect(list.getByText(/Deactivated 12 Nov 2026/)).toBeVisible()
    await expect(list.getByText('Neha Kapoor')).toHaveCount(0)
    // they left: nothing to open
    await expect(list.getByRole('button')).toHaveCount(0)
    expect(api.calls.some((c) => c.includes('/v1/coach/coaches?status=deactivated'))).toBe(true)

    await filter.getByRole('button', { name: /^Active/ }).click()
    await expect(list.getByText('Neha Kapoor')).toBeVisible()
  })

  test('shows the clients a coach has invited, under their clients', async ({ page }) => {
    await page.goto('/coaches')
    await page.getByRole('button', { name: /^Open clients of\s*.*Neha Kapoor/ }).click()
    const clients = page.getByRole('region', { name: /Neha Kapoor.s clients/ })
    await expect(clients.getByRole('list', { name: 'Clients', exact: true })).toBeVisible()

    const invited = page.getByRole('region', { name: /Neha.s invited clients/ })
    await expect(invited.getByRole('heading', { name: /^Invited · 1$/ })).toBeVisible()
    await expect(invited).toContainText('Pooja Verma')
    await expect(invited).toContainText('pooja@example.test')
    await expect(invited).toContainText('Invited · sent 2 days ago')

    // the search above the list narrows the invited clients too
    await clients.getByRole('textbox', { name: /Search Neha.s clients/ }).fill('nobody-here')
    await expect(invited).toHaveCount(0)
  })

  test('a coach with no invited clients has no Invited section', async ({ page }) => {
    await page.goto('/coaches')
    await page.getByRole('button', { name: /^Open clients of\s*.*Arjun Rao/ }).click()
    await expect(page.getByRole('list', { name: 'Clients', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: /invited clients/ })).toHaveCount(0)
  })

  test('invites a coach and hands over the link to copy', async ({ page, api }) => {
    await page.goto('/coaches')
    await page.getByRole('button', { name: 'Add coach' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add coach' })
    await dialog.getByRole('button', { name: 'Send invite' }).click()
    await expect(dialog.getByText(/required|enter/i).first()).toBeVisible()

    await dialog.getByLabel('First name').fill('Kavya')
    await dialog.getByLabel('Last name').fill('Menon')
    await dialog.getByLabel('Email').fill('Kavya@Example.test')
    await dialog.getByRole('button', { name: 'Send invite' }).click()

    const done = page.getByRole('dialog', { name: 'Invitation created' })
    await expect(done).toContainText('kavya@example.test')
    expect(api.calls).toContain('POST /v1/coach/invitations')
    await done.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('list', { name: 'Coaches' }).getByText('Kavya Menon')).toBeVisible()
  })

  test('moves a client to another coach after confirming', async ({ page, api }) => {
    await page.goto('/coaches')
    await page.getByRole('button', { name: /^Open clients of\s*.*Neha Kapoor/ }).click()
    await page.getByRole('button', { name: /^Move .* to another coach$/ }).first().click()
    const dialog = page.getByRole('dialog', { name: /^Move / })
    await expect(dialog.getByRole('button', { name: 'Move client' })).toBeDisabled()
    await dialog.getByLabel('New coach').selectOption('u3')
    await dialog.getByRole('button', { name: 'Move client' }).click()
    await expect(page.getByText(/ moved to Arjun Rao/)).toBeVisible()
    expect(api.calls.some((c) => /^POST \/v1\/coach\/clients\/[^/]+\/move$/.test(c))).toBe(true)
  })

  test('deactivates a coach after choosing where their clients go', async ({ page, api }) => {
    await page.goto('/coaches')
    await page.getByRole('button', { name: /^Open clients of\s*.*Neha Kapoor/ }).click()
    await page.getByRole('button', { name: 'More actions for Neha Kapoor' }).click()
    await page.getByRole('menuitem', { name: 'Deactivate coach' }).click()
    const dialog = page.getByRole('dialog', { name: 'Deactivate Neha Kapoor?' })
    const confirm = dialog.getByRole('button', { name: /^Move \d+ clients? and deactivate$/ })
    await expect(confirm).toBeDisabled()
    await dialog.getByLabel('New coach for all clients').selectOption('u3')
    await confirm.click()
    await expect(page.getByText('Neha Kapoor deactivated')).toBeVisible()
    expect(api.calls).toContain('POST /v1/coach/coaches/u2/deactivate')

    const list = page.getByRole('list', { name: 'Coaches' })
    await expect(list.getByText('Neha Kapoor')).toHaveCount(0)
    await page.getByRole('group', { name: 'Show coaches' }).getByRole('button', { name: /^Deactivated/ }).click()
    await expect(list.getByText('Neha Kapoor')).toBeVisible()
  })

  test('has no accessibility violations on either list', async ({ page }) => {
    await page.goto('/coaches')
    await expect(page.getByRole('list', { name: 'Coaches' }).getByText('Neha Kapoor')).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
    await page.getByRole('group', { name: 'Show coaches' }).getByRole('button', { name: /^Deactivated/ }).click()
    await expect(page.getByText(/Deactivated 12 Nov 2026/)).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
  })
})
