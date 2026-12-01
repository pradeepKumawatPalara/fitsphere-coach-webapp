import { z } from 'zod'

// Settings come from the environment (api/.env locally, Secret Manager on Cloud Run).
// COACH_DATABASE_URL is the login of the restricted role coach_api, NOT the owner's DATABASE_URL
// that only the migration runner uses (CW-ADR-025): the owner bypasses row level security.
// A blank line in .env (as left by .env.example) means "not set", not an empty value.
const blankIsUnset = (value: unknown) => (value === '' ? undefined : value)
const optional = z.preprocess(blankIsUnset, z.string().min(1).optional())

const schema = z.object({
  COACH_DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  CLIENT_API_URL: z.url(),
  CORS_ORIGIN: z.string().min(1),
  NODE_ENV: z.preprocess(blankIsUnset, z.string().optional()),
  PORT: z.coerce.number().int().min(1).max(65535).default(3100),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Invitation email through Resend. Without both, no email is sent and the head coach is given
  // the invitation link to share instead.
  RESEND_API_KEY: optional,
  EMAIL_FROM: optional,
  // Where a client invitation link points (the client app's accept page). Not set until the owner decides
  // how clients accept (C-D7): the invitation is then created without a link.
  CLIENT_INVITE_URL: z.preprocess(blankIsUnset, z.url().optional()),
  // Development only: adds the "simulate accept" route (CW-ADR-030). The API will not start with it on in production.
  ALLOW_SIMULATED_ACCEPT: z.preprocess(blankIsUnset, z.enum(['true', 'false']).default('false')),
  // Coach profile photos in Cloudflare R2, through signed links (CW-ADR-027). Without all five,
  // photo upload answers "not set up" and everything else works.
  STORAGE_S3_ENDPOINT: optional,
  STORAGE_S3_REGION: z.preprocess(blankIsUnset, z.string().min(1).default('auto')),
  STORAGE_BUCKET: optional,
  STORAGE_S3_ACCESS_KEY_ID: optional,
  STORAGE_S3_SECRET_ACCESS_KEY: optional,
})

export type Config = z.infer<typeof schema>

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.safeParse(env)
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
    throw new Error(`Missing or invalid settings: ${names.join(', ')}`)
  }
  // The dev-only simulate accept must never be on in production (CW-ADR-030, AC-CIV-12).
  if (parsed.data.ALLOW_SIMULATED_ACCEPT === 'true' && parsed.data.NODE_ENV === 'production') {
    throw new Error('Missing or invalid settings: ALLOW_SIMULATED_ACCEPT')
  }
  return parsed.data
}
