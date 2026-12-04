// The coach API against an in-memory Postgres (PGlite) running the real migrations, with a made-up
// signing key and a fake client API. It connects as the restricted role coach_api, so row level
// security applies exactly as in production.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import type { FastifyInstance } from 'fastify'
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { createAuth } from '../src/auth.ts'
import type { Db, Queryable } from '../src/db.ts'

const SUPABASE_URL = 'https://project.supabase.test'
const ISSUER = `${SUPABASE_URL}/auth/v1`
const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

type Reply = { statusCode: number; json<T = unknown>(): T }
type ErrorBody = { error: { code: string } }
type TeamBody = { team: { id: string; name: string; role: string } | null }

let pglite: PGlite
let app: FastifyInstance
let privateKey: CryptoKey
let logText = ''
let clientApiReply: { status: number; body: unknown } | 'down' = { status: 201, body: {} }
let forwarded: { url: string; authorization: string | null; body: unknown } | null = null

const errorCode = (res: Reply) => res.json<ErrorBody>().error.code
const teamOf = (res: Reply) => res.json<TeamBody>().team
const coachesOf = (res: Reply) => res.json<{ coaches: unknown[] }>().coaches

/** The one row a query returns; fails the test if there is none. */
function only<T>(rows: T[]): T {
  const row = rows[0]
  if (row === undefined) throw new Error('expected a row')
  return row
}

// PGlite has one connection, so transactions are queued one at a time.
function pgliteDb(): Db {
  let queue: Promise<unknown> = Promise.resolve()
  const queryable: Queryable = {
    query: async <R>(sql: string, params?: unknown[]) => ({ rows: (await pglite.query(sql, params)).rows as R[] }),
  }
  return {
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
}

async function tokenFor(subject: string, options: { expiresIn?: string } = {}) {
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject(subject)
    .setIssuer(ISSUER)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '10m')
    .sign(privateKey)
}

async function seedUser(subject: string, email: string) {
  const result = await pglite.query<{ id: string }>('insert into app.users (auth_subject, email) values ($1, $2) returning id', [subject, email])
  return only(result.rows).id
}

const count = async (sql: string, params: unknown[]) => only((await pglite.query<{ n: number }>(sql, params)).rows).n

let adminToken: string | undefined
/** The FitSphere platform admin (CW-ADR-052), made on first use. */
async function asAdmin() {
  if (!adminToken) {
    await seedUser('s-platform-admin', 'admin@fitsphere.test')
    await pglite.query("insert into coach.platform_admins (email) values ('admin@fitsphere.test')")
    adminToken = await tokenFor('s-platform-admin')
  }
  return adminToken
}

/** The only way a gym is made now: the admin onboards it and invites the head coach, who accepts. */
async function onboardAndJoin(subject: string, email: string, gymName: string) {
  const admin = await asAdmin()
  const onboarded = await post(
    '/v1/coach/admin/gyms',
    {
      requestKey: crypto.randomUUID(),
      gym: { name: gymName, phone: '+91 98200 11223', area: 'Baner', city: 'Pune', state: 'Maharashtra', pinCode: '411045' },
      headCoach: { firstName: 'Head', lastName: 'Coach', email },
    },
    admin,
  )
  const link = onboarded.json<{ inviteLink: string }>().inviteLink
  return post('/v1/coach/invitations/accept', { token: new URL(link).searchParams.get('token') ?? '' }, await tokenFor(subject))
}

const get = (url: string, token?: string) => app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} })
const post = (url: string, payload: object, token?: string) =>
  app.inject({ method: 'POST', url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} })

beforeAll(async () => {
  pglite = new PGlite({ extensions: { btree_gist } })
  await pglite.exec(await readFile(join(root, 'test', 'app-stub.sql'), 'utf8'))
  for (const file of (await readdir(join(root, 'migrations'))).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) {
    await pglite.exec(await readFile(join(root, 'migrations', file), 'utf8'))
  }

  const pair = await generateKeyPair('ES256')
  privateKey = pair.privateKey
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' }

  app = await buildApp({
    auth: createAuth({ supabaseUrl: SUPABASE_URL, keySet: createLocalJWKSet({ keys: [publicJwk] }) }),
    db: pgliteDb(),
    config: { corsOrigin: 'https://coach.example.test', clientApiUrl: 'https://client-api.test', logLevel: 'info' },
    fetch: (input, init) => {
      const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '{}')
      forwarded = { url: input instanceof Request ? input.url : String(input), authorization: new Headers(init?.headers).get('authorization'), body }
      if (clientApiReply === 'down') return Promise.reject(new TypeError('network down'))
      return Promise.resolve(new Response(JSON.stringify(clientApiReply.body), { status: clientApiReply.status }))
    },
    logStream: {
      write: (line: string) => {
        logText += line
        return true
      },
    } as NodeJS.WritableStream,
  })
})
afterAll(async () => {
  await app.close()
  await pglite.close()
})

