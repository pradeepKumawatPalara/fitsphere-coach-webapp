import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ObjectStorage } from '../src/storage.ts'
import { clientPhotoKeys } from '../src/storage.ts'
import { photoIdsOf } from '../src/workouts/progress.ts'
import { createHarness, type Harness } from './harness.ts'

// CW-ADR-051 (photos): a short signed link to a photo a client attached to a coach workout, only for a photo the phone's
// progress names on that exact workout, for a client the caller may reach.

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'

describe('photoIdsOf', () => {
  it('reads files [{ id, kind: photo }] and a photos list; only UUIDs, each once, videos left out, at most six', () => {
    expect(photoIdsOf(null)).toEqual([])
    expect(photoIdsOf({ files: 'x', photos: 5 })).toEqual([])
    expect(
      photoIdsOf({
        files: [{ id: A.toUpperCase(), kind: 'photo' }, { id: B, kind: 'video' }, { id: 'nope', kind: 'photo' }, 7, { id: A }],
        photos: [C, A],
      }),
    ).toEqual([A, C])
    const many = Array.from({ length: 9 }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`)
    expect(photoIdsOf({ photos: many })).toHaveLength(6)
  })
})

describe('clientPhotoKeys', () => {
  it('follows the client app\'s layout and refuses anything that is not two UUIDs', () => {
    expect(clientPhotoKeys(A, B)).toEqual([`meals/${A}/${B}.jpg`, `meals/${A}/${B}-thumb.jpg`])
    expect(() => clientPhotoKeys('../x', B)).toThrow()
    expect(() => clientPhotoKeys(A, `${B}/../..`)).toThrow()
  })
})

describe('calendar photos', () => {
  const signed: string[] = []
  const storage: ObjectStorage = {
    signPut: () => Promise.resolve('https://storage.test/put'),
    signGet: (key) => {
      signed.push(key)
      return Promise.resolve(`https://storage.test/${key}?sig=x`)
    },
  }
  let h: Harness
  let neha: { userId: string; token: string }
  let arjun: { userId: string; token: string }
  let head: { userId: string; token: string; gymId: string }
  let aisha: string
  let rohan: string
  let workout: string
  let otherWorkout: string
  const DAY = '2027-07-01'
  const url = (id: string, media: string, client = aisha) => `/v1/coach/clients/${client}/calendar/${id}/photos/${media}`
  const photo = async (user: string, id: string, over: { deleted?: boolean; removed?: boolean; kind?: string } = {}) =>
    h.pglite.query(
      `insert into app.media (user_id, id, kind, deleted_at, files_removed_at) values ($1, $2, $3, ${over.deleted ? 'now()' : 'null'}, ${over.removed ? 'now()' : 'null'})`,
      [user, id, over.kind ?? 'coach_workout'],
    )

  async function addCoach(subject: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, userId])
    return { userId, token: await h.tokenFor(subject) }
  }
  async function addClient(subject: string, coachUserId: string) {
    const userId = await h.seedUser(subject, `${subject}@example.test`)
    await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, userId])
    await h.pglite.query('insert into coach.client_links (gym_id, coach_user_id, client_user_id) values ($1, $2, $3)', [
      head.gymId,
      coachUserId,
      userId,
    ])
    return userId
  }
  async function planned(client: string) {
    const r = await h.pglite.query<{ id: string }>(
      "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, published_at) values ($1, $2, $3, 'workout', 'W', now()) returning id::text as id",
      [head.gymId, client, DAY],
    )
    const id = (r.rows[0] as { id: string }).id
    const e = await h.pglite.query<{ id: string }>(
      "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name, label) values ($1, $2, 0, 'x', 'Bench', 'A') returning id::text as id",
      [head.gymId, id],
    )
    return { id, exercise: (e.rows[0] as { id: string }).id }
  }
  const progress = (client: string, workoutId: string, logs: object) =>
    h.pglite.query(
      "insert into app.coach_workout_progress (user_id, day, workout_id, logs, saved_at) values ($1, $2, $3, $4::jsonb, now())",
      [client, DAY, workoutId, JSON.stringify(logs)],
    )

  beforeAll(async () => {
    h = await createHarness({ storage })
    head = await h.seedHeadCoach('p-head', 'head@example.test')
    neha = await addCoach('p-neha')
    arjun = await addCoach('p-arjun')
    aisha = await addClient('p-aisha', neha.userId)
    rohan = await addClient('p-rohan', arjun.userId)
    const w = await planned(aisha)
    workout = w.id
    await progress(aisha, w.id, { [w.exercise]: { mark: 'complete', comment: '', files: [{ id: A, kind: 'photo' }, { id: B, kind: 'photo' }, { id: C, kind: 'photo' }] } })
    await photo(aisha, A)
    await photo(aisha, B, { deleted: true })
    await photo(aisha, C, { removed: true })
    const o = await planned(rohan)
    otherWorkout = o.id
  })
  afterAll(async () => h.close())

  it('signs short links for a photo named in the workout\'s progress, and never caches them', async () => {
    const res = await h.get(url(workout, A), neha.token)
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    const body = res.json<{ photoUrl: string; thumbnailUrl: string; expiresAt: string }>()
    expect(body.photoUrl).toBe(`https://storage.test/meals/${aisha}/${A}.jpg?sig=x`)
    expect(body.thumbnailUrl).toBe(`https://storage.test/meals/${aisha}/${A}-thumb.jpg?sig=x`)
    expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now())
    // the head coach reaches every client in the gym
    expect((await h.get(url(workout, A), head.token)).statusCode).toBe(200)
  })

  it('returns the photo ids in the results, never a link', async () => {
    const res = await h.get(`/v1/coach/clients/${aisha}/calendar/${workout}/results`, neha.token)
    const ex = res.json<{ progress: { exercises: Array<{ photoIds: string[] }> } }>().progress.exercises
    expect(ex[0]?.photoIds).toEqual([A, B, C])
    expect(JSON.stringify(res.json())).not.toContain('storage.test')
  })

  it('answers 404 for every other case, the same as a wrong id', async () => {
    signed.length = 0
    const D = '44444444-4444-4444-8444-444444444444'
    // a photo the progress does not name, even when it exists and is the client's
    await photo(aisha, D)
    expect((await h.get(url(workout, D), neha.token)).statusCode).toBe(404)
    // deleted, or its files already cleared
    expect((await h.get(url(workout, B), neha.token)).statusCode).toBe(404)
    expect((await h.get(url(workout, C), neha.token)).statusCode).toBe(404)
    // another coach, a client who is not theirs, a workout of another client, a meal photo, bad ids
    expect((await h.get(url(workout, A), arjun.token)).statusCode).toBe(404)
    expect((await h.get(url(otherWorkout, A, rohan), neha.token)).statusCode).toBe(404)
    expect((await h.get(url(otherWorkout, A), neha.token)).statusCode).toBe(404)
    expect((await h.get(url(workout, 'not-an-id'), neha.token)).statusCode).toBe(404)
    // nothing was signed for any of them
    expect(signed).toEqual([])
  })

  it('does not sign a photo that is not of the coach-workout kind', async () => {
    const M = '55555555-5555-4555-8555-555555555555'
    await photo(aisha, M, { kind: 'meal' })
    const w = await planned(aisha)
    await progress(aisha, w.id, { [w.exercise]: { mark: 'complete', files: [{ id: M, kind: 'photo' }] } }).catch(() => undefined)
    expect((await h.get(url(w.id, M), neha.token)).statusCode).toBe(404)
  })
})

