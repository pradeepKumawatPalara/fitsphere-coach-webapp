import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'

const required = {
  COACH_DATABASE_URL: 'postgresql://coach_api.x:pw@host:5432/postgres',
  SUPABASE_URL: 'https://project.supabase.co',
  CLIENT_API_URL: 'https://client-api.example.test',
  CORS_ORIGIN: 'http://localhost:5173',
}

describe('loadConfig', () => {
  it('accepts the required settings and defaults the rest', () => {
    const config = loadConfig(required)
    expect(config.PORT).toBe(3100)
    expect(config.LOG_LEVEL).toBe('info')
    expect(config.RESEND_API_KEY).toBeUndefined()
    expect(config.STORAGE_S3_REGION).toBe('auto')
  })

  it('treats the blank optional lines of .env.example as not set', () => {
    const config = loadConfig({ ...required, RESEND_API_KEY: '', EMAIL_FROM: '', STORAGE_S3_ENDPOINT: '', STORAGE_BUCKET: '', STORAGE_S3_REGION: '', PORT: '3100' })
    expect(config.RESEND_API_KEY).toBeUndefined()
    expect(config.EMAIL_FROM).toBeUndefined()
    expect(config.STORAGE_S3_ENDPOINT).toBeUndefined()
    expect(config.STORAGE_S3_REGION).toBe('auto')
  })

  it('keeps optional settings that are filled in', () => {
    const config = loadConfig({ ...required, RESEND_API_KEY: 're_test', EMAIL_FROM: 'FitSphere <a@b.test>' })
    expect(config.RESEND_API_KEY).toBe('re_test')
    expect(config.EMAIL_FROM).toBe('FitSphere <a@b.test>')
  })

  it('refuses to start with the simulated client accept on in production (AC-CIV-12)', () => {
    expect(loadConfig({ ...required, ALLOW_SIMULATED_ACCEPT: 'true', NODE_ENV: 'development' }).ALLOW_SIMULATED_ACCEPT).toBe('true')
    expect(loadConfig({ ...required, NODE_ENV: 'production' }).ALLOW_SIMULATED_ACCEPT).toBe('false')
    expect(loadConfig({ ...required, ALLOW_SIMULATED_ACCEPT: '' }).ALLOW_SIMULATED_ACCEPT).toBe('false')
    expect(() => loadConfig({ ...required, ALLOW_SIMULATED_ACCEPT: 'true', NODE_ENV: 'production' })).toThrow('ALLOW_SIMULATED_ACCEPT')
  })

  it('names the missing or invalid settings, never their values', () => {
    let message = ''
    try {
      loadConfig({ ...required, COACH_DATABASE_URL: '', SUPABASE_URL: 'not-a-url-secret-value' })
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain('COACH_DATABASE_URL')
    expect(message).toContain('SUPABASE_URL')
    expect(message).not.toContain('not-a-url-secret-value')
  })
})
