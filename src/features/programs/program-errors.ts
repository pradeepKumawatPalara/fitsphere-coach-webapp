import { ApiRequestError } from '@/lib/api'

// What to tell the coach when a programs call fails. The API's messages are fixed text; these say the same in
// the words of the screen.

const MESSAGES: Record<string, string> = {
  FORBIDDEN: 'You can only change programs you created.',
  TEMPLATE_READ_ONLY: 'FitSphere templates cannot be changed. Use a copy instead.',
  TYPE_LOCKED: 'The type of a program cannot change after it is created.',
  PROGRAM_ARCHIVED: 'This program is archived. Restore it first.',
  NOT_FOUND: 'This program is no longer available.',
  RATE_LIMITED: 'Too many changes in a minute. Wait a moment and try again.',
}

export function programFailureText(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError ? (MESSAGES[error.code] ?? fallback) : fallback
}
