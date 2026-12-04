import { expect, test as base } from '@playwright/test'

import type { FakeApi } from './fake-api'
import { openAs } from './session'

// (Playwright names the second argument `use`; it is called `provide` here because React's lint rule mistakes `use(...)` for a hook.)
// `test` gives each test a signed-in head coach and the stand-in API (`api`), and fails the test when the
// app made a call the stand-in did not expect. `coachTest` is the same for a plain coach.
export { expect }

export const test = base.extend<{ api: FakeApi }>({
  // auto: the sign-in and the stand-in API are set up for every test, whether or not it names `api`
  api: [
    async ({ page }, provide) => {
      const api = await openAs(page, { role: 'head_coach' })
      await provide(api)
      expect(api.unhandled, 'calls the stand-in API had no answer for').toEqual([])
    },
    { auto: true },
  ],
})

export const coachTest = base.extend<{ api: FakeApi }>({
  // auto: the sign-in and the stand-in API are set up for every test, whether or not it names `api`
  api: [
    async ({ page }, provide) => {
      const api = await openAs(page, { role: 'coach' })
      await provide(api)
      expect(api.unhandled, 'calls the stand-in API had no answer for').toEqual([])
    },
    { auto: true },
  ],
})

/** The FitSphere admin (CW-ADR-052), with the stand-in API. */
export const adminTest = base.extend<{ api: FakeApi }>({
  // auto: the sign-in and the stand-in API are set up for every test, whether or not it names `api`
  api: [
    async ({ page }, provide) => {
      const api = await openAs(page, { admin: true })
      await provide(api)
      expect(api.unhandled, 'calls the stand-in API had no answer for').toEqual([])
    },
    { auto: true },
  ],
})
