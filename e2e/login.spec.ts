import { expect, test } from '@playwright/test'

import { FakeApi } from './support/fake-api'
import { stubSupabase } from './support/session'

// Key flow: log in (CLAUDE.md). The sign-in service and the API are stand-ins (see playwright.config.ts).
test.describe('log in', () => {
  test('a signed-out visitor is sent to log in, and a correct password opens the dashboard', async ({ page }) => {
    const api = new FakeApi()
    await api.attach(page)
    const supabase = await stubSupabase(page, { signIn: 'ok' })

    await page.goto('/clients')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()

    await page.getByLabel('Email').fill('head@example.test')
    await page.getByLabel('Password', { exact: true }).fill('a-long-test-password')
    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page).toHaveURL(/\/dashboard$/)
    await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible()
    expect(supabase.some((c) => c.startsWith('POST /auth/v1/token?grant_type=password'))).toBe(true)
    expect(api.unhandled).toEqual([])
  })

  test('a wrong password shows one clear message and stays on the log-in page', async ({ page }) => {
    await new FakeApi().attach(page)
    await stubSupabase(page, { signIn: 'wrong' })

    await page.goto('/login')
    await page.getByLabel('Email').fill('head@example.test')
    await page.getByLabel('Password', { exact: true }).fill('not-the-password')
    await page.getByRole('button', { name: 'Sign in' }).click()

    await expect(page.getByText('That email and password do not match. Check them and try again.')).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
  })

  test('the password can be shown and hidden, and the form is usable by keyboard alone', async ({ page }) => {
    await new FakeApi().attach(page)
    await stubSupabase(page)
    await page.goto('/login')

    const password = page.getByLabel('Password', { exact: true })
    await expect(password).toHaveAttribute('type', 'password')
    await page.getByRole('button', { name: 'Show password' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: 'Hide password' }).click()
    await expect(password).toHaveAttribute('type', 'password')

    await page.getByLabel('Email').focus()
    await page.keyboard.type('head@example.test')
    await page.keyboard.press('Tab')
    // the "Forgot password?" link sits above the field, so it comes first in the tab order
    await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(password).toBeFocused()
    await page.keyboard.type('a-long-test-password')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/dashboard$/)
  })
})
