// A shared test setup: the coach API on an in-memory Postgres (PGlite) with the real migrations, a
// made-up signing key, and fakes for email and storage. It connects as the restricted role
// coach_api, so row level security applies exactly as in production.
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import type { FastifyInstance } from 'fastify'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'
import { buildApp } from '../src/app.ts'
import { createAuth } from '../src/auth.ts'
import type { Db, Queryable } from '../src/db.ts'
import type { Email, EmailSender } from '../src/email.ts'
import type { ObjectStorage } from '../src/storage.ts'

const SUPABASE_URL = 'https://project.supabase.test'
const ISSUER = `${SUPABASE_URL}/auth/v1`
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

export const WEB_ORIGIN = 'https://coach.example.test'

export type Reply = { statusCode: number; json<T = unknown>(): T }

export function only<T>(rows: T[]): T {
  const row = rows[0]
  if (row === undefined) throw new Error('expected a row')
  return row
}

export type Harness = Awaited<ReturnType<typeof createHarness>>

export async function createHarness(options: { email?: EmailSender | null; storage?: ObjectStorage | null; clientInviteUrl?: string; allowSimulatedAccept?: boolean; installDevSql?: boolean; now?: Date; logStream?: NodeJS.WritableStream } = {}) {
  const pglite = new PGlite({ extensions: { btree_gist } })
  await pglite.exec(await readFile(join(root, 'test', 'app-stub.sql'), 'utf8'))
  for (const file of (await readdir(join(root, 'migrations'))).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) {
    await pglite.exec(await readFile(join(root, 'migrations', file), 'utf8'))
  }

  // The dev-only fake-account function is not a migration: only a test that asks for it gets it.
  if (options.installDevSql) await pglite.exec(await readFile(join(root, 'dev', 'simulated-accept.sql'), 'utf8'))

  const pair = await generateKeyPair('ES256')
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' }

  // PGlite has one connection, so transactions are queued one at a time.
  let queue: Promise<unknown> = Promise.resolve()
  const queryable: Queryable = {
    query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await pglite.query(sql, params)).rows as R[] }),
  }
  const db: Db = {
    run<T>(work: (q: Queryable) => Promise<T>, gymId?: string, userId?: string): Promise<T> {
      const job = queue.then(async () => {
        await pglite.exec('begin')
        try {
          await pglite.exec('set local role coach_api')
          if (gymId) await pglite.query("select set_config('coach.gym_id', $1, true)", [gymId])
          if (userId) await pglite.query("select set_config('coach.user_id', $1, true)", [userId])
          const result = await work(queryable)
          await pglite.exec('commit')
          return result
        } catch (error) {
          await pglite.exec('rollback')
          throw error
        }
      })
      queue = job.catch(() => undefined)
      return job
    },
  }

  const app: FastifyInstance = await buildApp({
    auth: createAuth({ supabaseUrl: SUPABASE_URL, keySet: createLocalJWKSet({ keys: [publicJwk] }) }),
    db,
    config: { corsOrigin: WEB_ORIGIN, clientApiUrl: 'https://client-api.test', logLevel: options.logStream ? 'info' : 'silent', ...(options.clientInviteUrl ? { clientInviteUrl: options.clientInviteUrl } : {}), ...(options.allowSimulatedAccept ? { allowSimulatedAccept: true } : {}) },
    ...(options.now ? { now: () => options.now as Date } : {}),
    ...(options.logStream ? { logStream: options.logStream } : {}),
    email: options.email ?? null,
    storage: options.storage ?? null,
  })

  const tokenFor = (subject: string) =>
    new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject(subject)
      .setIssuer(ISSUER)
      .setAudience('authenticated')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(pair.privateKey)

  const headers = (token?: string) => (token ? { authorization: `Bearer ${token}` } : {})
  let adminSeed: Promise<{ userId: string; token: string }> | undefined

  return {
    app,
    pglite,
    tokenFor,
    only,
    async seedUser(subject: string, email: string) {
      return only((await pglite.query<{ id: string }>('insert into app.users (auth_subject, email) values ($1, $2) returning id', [subject, email])).rows).id
    },
    /** The FitSphere platform admin (CW-ADR-052), made once per harness. Returns their token and id. */
    async seedAdmin() {
      if (!adminSeed) {
        adminSeed = (async () => {
          const userId = await this.seedUser('s-platform-admin', 'admin@fitsphere.test')
          await pglite.query("insert into coach.platform_admins (email, note) values ('admin@fitsphere.test', 'test admin')")
          return { userId, token: await tokenFor('s-platform-admin') }
        })()
      }
      return adminSeed
    },
    /**
     * A person with an account and a gym they head, made the only way a gym is made now (CW-ADR-052):
     * the admin onboards the gym and invites them, and they accept. Returns their token and ids.
     */
    async seedHeadCoach(subject: string, email: string, gymName = 'Iron Gym') {
      const admin = await this.seedAdmin()
      const userId = await this.seedUser(subject, email)
      const token = await tokenFor(subject)
      const onboarded = await app.inject({
        method: 'POST',
        url: '/v1/coach/admin/gyms',
        payload: {
          requestKey: randomUUID(),
          gym: { name: gymName, phone: '+91 98200 11223', area: 'Andheri West', city: 'Mumbai', state: 'Maharashtra', pinCode: '400053' },
          headCoach: { firstName: 'Head', lastName: 'Coach', email },
        },
        headers: headers(admin.token),
      })
      if (onboarded.statusCode !== 201) throw new Error(`onboarding failed: ${onboarded.statusCode} ${onboarded.body}`)
      const { gym, inviteLink } = onboarded.json<{ gym: { id: string }; inviteLink: string }>()
      const inviteToken = new URL(inviteLink).searchParams.get('token')
      const accepted = await app.inject({ method: 'POST', url: '/v1/coach/invitations/accept', payload: { token: inviteToken }, headers: headers(token) })
      if (accepted.statusCode !== 200) throw new Error(`accept failed: ${accepted.statusCode} ${accepted.body}`)
      // The invitation's placeholder name is not the person's own: leave them with no name set, as before.
      await pglite.query('delete from coach.member_profiles where user_id = $1', [userId])
      return { userId, token, gymId: gym.id }
    },
    count: async (sql: string, params: unknown[] = []) => only((await pglite.query<{ n: number }>(sql, params)).rows).n,
    get: (url: string, token?: string) => app.inject({ method: 'GET', url, headers: headers(token) }),
    post: (url: string, payload: object, token?: string) => app.inject({ method: 'POST', url, payload, headers: headers(token) }),
    patch: (url: string, payload: object, token?: string) => app.inject({ method: 'PATCH', url, payload, headers: headers(token) }),
    del: (url: string, token?: string) => app.inject({ method: 'DELETE', url, headers: headers(token) }),
    errorCode: (res: Reply) => res.json<{ error: { code: string } }>().error.code,
    async close() {
      await app.close()
      await pglite.close()
    },
  }
}

/** An email sender that records what it was asked to send. */
export function recordingEmail(options: { failWith?: boolean } = {}) {
  const sent: Email[] = []
  const sender: EmailSender = {
    send(email) {
      if (options.failWith) return Promise.reject(new Error('provider down'))
      sent.push(email)
      return Promise.resolve()
    },
  }
  return { sender, sent }
}

/** The most recent email a recording sender holds. */
export function lastEmail(sent: Email[]): Email {
  const email = sent.at(-1)
  if (!email) throw new Error('no email was sent')
  return email
}

/** The token in the accept link of an invitation email. */
export function tokenFromEmail(email: Email): string {
  const match = /accept-invite\?token=([A-Za-z0-9_-]+)/.exec(email.text)
  if (!match?.[1]) throw new Error('no link in email')
  return match[1]
}
