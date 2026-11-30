import { vi } from 'vitest'

import type { AuthService, Session } from '@/features/auth/auth-service'

/** A stand-in for the Supabase sign-in service. Each method is a spy tests can inspect or fail. */
export function createFakeAuth(initial: Session | null = null) {
  let session = initial
  const listeners = new Set<(s: Session | null) => void>()
  const emit = () => listeners.forEach((listener) => listener(session))
  const signedInAs = (accessToken: string, email: string) => {
    session = { accessToken, email }
    emit()
    return Promise.resolve()
  }

  const service = {
    getSession: vi.fn(() => Promise.resolve(session)),
    onChange: vi.fn((listener: (s: Session | null) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }),
    signUp: vi.fn(() => Promise.resolve()),
    resendSignupEmail: vi.fn(() => Promise.resolve()),
    // Opening an emailed link swaps its one-time code for a session.
    completeLink: vi.fn(() => signedInAs('token-after-link', 'linked@example.test')),
    signIn: vi.fn((email: string) => signedInAs('token-after-login', email)),
    requestPasswordReset: vi.fn(() => Promise.resolve()),
    changePassword: vi.fn(() => Promise.resolve()),
    confirmPassword: vi.fn(() => Promise.resolve()),
    setNewPassword: vi.fn(() => {
      session = null
      emit()
      return Promise.resolve()
    }),
    signOut: vi.fn(() => {
      session = null
      emit()
      return Promise.resolve()
    }),
  } satisfies AuthService

  return service
}
