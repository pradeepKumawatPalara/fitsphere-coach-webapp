import { parseEnv } from '@/lib/env'

const valid = {
  VITE_APP_ENV: 'development',
  VITE_API_BASE_URL: 'https://api.example.com/v1',
  VITE_SUPABASE_URL: 'https://abc.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}

describe('parseEnv', () => {
  it('accepts a complete set of public settings', () => {
    expect(parseEnv(valid).success).toBe(true)
  })

  it('rejects a missing API URL', () => {
    const rest: Record<string, string> = { ...valid }
    delete rest.VITE_API_BASE_URL
    expect(parseEnv(rest).success).toBe(false)
  })

  it('rejects an unknown environment name', () => {
    expect(parseEnv({ ...valid, VITE_APP_ENV: 'prod' }).success).toBe(false)
  })
})