describe('calendar photos without storage settings', () => {
  it('says the photos are not set up (503), after the same checks', async () => {
    const h = await createHarness()
    try {
      const head = await h.seedHeadCoach('np-head', 'np-head@example.test')
      const client = await h.seedUser('np-client', 'np-client@example.test')
      await h.pglite.query('insert into coach.gym_clients (gym_id, client_user_id) values ($1, $2)', [head.gymId, client])
      const a = await h.pglite.query<{ id: string }>(
        "insert into coach.calendar_activities (gym_id, client_user_id, day, type, title, published_at) values ($1, $2, '2027-07-01', 'workout', 'W', now()) returning id::text as id",
        [head.gymId, client],
      )
      const id = (a.rows[0] as { id: string }).id
      const e = await h.pglite.query<{ id: string }>(
        "insert into coach.workout_exercises (gym_id, activity_id, position, exercise_code, exercise_name, label) values ($1, $2, 0, 'x', 'Bench', 'A') returning id::text as id",
        [head.gymId, id],
      )
      await h.pglite.query(
        "insert into app.coach_workout_progress (user_id, day, workout_id, logs) values ($1, '2027-07-01', $2, $3::jsonb)",
        [client, id, JSON.stringify({ [(e.rows[0] as { id: string }).id]: { files: [{ id: A, kind: 'photo' }] } })],
      )
      await h.pglite.query("insert into app.media (user_id, id, kind) values ($1, $2, 'coach_workout')", [client, A])
      const res = await h.get(`/v1/coach/clients/${client}/calendar/${id}/photos/${A}`, head.token)
      expect(res.statusCode).toBe(503)
    } finally {
      await h.close()
    }
  })
})
