import { axeViolations } from './support/axe'
import { adminTest as test, expect } from './support/test'

// The FitSphere admin's Gyms page (CW-ADR-052), in a real browser: only Gyms in the menu, onboarding a gym with
// its head coach invitation link, the status filter, and the gym summary in the folded split view. The API is a
// stand-in (see playwright.config.ts); the real rules are tested in api/test/admin-gyms.test.ts.
test.describe('the admin Gyms page', () => {
  test('the admin lands on Gyms and sees no coach pages', async ({ page }) => {
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { name: /^Good (morning|afternoon|evening)/, level: 1 })).toBeVisible()
    const nav = page.getByRole('complementary', { name: 'Sidebar' }).getByRole('navigation', { name: 'Main' })
    await expect(nav.getByRole('link', { name: /^Gyms/ })).toBeVisible()
    await expect(nav.getByRole('link', { name: /Clients|Programs|Coaches/ })).toHaveCount(0)
    expect(await axeViolations(page)).toEqual([])
  })

  test('onboards a gym with its head coach and hands over the link', async ({ page, api }) => {
    await page.goto('/gyms')
    await page.getByRole('button', { name: 'Onboard gym' }).click()
    const dialog = page.getByRole('dialog', { name: 'Onboard gym' })
    await dialog.getByLabel(/^Gym name/).fill('Pulse Fitness')
    await dialog.getByLabel(/^Gym phone/).fill('+91 98450 12345')
    await dialog.getByLabel(/^Area \/ locality/).fill('Koramangala')
    await dialog.getByLabel(/^City/).fill('Bengaluru')
    await dialog.getByLabel(/^PIN code/).fill('560034')
    await dialog.getByLabel(/^State/).selectOption('Karnataka')
    await dialog.getByLabel(/^First name/).fill('Neha')
    await dialog.getByLabel(/^Last name/).fill('Rao')
    await dialog.getByLabel(/^Email \*/).fill('neha@pulse.test')
    await dialog.getByRole('button', { name: 'Save and invite' }).click()

    await expect(page.getByRole('heading', { name: 'Share this link with Neha Rao' })).toBeVisible()
    await expect(page.getByLabel('Invitation link for Neha Rao')).toHaveValue('http://localhost/accept-invite?token=e2e-g2')
    await page.getByRole('button', { name: 'Done' }).click()

    const table = page.getByRole('table', { name: 'Gyms' })
    await expect(table.getByRole('button', { name: /Pulse Fitness, open summary/ })).toBeVisible()
    await expect(table.getByText('Invite pending')).toBeVisible()
    expect(api.calls).toContain('POST /v1/coach/admin/gyms')
  })

  test('filters by status and opens a gym summary in the split view', async ({ page, api }) => {
    await page.goto('/gyms')
    await page.getByLabel('STATUS').selectOption('pending')
    await expect(page.getByText('No gyms match')).toBeVisible()
    expect(api.calls.some((c) => c.includes('status=pending'))).toBe(true)
    await page.getByRole('button', { name: 'Clear filters' }).click()

    await page.getByRole('button', { name: /Iron Gym, open summary/ }).click()
    const summary = page.getByRole('region', { name: 'Iron Gym summary' })
    await expect(summary.getByRole('heading', { name: 'Iron Gym' })).toBeVisible()
    await expect(summary.getByRole('list', { name: 'Coaches at Iron Gym' })).toContainText('Neha Kapoor')
    await expect(page).toHaveURL(/gym=g1/)
    expect(await axeViolations(page)).toEqual([])

    await page.getByRole('button', { name: 'Back to full gym list' }).click()
    await expect(page.getByRole('table', { name: 'Gyms' })).toBeVisible()
  })
})

// CLAUDE.md "Responsive design": the same design at 768 px and wider; the table scrolls inside its card; the split
// view stays side by side. Screenshots go to test-results/screenshots for a person to look at.
for (const width of [768, 1024, 1280, 1440] as const) {
  test.describe(`the Gyms page at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('keeps the same layout, table and split view', async ({ page }) => {
      await page.goto('/gyms')
      await expect(page.getByRole('table', { name: 'Gyms' })).toBeVisible()
      const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(await overflow(), 'the page scrolls sideways').toBeLessThanOrEqual(0)
      for (const label of ['STATUS', 'ONBOARDED', 'SORT BY']) await expect(page.getByLabel(label)).toBeVisible()
      await page.screenshot({ path: `test-results/screenshots/gyms-${width}.png`, fullPage: true })

      await page.getByRole('button', { name: /Iron Gym, open summary/ }).click()
      const summary = page.getByRole('region', { name: 'Iron Gym summary' })
      await expect(summary).toBeVisible()
      expect(await overflow(), 'the split view scrolls sideways').toBeLessThanOrEqual(0)
      const list = await page.getByRole('navigation', { name: 'Gyms' }).boundingBox()
      const right = await summary.boundingBox()
      if (!list || !right) throw new Error('split view has no box')
      expect(list.x + list.width, 'the folded list is beside the summary, not above it').toBeLessThanOrEqual(right.x + 1)
      await page.screenshot({ path: `test-results/screenshots/gyms-summary-${width}.png`, fullPage: true })
    })
  })
}
