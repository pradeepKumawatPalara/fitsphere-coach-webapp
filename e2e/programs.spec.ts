import type { Page } from '@playwright/test'

import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// The Programs page (D08.3, spec docs/specs/D08-programs.md) in a real browser, against the stand-in API (see
// playwright.config.ts): create a program, filter, archive and undo, and the same design at every width.
// AC-PRG-01, 05, 14, 18, 20.

const WIDTHS = [768, 1024, 1280, 1440] as const

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
}

test.describe('the Programs page', () => {
  test('creates a Standard program and opens it (AC-PRG-01)', async ({ page, api }) => {
    await page.goto('/programs')
    await expect(page.getByRole('article')).toHaveCount(3)
    await page.getByRole('button', { name: 'Add program' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Add program' })
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Hotel gym week')
    await dialog.getByRole('textbox', { name: 'Description' }).fill('Dumbbells and bodyweight only.')
    await dialog.getByText('All', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Create and add workouts' }).click()
    await expect(page.getByRole('heading', { name: 'Hotel gym week' })).toBeVisible()
    await expect(page).toHaveURL(/\/programs\/p\d+$/)
    await expect(page.getByText('1 week · No workouts yet')).toBeVisible()
    expect(api.calls.some((c) => c.startsWith('POST /v1/coach/programs'))).toBe(true)

    await page.getByRole('button', { name: 'Programs', exact: true }).first().click()
    await expect(page.getByRole('article').first()).toContainText('Hotel gym week')
  })

  test('filters by search, type and level, and keeps them in the address (AC-PRG-05, 18)', async ({
    page,
  }) => {
    await page.goto('/programs')
    await expect(page.getByRole('article')).toHaveCount(3)
    await page.keyboard.press('/')
    await expect(page.getByRole('textbox', { name: 'Search programs' })).toBeFocused()
    await page.keyboard.type('daily')
    await expect(page.getByRole('article')).toHaveCount(1)
    await expect(page.getByRole('article')).toContainText('Iron Gym WOD')
    await page.getByRole('textbox', { name: 'Search programs' }).fill('')
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: /^Live/ }).click()
    await expect(page.getByRole('article')).toHaveCount(1)
    await page.getByRole('group', { name: 'Type' }).getByRole('button', { name: /^All/ }).click()
    await page.getByRole('combobox', { name: 'Level' }).selectOption('beginner')
    // "All levels" programs show under every level
    await expect(page.getByRole('article')).toHaveCount(2)
    await expect(page).toHaveURL(/level=beginner/)
    await page.reload()
    await expect(page.getByRole('combobox', { name: 'Level' })).toHaveValue('beginner')
    await expect(page.getByRole('article')).toHaveCount(2)
  })

  test('archives a program and Undo brings it back (AC-PRG-14)', async ({ page, api }) => {
    await page.goto('/programs')
    await page.getByRole('button', { name: 'More for Hypertrophy Block A' }).click()
    await page.getByRole('menuitem', { name: 'Archive' }).click()
    await page
      .getByRole('dialog', { name: 'Archive Hypertrophy Block A?' })
      .getByRole('button', { name: 'Archive program' })
      .click()
    await expect(page.getByRole('article')).toHaveCount(2)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('article')).toHaveCount(3)
    expect(api.calls.filter((c) => /\/programs\/p1\/(archive|restore)$/.test(c))).toEqual([
      'POST /v1/coach/programs/p1/archive',
      'POST /v1/coach/programs/p1/restore',
    ])
  })

  test('has no accessibility violations on the page or the Add program dialog', async ({ page }) => {
    await page.goto('/programs')
    await expect(page.getByRole('article')).toHaveCount(3)
    expect(await axeViolations(page)).toEqual([])
    await page.getByRole('button', { name: 'Add program' }).first().click()
    await expect(page.getByRole('dialog', { name: 'Add program' })).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
  })
})

for (const width of WIDTHS) {
  test.describe(`Programs at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('keeps the same design (AC-PRG-20)', async ({ page }) => {
      await page.goto('/programs')
      await expect(page.getByRole('article')).toHaveCount(3)
      await noSidewaysScroll(page)
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Programs' })).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Search programs' })).toBeVisible()
      await expect(page.getByRole('group', { name: 'Type' })).toBeVisible()
      await expect(page.getByRole('combobox', { name: 'Level' })).toBeVisible()
      await expect(page.getByRole('switch', { name: 'Show FitSphere templates' })).toBeVisible()
      // at least two cards side by side at every width
      const boxes = await page
        .getByRole('article')
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
      expect(boxes[0]).toBe(boxes[1])
      await page.screenshot({ path: `test-results/screenshots/programs-${width}.png`, fullPage: true })
    })
  })
}