describe('authentication', () => {
  it('refuses a request with no token', async () => {
    const res = await get('/v1/coach/me')
    expect(res.statusCode).toBe(401)
    expect(res.json()).toEqual({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' } })
  })

  it('refuses garbage, expired and wrongly signed tokens', async () => {
    expect((await get('/v1/coach/me', 'not-a-token')).statusCode).toBe(401)
    expect((await get('/v1/coach/me', await tokenFor('s-expired', { expiresIn: '-1m' }))).statusCode).toBe(401)
    const other = await generateKeyPair('ES256')
    const forged = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject('x')
      .setIssuer(ISSUER)
      .setAudience('authenticated')
      .setExpirationTime('10m')
      .sign(other.privateKey)
    expect((await get('/v1/coach/me', forged)).statusCode).toBe(401)
  })

  it('answers the health check without a token', async () => {
    expect((await get('/health')).json()).toEqual({ status: 'ok' })
  })

  it('does not reveal which routes exist: an unknown route needs a token too', async () => {
    expect(errorCode(await get('/v1/nothing'))).toBe('AUTH_REQUIRED')
  })
})

describe('account and team', () => {
  it('asks a signed-in person with no account to finish account setup', async () => {
    const res = await get('/v1/coach/me', await tokenFor('s-no-account'))
    expect(res.statusCode).toBe(409)
    expect(errorCode(res)).toBe('ACCOUNT_SETUP_REQUIRED')
  })

  it('tells an account with no team that it has no team, and refuses team-only routes', async () => {
    await seedUser('s-new', 'new@example.test')
    const token = await tokenFor('s-new')
    const me = await get('/v1/coach/me', token)
    expect(me.statusCode).toBe(200)
    expect(teamOf(me)).toBeNull()
    const team = await get('/v1/coach/team', token)
    expect(team.statusCode).toBe(409)
    expect(errorCode(team)).toBe('NO_TEAM')
  })

  it('no longer lets anyone create their own team (CW-ADR-052)', async () => {
    await seedUser('s-founder', 'founder@example.test')
    const res = await post('/v1/coach/team', { name: 'Iron Gym' }, await tokenFor('s-founder'))
    expect(res.statusCode).toBe(403)
    expect(errorCode(res)).toBe('TEAM_CREATION_DISABLED')
    expect(await count('select count(*)::int n from coach.gyms', [])).toBe(0)
  })

  it('makes the invited person head coach of the gym the admin onboarded, with the defaults', async () => {
    const userId = only((await pglite.query<{ id: string }>("select id from app.users where auth_subject = 's-founder'")).rows).id
    const token = await tokenFor('s-founder')
    const joined = await onboardAndJoin('s-founder', 'founder@example.test', '  Iron Gym  ')
    expect(joined.statusCode).toBe(200)
    const team = teamOf(joined)
    if (!team) throw new Error('expected a team')
    expect(team).toMatchObject({ name: 'Iron Gym', role: 'head_coach' })

    const member = await pglite.query<{ role: string }>('select role from coach.gym_members where gym_id = $1 and user_id = $2', [team.id, userId])
    expect(member.rows).toEqual([{ role: 'head_coach' }])
    expect(await count('select count(*)::int n from coach.alert_settings where gym_id = $1', [team.id])).toBe(10)
    expect(await count("select count(*)::int n from coach.audit_log where gym_id = $1 and action = 'admin.gym.create'", [team.id])).toBe(1)

    expect(teamOf(await get('/v1/coach/me', token))).toMatchObject({ id: team.id, name: 'Iron Gym', role: 'head_coach' })
  })

  it('refuses a second team for the same person', async () => {
    const admin = await asAdmin()
    const res = await post(
      '/v1/coach/admin/gyms',
      {
        requestKey: crypto.randomUUID(),
        gym: { name: 'Second Gym', phone: '+91 98200 11223', area: 'Baner', city: 'Pune', state: 'Maharashtra', pinCode: '411045' },
        headCoach: { firstName: 'Head', lastName: 'Coach', email: 'founder@example.test' },
      },
      admin,
    )
    expect(res.statusCode).toBe(409)
    expect(errorCode(res)).toBe('MEMBER_OF_ANOTHER_GYM')
  })
})

describe('role guards', () => {
  it('lets the head coach in and keeps a coach out of head-coach routes', async () => {
    const ok = await get('/v1/coach/coaches', await tokenFor('s-founder'))
    expect(ok.statusCode).toBe(200)
    expect(coachesOf(ok)).toHaveLength(1)

    const gym = only((await pglite.query<{ gym_id: string }>("select gym_id from coach.gym_members where role = 'head_coach' limit 1")).rows).gym_id
    const coachId = await seedUser('s-coach', 'coach@example.test')
    await pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [gym, coachId])
    const coach = await tokenFor('s-coach')
    expect((await get('/v1/coach/team', coach)).statusCode).toBe(200)
    const denied = await get('/v1/coach/coaches', coach)
    expect(denied.statusCode).toBe(403)
    expect(errorCode(denied)).toBe('FORBIDDEN')
  })

  it('never shows one gym another gym\'s people', async () => {
    await seedUser('s-other-head', 'otherhead@example.test')
    const other = await tokenFor('s-other-head')
    await onboardAndJoin('s-other-head', 'otherhead@example.test', 'Other Gym')
    expect(coachesOf(await get('/v1/coach/coaches', other))).toHaveLength(1)
  })

  it('ignores a gym id sent by the caller', async () => {
    const other = await tokenFor('s-other-head')
    const foreignGym = only((await pglite.query<{ id: string }>("select id from coach.gyms where name = 'Iron Gym'")).rows).id
    const res = await app.inject({ method: 'GET', url: '/v1/coach/coaches', headers: { authorization: `Bearer ${other}`, 'x-gym-id': foreignGym } })
    expect(coachesOf(res)).toHaveLength(1)
  })
})

describe('account setup through the client API', () => {
  const confirmed = { ageConfirmed: true, ageConfirmationTextVersion: '2026-10-27' }

  it('forwards the person\'s own token and the 18+ confirmation, and reports it created', async () => {
    clientApiReply = { status: 201, body: {} }
    const token = await tokenFor('s-signup')
    const res = await post('/v1/coach/account', confirmed, token)
    expect(res.statusCode).toBe(201)
    expect(res.json()).toEqual({ created: true })
    expect(forwarded).toEqual({ url: 'https://client-api.test/v1/me', authorization: `Bearer ${token}`, body: confirmed })
  })

  it('does not call the client API without the 18+ confirmation', async () => {
    forwarded = null
    const res = await post('/v1/coach/account', { ...confirmed, ageConfirmed: false }, await tokenFor('s-signup'))
    expect(res.statusCode).toBe(400)
    expect(errorCode(res)).toBe('AGE_CONFIRMATION_REQUIRED')
    expect(forwarded).toBeNull()
  })

  it('passes on "confirm your email first" and reports an unreachable client API as unavailable', async () => {
    const token = await tokenFor('s-signup')
    clientApiReply = { status: 403, body: { error: { code: 'EMAIL_NOT_VERIFIED' } } }
    expect(errorCode(await post('/v1/coach/account', confirmed, token))).toBe('EMAIL_NOT_VERIFIED')
    clientApiReply = 'down'
    expect((await post('/v1/coach/account', confirmed, token)).statusCode).toBe(503)
  })

  it('logs which side failed, with no token or body', async () => {
    const token = await tokenFor('s-logged')
    logText = ''
    clientApiReply = { status: 422, body: { error: { code: 'VALIDATION_FAILED', message: 'secret detail' } } }
    expect((await post('/v1/coach/account', confirmed, token)).statusCode).toBe(503)
    expect(logText).toContain('"upstreamStatus":422')
    expect(logText).toContain('VALIDATION_FAILED')
    clientApiReply = 'down'
    await post('/v1/coach/account', confirmed, token)
    expect(logText).toContain('"upstream":"unreachable"')
    expect(logText).not.toContain(token)
    expect(logText).not.toContain('secret detail')
    expect(logText).not.toMatch(/bearer/i)
  })

  it('limits how often account setup can be tried', async () => {
    clientApiReply = { status: 200, body: {} }
    const token = await tokenFor('s-limited')
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) statuses.push((await post('/v1/coach/account', confirmed, token)).statusCode)
    expect(statuses).toContain(429)
  })
})

describe('logs', () => {
  it('hold no token, email or request body', async () => {
    const token = await tokenFor('s-founder')
    await get('/v1/coach/me', token)
    expect(logText.length).toBeGreaterThan(0)
    expect(logText).not.toContain(token)
    expect(logText).not.toMatch(/bearer/i)
    expect(logText).not.toContain('founder@example.test')
    expect(logText).not.toContain('Iron Gym')
  })
})
