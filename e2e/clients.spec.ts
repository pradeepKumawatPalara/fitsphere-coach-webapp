import type { Page } from '@playwright/test'

import { axeViolations } from './support/axe'
import { openAs } from './support/session'
import { coachTest, expect, test as headTest } from './support/test'

// Key flows of the Clients page, in a real browser (see playwright.config.ts for what is real and what is a
// stand-in). Data: 14 active clients, 1 archived, 2 invited, coaches Rahul (head, you), Neha and Arjun.
/** Opens the Clients page and chooses the view itself, so the tests do not depend on which view the page starts in. */
async function openClients(page: Page, view: 'cards' | 'list' = 'cards') {
  await page.goto('/clients')
  await page.getByRole('button', { name: view === 'cards' ? 'Cards' : 'List' }).click()
}

const cards = (page: Page) => page.getByRole('article')
const firstCard = (page: Page) => cards(page).first()

headTest.describe('the Clients page', () => {
  headTest('shows the counts, the tiles, the filters and every client, 9 at a time', async ({ page, api }) => {
    await openClients(page)
    await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
    await expect(page.getByText('14 active · 2 invited · 1 archived')).toBeVisible()
    const tiles = page.getByRole('region', { name: 'Client summary' })
    await expect(tiles.getByText('Active clients')).toBeVisible()
    await expect(tiles).toContainText('12 of 14 this week') // 12 of the 14 clients met their touchpoint goal
    await expect(page.getByRole('complementary', { name: 'Filters' })).toBeVisible()

    // nine cards fit on this screen, so the next nine load by themselves: nothing is left to scroll to
    await expect(cards(page)).toHaveCount(14)
    await expect(page.getByText("You've seen all 14 clients")).toBeVisible()
    const pages = api.calls.filter((c) => c.startsWith('GET /v1/coach/clients?') && c.includes('status=active'))
    expect(pages.map((c) => new URL(`http://x${c.slice(4)}`).searchParams.get('offset'))).toEqual(['0', '9'])
    expect(pages.every((c) => c.includes('limit=9') && c.includes('sort=urgent'))).toBe(true)
  })

  headTest('loads 9 more clients each time the bottom is reached', async ({ page }) => {
    const api = await openAs(page, { extra: 30 })
    await openClients(page)
    await expect(page.getByText('44 active')).toBeVisible()
    await expect(cards(page).first()).toBeVisible()
    // it fills the screen and stops: the rest waits for the scroll
    await expect(page.getByText(/Showing \d+ of 44/)).toBeVisible()
    const first = await cards(page).count()
    expect(first).toBeLessThan(44)
    expect(first % 9).toBe(0)

    await page.getByText(/Showing \d+ of 44/).scrollIntoViewIfNeeded()
    await expect.poll(() => cards(page).count()).toBeGreaterThan(first)
    // keep scrolling to the end of the list
    for (let i = 0; i < 6 && (await page.getByText("You've seen all 44 clients").count()) === 0; i++) {
      await page.mouse.wheel(0, 5000)
      await page.waitForTimeout(400)
    }
    await expect(page.getByText("You've seen all 44 clients")).toBeVisible()
    await expect(cards(page)).toHaveCount(44)
    expect(api.unhandled).toEqual([])
  })

  headTest('the most urgent clients come first, and the order can be changed', async ({ page }) => {
    await openClients(page)
    await expect(cards(page)).toHaveCount(14)
    // Tarun has been overdue since 9 Nov, Aisha since 16 Nov
    await expect(firstCard(page)).toContainText('Tarun Jain')
    await expect(firstCard(page)).toContainText('Training overdue · 18 days')
    await expect(cards(page).nth(1)).toContainText('Aisha Khan')

    const sort = page.getByRole('combobox', { name: 'Sorted by' })
    await sort.selectOption('name')
    await expect(firstCard(page)).toContainText('Aditya Verma')
    await sort.selectOption('newest')
    await expect(firstCard(page)).toContainText('Sana Ali') // joined 6 Nov, the latest
    await sort.selectOption('urgent')
    await expect(firstCard(page)).toContainText('Tarun Jain')
  })

  headTest('narrows the list by need, with the counts, and clears again', async ({ page }) => {
    await openClients(page)
    const overdue = page.getByRole('checkbox', { name: /^Training overdue\s*2$/ })
    await expect(overdue).toBeEnabled()
    await expect(page.getByRole('checkbox', { name: /^No plan\s*2$/ })).toBeVisible()

    await overdue.check()
    await expect(cards(page)).toHaveCount(2)
    await expect(cards(page).first()).toContainText('Tarun Jain')
    await page.getByRole('checkbox', { name: /^No plan\s*2$/ }).check()
    await expect(cards(page)).toHaveCount(4) // overdue or no plan: Tarun, Aisha, Meera, Nikhil

    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(cards(page)).toHaveCount(14)
  })

  headTest('searches by name and says so when nothing matches', async ({ page }) => {
    await openClients(page)
    await expect(cards(page)).toHaveCount(14)
    await page.getByRole('textbox', { name: 'Search clients and tags' }).fill('jain')
    await expect(cards(page)).toHaveCount(2) // Nikhil Jain and Tarun Jain
    await page.getByRole('textbox', { name: 'Search clients and tags' }).fill('zzzz')
    await expect(page.getByText('No clients match')).toBeVisible()
    await page.getByRole('button', { name: 'Clear search and filters' }).click()
    await expect(cards(page)).toHaveCount(14)
  })

  headTest('"/" jumps to the search box, and the details of a card open and close', async ({ page }) => {
    await openClients(page)
    await expect(cards(page)).toHaveCount(14)
    await page.keyboard.press('/')
    await expect(page.getByRole('textbox', { name: 'Search clients and tags' })).toBeFocused()
    await page.keyboard.press('Escape')

    const card = page.getByRole('article').filter({ hasText: 'Aisha Khan' })
    await card.getByRole('button', { name: 'Details' }).click()
    await expect(card.getByText('Training · 42%')).toBeVisible()
    await expect(card.getByText('Nutrition · 56%')).toBeVisible()
    await card.getByRole('button', { name: 'Less' }).click()
    await expect(card.getByText('Training · 42%')).toHaveCount(0)
  })

  headTest('switches between cards and a list, and opens a client\'s calendar', async ({ page }) => {
    await openClients(page)
    await expect(cards(page)).toHaveCount(14)
    await page.getByRole('button', { name: 'List' }).click()
    const table = page.getByRole('region', { name: 'Clients table' })
    await expect(table).toBeVisible()
    await expect(table.getByRole('listitem')).toHaveCount(14)
    await expect(table.getByText('Streak', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Cards' }).click()
    await expect(cards(page)).toHaveCount(14)

    await page.getByRole('button', { name: /^Open calendar of\s*.*Aisha Khan/ }).click()
    await expect(page).toHaveURL(/\/clients\/c1\/calendar$/)
    await expect(page.getByRole('heading', { name: 'Aisha Khan' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Today' })).toBeVisible()
    await page.getByRole('link', { name: 'All clients' }).click()
    await expect(page).toHaveURL(/\/clients$/)
  })
})

headTest.describe('adding a client and the Invited view', () => {
  headTest('adds a client, who is active at once and can be found in the list', async ({ page, api }) => {
    await openClients(page)
    await expect(page.getByText('14 active · 2 invited · 1 archived')).toBeVisible()

    await page.getByRole('button', { name: /add client/i }).click()
    const dialog = page.getByRole('dialog', { name: 'Add client' })
    await dialog.getByLabel('First name').fill('Ananya')
    await dialog.getByLabel('Last name').fill('Rao')
    await dialog.getByLabel('Email', { exact: true }).fill('ananya@example.test')
    await dialog.getByRole('combobox', { name: 'Coach' }).selectOption({ label: 'Neha Kapoor' })
    await dialog.getByRole('switch', { name: 'Client freedom' }).click()
    await dialog.getByRole('switch', { name: 'Nutrition' }).click()
    await dialog.getByRole('button', { name: 'Add client' }).click()

    const done = page.getByRole('dialog', { name: 'Client added' })
    await expect(done).toContainText('Ananya Rao is now your client')
    await done.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByText('15 active · 2 invited · 1 archived')).toBeVisible()

    await page.getByRole('textbox', { name: 'Search clients and tags' }).fill('ananya')
    const card = page.getByRole('article').filter({ hasText: 'Ananya Rao' })
    await expect(card).toBeVisible()
    await expect(card).toContainText('Neha Kapoor')
    expect(api.calls).toContain('POST /v1/coach/clients')
  })

  headTest('Add client can be filled, submitted and closed with the keyboard only', async ({ page }) => {
    await openClients(page)
    await expect(cards(page)).toHaveCount(14)
    await page.getByRole('button', { name: /add client/i }).focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Add client' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('First name')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: /add client/i })).toBeFocused()

    await page.keyboard.press('Enter')
    await page.getByRole('dialog', { name: 'Add client' }).getByRole('button', { name: 'Add client' }).click()
    await expect(page.getByText('Enter a first name.')).toBeVisible()
    await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  })

  headTest('resends and cancels an invitation, and a simulated accept makes the client active', async ({ page, api }) => {
    await openClients(page)
    await page.getByRole('radio', { name: /Invited/ }).check()
    const pooja = page.getByRole('article').filter({ hasText: 'Pooja Verma' })
    await expect(pooja).toContainText('Invited · sent 2 days ago')
    await expect(page.getByRole('article').filter({ hasText: 'Zoya Khan' })).toContainText('Invite expired')

    // resend: a new link to copy
    await pooja.getByRole('button', { name: 'More for Pooja' }).click()
    await page.getByRole('menuitem', { name: /Resend invite/ }).click()
    const renewed = page.getByRole('dialog', { name: 'Invitation renewed' })
    await expect(renewed.getByRole('textbox', { name: 'Invitation link' })).toHaveValue(/i1-again$/)
    await renewed.getByRole('button', { name: 'Done' }).click()

    // cancel Zoya's expired invitation, after a confirmation
    const zoya = page.getByRole('article').filter({ hasText: 'Zoya Khan' })
    await zoya.getByRole('button', { name: 'More for Zoya' }).click()
    await page.getByRole('menuitem', { name: 'Cancel invite' }).click()
    await page.getByRole('dialog', { name: 'Cancel this invitation?' }).getByRole('button', { name: 'Cancel invite' }).click()
    await expect(zoya).toHaveCount(0)

    // development only: simulate that Pooja accepted
    await pooja.getByRole('button', { name: 'More for Pooja' }).click()
    await page.getByRole('menuitem', { name: /Simulate accept/ }).click()
    await expect(page.getByText(/Pooja Verma accepted \(simulated\)/)).toBeVisible()
    await expect(page.getByText('15 active · 0 invited · 1 archived')).toBeVisible()
    await page.getByRole('radio', { name: /Active/ }).check()
    await expect(page.getByRole('article').filter({ hasText: 'Pooja Verma' })).toBeVisible()
    expect(api.calls).toContain('POST /v1/coach/client-invitations/i1/simulate-accept')
  })

  headTest('changes the coaching services of a client', async ({ page, api }) => {
    await openClients(page)
    const aisha = page.getByRole('article').filter({ hasText: 'Aisha Khan' })
    await aisha.getByRole('button', { name: 'More for Aisha' }).click()
    await page.getByRole('menuitem', { name: /Coaching services/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Coaching services' })
    const save = dialog.getByRole('button', { name: 'Save' })
    await expect(dialog.getByRole('switch', { name: 'Training' })).toBeChecked()
    await expect(save).toBeDisabled()
    await dialog.getByRole('switch', { name: 'Client freedom' }).click()
    await expect(save).toBeEnabled()
    await save.click()
    await expect(page.getByText('Services updated for Aisha Khan')).toBeVisible()
    expect(api.calls).toContain('PATCH /v1/coach/clients/c1/services')

    await aisha.getByRole('button', { name: 'More for Aisha' }).click()
    await page.getByRole('menuitem', { name: /Coaching services/ }).click()
    await expect(page.getByRole('dialog', { name: 'Coaching services' }).getByRole('switch', { name: 'Client freedom' })).toBeChecked()
  })
})

coachTest.describe('a coach (not the head coach)', () => {
  coachTest('has no coach filter, no coach choice when adding, and no move item', async ({ page }) => {
    await openClients(page)
    await expect(cards(page).first()).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Filters' }).getByText('COACH', { exact: true })).toHaveCount(0)

    await page.getByRole('button', { name: /add client/i }).click()
    await expect(page.getByRole('dialog', { name: 'Add client' }).getByRole('combobox', { name: 'Coach' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await firstCard(page).getByRole('button', { name: /^More for / }).click()
    await expect(page.getByRole('menuitem', { name: /Open calendar/ })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /Move to another coach/ })).toHaveCount(0)
  })
})

headTest.describe('accessibility in the browser (WCAG 2.2 AA, axe)', () => {
  for (const scheme of ['light', 'dark'] as const) {
    headTest(`the Clients page has no violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await openClients(page)
      await expect(cards(page)).toHaveCount(14)
      expect(await axeViolations(page)).toEqual([])
      await page.getByRole('button', { name: 'List' }).click()
      await expect(page.getByRole('region', { name: 'Clients table' })).toBeVisible()
      expect(await axeViolations(page)).toEqual([])
    })

    headTest(`the Invited view and the Add client dialog have no violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await openClients(page)
      await page.getByRole('radio', { name: /Invited/ }).check()
      await expect(page.getByRole('article').filter({ hasText: 'Pooja Verma' })).toBeVisible()
      expect(await axeViolations(page)).toEqual([])
      await page.getByRole('button', { name: /add client/i }).click()
      await expect(page.getByRole('dialog', { name: 'Add client' })).toBeVisible()
      expect(await axeViolations(page)).toEqual([])
    })
  }
})
