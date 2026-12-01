import type { Page } from '@playwright/test'

import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// The program builder (Programs slice P3, spec section 6) in a real browser, against the stand-in API: build week 1,
// copy it to week 2, move and undo, and the same layout at every width. AC-BLD-01, 02, 05, 07, 10, 16.

const WIDTHS = [768, 1024, 1280, 1440] as const

async function buildWorkout(page: Page, day: string, name: string, search: string, pick: string) {
  await page
    .getByRole('region', { name: day, exact: true })
    .getByRole('button', { name: `Add to ${day}` })
    .click()
  await page.getByRole('menuitem', { name: 'Workout' }).click()
  const panel = page.getByRole('dialog', { name: 'New workout' })
  await panel.getByRole('textbox', { name: 'Workout name' }).fill(name)
  await panel.getByRole('button', { name: 'Exercise', exact: true }).click()
  await panel.getByRole('combobox').fill(search)
  await panel.getByRole('option', { name: new RegExp(pick) }).click()
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(panel).toBeHidden()
}

test.describe('the program builder', () => {
  test('builds week 1, copies it to week 2, and the card follows', async ({ page }) => {
    await page.goto('/programs/p1')
    await expect(page.getByRole('region', { name: 'Program builder' })).toBeVisible()
    await buildWorkout(page, 'Day 1', 'Upper A', 'gob', 'Goblet Squat')
    const card = page
      .getByRole('region', { name: 'Day 1', exact: true })
      .getByRole('article', { name: 'Upper A' })
    await expect(card).toContainText('Goblet Squat')
    await expect(card).toContainText('3 sets')

    await page
      .getByRole('region', { name: 'Day 3', exact: true })
      .getByRole('button', { name: 'Add to Day 3' })
      .click()
    await page.getByRole('menuitem', { name: 'Rest day' }).click()
    await page.getByRole('dialog', { name: 'Rest day · Day 3' }).getByRole('button', { name: 'Save' }).click()
    await expect(
      page.getByRole('region', { name: 'Day 3', exact: true }).getByRole('article', { name: 'Rest day' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Week 1 options' }).click()
    await page.getByRole('menuitem', { name: 'Copy week 1 to…' }).click()
    await page.getByRole('dialog', { name: 'Copy week 1' }).getByRole('button', { name: 'Copy week' }).click()
    // the new week opens, with the same items
    await expect(
      page.getByRole('group', { name: 'Weeks' }).getByRole('button', { name: /^Week 9\b/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      page.getByRole('region', { name: 'Day 1', exact: true }).getByRole('article', { name: 'Upper A' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Programs', exact: true }).first().click()
    await expect(page.getByRole('article').filter({ hasText: 'Hypertrophy Block A' })).toContainText('9 WK')
  })

  test('moves by keyboard to another day, and Undo brings back a deleted workout', async ({ page }) => {
    await page.goto('/programs/p1')
    await buildWorkout(page, 'Day 2', 'Lower A', 'back', 'Back Squat')
    const lower = page.getByRole('article', { name: 'Lower A' })
    await lower.getByRole('button', { name: 'Move Lower A to another day' }).focus()
    await page.keyboard.press('Enter')
    const move = page.getByRole('dialog', { name: 'Move Lower A' })
    await move.getByRole('combobox', { name: 'Day' }).selectOption('5')
    await move.getByRole('button', { name: 'Move' }).click()
    await expect(
      page.getByRole('region', { name: 'Day 5', exact: true }).getByRole('article', { name: 'Lower A' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Delete Lower A' }).click()
    await expect(page.getByRole('article', { name: 'Lower A' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(
      page.getByRole('region', { name: 'Day 5', exact: true }).getByRole('article', { name: 'Lower A' }),
    ).toBeVisible()
  })

  test('has no accessibility violations, with items and with the editor open', async ({ page }) => {
    await page.goto('/programs/p1')
    await buildWorkout(page, 'Day 1', 'Upper A', 'gob', 'Goblet Squat')
    expect(await axeViolations(page)).toEqual([])
    await page.getByRole('button', { name: 'Edit Upper A' }).click()
    await expect(page.getByRole('dialog', { name: 'Edit Upper A' })).toBeVisible()
    expect(await axeViolations(page)).toEqual([])
  })
})

for (const width of WIDTHS) {
  test.describe(`the builder at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } })

    test('keeps seven day columns; only the board scrolls sideways (AC-BLD-16)', async ({ page }) => {
      await page.goto('/programs/p1')
      await expect(page.getByRole('region', { name: 'Day 7', exact: true })).toBeAttached()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0)
      const tops = await page
        .getByRole('region', { name: /^Day [1-7]$/ })
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
      expect(new Set(tops).size, 'all seven days sit in one row').toBe(1)
      await page.screenshot({ path: `test-results/screenshots/builder-${width}.png`, fullPage: true })
    })
  })
}
