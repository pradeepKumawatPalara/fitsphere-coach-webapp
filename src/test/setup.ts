/// <reference types="@testing-library/jest-dom/vitest" />
import * as jestDomMatchers from '@testing-library/jest-dom/matchers'
import { cleanup, configure } from '@testing-library/react'
import * as axeMatchers from 'vitest-axe/matchers'

import { forgetProgramFilters } from '@/features/programs/filters-memory'
import { server } from './server'

expect.extend(jestDomMatchers)
expect.extend(axeMatchers)

// Radix's overlays (modal, drawer, menu) use browser features jsdom does not have.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub
if (typeof Element.prototype.hasPointerCapture !== 'function') {
  Object.assign(Element.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
  })
}
if (typeof Element.prototype.scrollIntoView !== 'function')
  Object.assign(Element.prototype, { scrollIntoView: () => undefined })
if (typeof window.matchMedia !== 'function') {
  Object.assign(window, {
    matchMedia: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
}

// Public settings the app needs to start (the same four VITE_ names as .env.example).
beforeEach(() => {
  // the Programs page remembers its filters in memory; each test starts as after a reload
  forgetProgramFilters()
  vi.stubEnv('VITE_APP_ENV', 'development')
  vi.stubEnv('VITE_API_BASE_URL', 'https://coach-api.test')
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.test')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test')
})

// Any request a test did not expect fails the test, instead of reaching a real server.
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
  // Routes load lazily, so the first screen in a file can take 5 to 7 seconds on a cold start under
  // load. Stays below testTimeout (20 s); a passing wait returns at once, only a failing one waits.
  configure({ asyncUtilTimeout: 15_000 })
})
afterEach(() => {
  server.resetHandlers()
  cleanup()
  vi.unstubAllEnvs()
  document.documentElement.classList.remove('dark')
  try {
    localStorage.clear()
    sessionStorage.clear()
  } catch {
    // Storage is always there in jsdom; this only guards other environments.
  }
})
afterAll(() => server.close())
