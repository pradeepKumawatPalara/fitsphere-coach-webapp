import { axeViolations } from './support/axe'
import { expect, test } from './support/test'

// The Dashboard's "Today's to-do" in a real browser (D09.3 slice S1, demo step "add a task"): add a task for a
// client, select it and Mark as done, then delete one and Undo. The API is a stand-in (see playwright.config.ts).
test.describe("Today's to-do", () => {
  test('adds a task for a client, marks it done, and deletes one with Undo', async ({ page, api }) => {
    await page.goto('/dashboard')
    const card = page.getByRole('region', { name: "Today's to-do" })
    await expect(card.getByText('No tasks yet')).toBeVisible()

    await card.getByRole('button', { name: 'Add task' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add task' })
    await dialog.getByLabel('Task').fill("Swap Aisha's Mon–Wed sessions")
    await dialog.getByLabel('Client (optional)').fill('Aish')
    await dialog.getByRole('button', { name: 'Aisha Khan' }).click()
    await dialog.getByRole('button', { name: 'Add task' }).click()
    await expect(dialog).toHaveCount(0)

    const todo = card.getByRole('list', { name: 'Tasks to do' })
    await expect(todo.getByText("Swap Aisha's Mon–Wed sessions")).toBeVisible()
    await expect(todo.getByText('Aisha Khan')).toBeVisible()
    await expect(todo.getByText('Due today')).toBeVisible()
    expect(api.tasks.map((t) => t.text)).toEqual(["Swap Aisha's Mon–Wed sessions"])

    // ticking selects; Mark as done moves it
    await todo.getByRole('checkbox', { name: "Select Swap Aisha's Mon–Wed sessions" }).check()
    await expect(card.getByText('1 selected')).toBeVisible()
    expect(await axeViolations(page, '[aria-labelledby="todo-heading"]')).toEqual([])
    await card.getByRole('button', { name: 'Mark as done' }).click()
    await expect(card.getByText('No tasks yet')).toBeVisible()
    await card.getByRole('button', { name: /^Done\s*1$/ }).click()
    await expect(card.getByRole('list', { name: 'Tasks done' }).getByText("Swap Aisha's Mon–Wed sessions")).toBeVisible()

    // delete, then Undo
    await card.getByRole('button', { name: "More for task: Swap Aisha's Mon–Wed sessions" }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(card.getByText('Nothing done in the last 7 days')).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(card.getByRole('list', { name: 'Tasks done' }).getByText("Swap Aisha's Mon–Wed sessions")).toBeVisible()
  })
})
