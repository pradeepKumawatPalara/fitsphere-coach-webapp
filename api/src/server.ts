import pg from 'pg'
import { buildApp } from './app.ts'
import { createAuth } from './auth.ts'
import { loadConfig } from './config.ts'
import { createPgDb } from './db.ts'
import { createResendSender } from './email.ts'
import { createS3Storage } from './storage.ts'

const config = loadConfig(process.env)
const local = /localhost|127\.0\.0\.1/.test(config.COACH_DATABASE_URL)
const pool = new pg.Pool({
  connectionString: config.COACH_DATABASE_URL,
  max: 10,
  ssl: local ? false : { rejectUnauthorized: false },
})

const email =
  config.RESEND_API_KEY && config.EMAIL_FROM ? createResendSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM }) : null

const storage =
  config.STORAGE_S3_ENDPOINT && config.STORAGE_BUCKET && config.STORAGE_S3_ACCESS_KEY_ID && config.STORAGE_S3_SECRET_ACCESS_KEY
    ? createS3Storage({
        endpoint: config.STORAGE_S3_ENDPOINT,
        region: config.STORAGE_S3_REGION,
        bucket: config.STORAGE_BUCKET,
        accessKeyId: config.STORAGE_S3_ACCESS_KEY_ID,
        secretAccessKey: config.STORAGE_S3_SECRET_ACCESS_KEY,
      })
    : null

const app = await buildApp({
  auth: createAuth({ supabaseUrl: config.SUPABASE_URL }),
  db: createPgDb(pool),
  config: {
    corsOrigin: config.CORS_ORIGIN,
    clientApiUrl: config.CLIENT_API_URL,
    logLevel: config.LOG_LEVEL,
    ...(config.CLIENT_INVITE_URL ? { clientInviteUrl: config.CLIENT_INVITE_URL } : {}),
    allowSimulatedAccept: config.ALLOW_SIMULATED_ACCEPT === 'true',
  },
  email,
  storage,
})

await app.listen({ port: config.PORT, host: '0.0.0.0' })
