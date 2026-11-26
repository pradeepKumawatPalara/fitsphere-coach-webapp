import { z } from 'zod'

// Public build-time config only (VITE_ values are readable in the browser).
// Never add a secret here: see docs/adr/CW-ADR-004 and CW-ADR-027.
const envSchema = z.object({
  VITE_APP_ENV: z.enum(['development', 'staging', 'production']),
  VITE_API_BASE_URL: z.url(),
  VITE_SUPABASE_URL: z.url(),
  VITE_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
})

export type Env = z.infer<typeof envSchema>

export function parseEnv(raw: Record<string, unknown>) {
  return envSchema.safeParse(raw)
}

export function loadEnv(): Env {
  const result = parseEnv(import.meta.env)
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))]
    throw new Error(`Missing or invalid settings in .env: ${names.join(', ')}`)
  }
  return result.data
}
