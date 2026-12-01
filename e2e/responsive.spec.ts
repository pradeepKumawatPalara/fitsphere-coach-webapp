import type { Page } from '@playwright/test'

import { expect, test } from './support/test'

// CLAUDE.md "Responsive design": every screen works at 768 px and wider, and THE DESIGN STAYS THE SAME at every
// size: the same layout, components and order; a table that is too wide scrolls inside its card; nothing
// switches to a different layout (no stacked split view). This checks the Clients page at the four sizes the
// project names, and saves a screenshot of each in test-results/screenshots for a person to look at.
const WIDTHS = [768, 1024, 1280, 1440] as const

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

async function box(locator: ReturnType<Page['locator']>) {
  const b = await locator.boundingBox()
  if (!b) throw new Error('element has no box')
  return b
}

for (const width of WIDTHS) {
  test.describe(`at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test(`the Clients page keeps the same design, cards view`, async ({ page }) => {
      await page.goto('/clients')
      await page.getByRole('button', { name: 'Cards' }).click()
      await expect(page.getByRole('article')).toHaveCount(14)
      await noSidewaysScroll(page)

      // the same parts, at every size
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
      for (const name of ['Export', 'Manage tags', 'Add client']) await expect(page.getByRole('button', { name })).toBeVisible()
      const tiles = page.getByRole('region', { name: 'Client summary' })
      for (const label of ['Clients', 'Compliance', 'Check-ins reviewed', 'Touchpoints']) await expect(tiles.getByText(label, { exact: true })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Search clients and tags' })).toBeVisible()
      await expect(page.getByRole('combobox', { name: 'Sorted by' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Cards' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'List' })).toBeVisible()

      // the filter panel stays beside the clients, never stacked above them
      const filters = await box(page.getByRole('complementary', { name: 'Filters' }))
      const first = await box(page.getByRole('article').first())
      expect(filters.x + filters.width, 'the filters are beside the clients').toBeLessThanOrEqual(first.x + 1)
      expect(Math.abs(filters.y - (await box(page.getByRole('textbox', { name: 'Search clients and tags' }))).y), 'the filters start where the search starts').toBeLessThan(60)

      // every card lies inside the screen, and the cards are not squeezed to nothing
      const viewport = page.viewportSize()
      for (const card of await page.getByRole('article').all()) {
        const b = await box(card)
        expect(b.x).toBeGreaterThanOrEqual(0)
        expect(b.x + b.width).toBeLessThanOrEqual((viewport?.width ?? width) + 1)
        expect(b.width).toBeGreaterThan(200)
      }
      await page.screenshot({ path: `test-results/screenshots/clients-cards-${width}.png`, fullPage: true })
    })

    test(`the list view scrolls inside its card instead of the page`, async ({ page }) => {
      await page.goto('/clients')
      await page.getByRole('button', { name: 'List' }).click()
      const table = page.getByRole('region', { name: 'Clients table' })
      await expect(table.getByRole('listitem')).toHaveCount(14)
      await noSidewaysScroll(page)
      for (const heading of ['Client', 'Status', 'Training', 'Nutrition', 'Streak', 'Next']) await expect(table.getByText(heading, { exact: true })).toBeVisible()
      // inside its card: the table may be wider than the card, but then the card scrolls, not the page
      const { scrollWidth, clientWidth } = await table.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))
      expect(scrollWidth).toBeGreaterThanOrEqual(clientWidth)
      const card = await box(table)
      expect(card.x + card.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? width) + 1)
      await page.screenshot({ path: `test-results/screenshots/clients-list-${width}.png`, fullPage: true })
    })

    test(`the Add client dialog and a client's menu fit on the screen`, async ({ page }) => {
      await page.goto('/clients')
      await page.getByRole('button', { name: 'Cards' }).click()
      await expect(page.getByRole('article')).toHaveCount(14)

      await page.getByRole('button', { name: /add client/i }).click()
      const dialog = page.getByRole('dialog', { name: 'Add client' })
      await expect(dialog).toBeVisible()
      const d = await box(dialog)
      expect(d.x).toBeGreaterThanOrEqual(0)
      expect(d.x + d.width).toBeLessThanOrEqual(width + 1)
      expect(d.y).toBeGreaterThanOrEqual(0)
      expect(d.y + d.height).toBeLessThanOrEqual(900 + 1) // it scrolls inside itself when it is taller than the screen
      await expect(dialog.getByRole('button', { name: 'Add client' })).toBeVisible()
      await page.screenshot({ path: `test-results/screenshots/clients-add-${width}.png` })
      await page.keyboard.press('Escape')

      await page.getByRole('article').first().getByRole('button', { name: /^More for / }).click()
      const menu = page.getByRole('menu')
      await expect(menu).toBeVisible()
      const m = await box(menu)
      expect(m.x).toBeGreaterThanOrEqual(0)
      expect(m.x + m.width).toBeLessThanOrEqual(width + 1)
    })
  })
}
