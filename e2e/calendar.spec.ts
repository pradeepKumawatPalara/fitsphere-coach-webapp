import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// The client calendar (task D06.1, board "02a · Client calendar | 2") in a real browser. "Today" is Fri 27 Nov 2026.
// The design stays the same at every size (CLAUDE.md "Responsive design"): the calendar keeps its seven columns,
// and when the screen is narrower it scrolls inside its own card, never the page.
const WIDTHS = [768, 1024, 1280, 1440] as const

for (const width of WIDTHS) {
  test.describe(`at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('the calendar keeps its design and scrolls sideways only inside its card', async ({ page, api }) => {
      await page.goto('/clients/c1/calendar')
      const calendar = page.getByRole('region', { name: /^Training calendar/ })
      await expect(calendar).toBeVisible()
      await expect(page.getByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeVisible()

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)

      // seven day columns in this week, in one row, in order
      const days = page.getByRole('region', { name: 'Week of 23 – 29 Nov' }).getByRole('group')
      await expect(days).toHaveCount(7)
      const boxes = await days.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
      expect(new Set(boxes.map(Math.round)).size, 'the seven days sit in one row').toBe(1)

      await calendar.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `test-results/screenshots/calendar-${width}.png`, fullPage: false })
      expect(api.unhandled).toEqual([])
    })
  })
}

test('shows the weeks, jumps with the arrows and Today, and has no accessibility violations', async ({ page, api }) => {
  await page.goto('/clients/c1/calendar')
  const range = page.locator('b[aria-live]')
  await expect(range).toHaveText('23 – 29 Nov')

  const friday = page.getByRole('group', { name: 'FRI 27 Nov' })
  await expect(friday.getByText('TODAY', { exact: true })).toBeVisible()
  await expect(friday.getByText('Due today', { exact: true })).toBeVisible()
  await expect(friday.getByText('4 × 8 @ 60 kg')).toBeVisible()
  await expect(page.getByRole('group', { name: 'MON 23 Nov' }).getByText('Done')).toBeVisible()

  await page.getByRole('button', { name: 'Next week' }).click()
  await expect(range).toHaveText('30 Nov – 6 Dec')
  await page.getByRole('button', { name: 'Previous week' }).click()
  await page.getByRole('button', { name: 'Previous week' }).click()
  await expect(range).toHaveText('16 – 22 Nov')
  await page.getByRole('button', { name: 'Today' }).click()
  await expect(range).toHaveText('23 – 29 Nov')

  const found = await axeViolations(page)
  expect(found, found.join('\n')).toEqual([])
  expect(api.unhandled).toEqual([])
})

test('loads earlier weeks when scrolling up and upcoming weeks when scrolling down, without jumping', async ({ page, api }) => {
  await page.goto('/clients/c1/calendar')
  const calendar = page.getByRole('region', { name: /^Training calendar/ })
  const weeks = page.getByRole('region', { name: /^Week of / })
  await expect(weeks).toHaveCount(5)
  await expect(page.getByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeVisible()
  await page.waitForTimeout(800) // the first moments after opening are not "scrolling to an edge"

  // up: two earlier weeks arrive above, and the week that was at the top stays exactly where it was
  const topWeek = page.getByRole('region', { name: 'Week of 9 – 15 Nov' })
  const top = () => topWeek.evaluate((el) => el.getBoundingClientRect().top)
  await calendar.evaluate((el) => el.scrollTo({ top: 0 }))
  const before = await top()
  await expect(weeks).toHaveCount(7)
  await expect(page.getByRole('region', { name: 'Week of 26 Oct – 1 Nov' })).toBeAttached()
  await expect.poll(async () => Math.abs((await top()) - before), { message: 'the screen jumped when weeks were added above' }).toBeLessThan(5)

  // down: two upcoming weeks arrive
  await calendar.evaluate((el) => el.scrollTo({ top: el.scrollHeight }))
  await expect(weeks).toHaveCount(9)
  await expect(page.getByRole('region', { name: 'Week of 21 – 27 Dec' })).toBeAttached()
  expect(api.unhandled).toEqual([])
})
