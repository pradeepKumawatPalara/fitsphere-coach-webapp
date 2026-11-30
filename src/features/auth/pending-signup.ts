// Remembers, for this browser tab only, that the person ticked "I am 18 or older" while signing up,
// so the confirmation can be sent once their email is verified. It holds a yes/no and nothing else.
const KEY = 'fs-signup-age-confirmed'

export function rememberAgeConfirmed(): void {
  try {
    sessionStorage.setItem(KEY, 'yes')
  } catch {
    // Storage can be blocked: the person is then asked again after verifying.
  }
}

export function ageWasConfirmed(): boolean {
  try {
    return sessionStorage.getItem(KEY) === 'yes'
  } catch {
    return false
  }
}

export function forgetAgeConfirmed(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing to clear.
  }
}
