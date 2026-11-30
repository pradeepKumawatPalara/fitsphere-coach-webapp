import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ObjectStorage } from '../src/storage.ts'
import { createHarness, type Harness } from './harness.ts'

type Settings = { email: string; displayName: string | null; theme: string; weightUnit: string; timeZone: string; photoUrl: string | null }

const fakeStorage: ObjectStorage = {
  signPut: (key, contentType, size) => Promise.resolve(`https://storage.test/put/${key}?type=${contentType}&size=${size}`),
  signGet: (key) => Promise.resolve(`https://storage.test/get/${key}`),
}

describe('settings', () => {
  let h: Harness
  let token: string
  let userId: string

  beforeAll(async () => {
    h = await createHarness({ storage: fakeStorage })
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    token = head.token
    userId = head.userId
  })
  afterAll(async () => h.close())

  it('starts with defaults and the person\'s email', async () => {
    const res = await h.get('/v1/coach/settings', token)
    expect(res.json<Settings>()).toEqual({
      email: 'head@example.test',
      displayName: null,
      theme: 'system',
      weightUnit: 'kg',
      timeZone: 'Asia/Kolkata',
      photoUrl: null,
    })
  })

  it('saves name, theme, units and time zone, and returns them next time', async () => {
    const saved = await h.patch('/v1/coach/settings', { displayName: '  Rahul Mehra ', theme: 'dark', weightUnit: 'lb', timeZone: 'Europe/London' }, token)
    expect(saved.json<Settings>()).toMatchObject({ displayName: 'Rahul Mehra', theme: 'dark', weightUnit: 'lb', timeZone: 'Europe/London' })
    // a new request, as after logging out and in again
    expect((await h.get('/v1/coach/settings', await h.tokenFor('s-head'))).json<Settings>()).toMatchObject({ displayName: 'Rahul Mehra', theme: 'dark', weightUnit: 'lb' })
  })

  it('changes one setting without touching the others', async () => {
    await h.patch('/v1/coach/settings', { theme: 'light' }, token)
    expect((await h.get('/v1/coach/settings', token)).json<Settings>()).toMatchObject({ theme: 'light', displayName: 'Rahul Mehra', timeZone: 'Europe/London' })
  })

  it('rejects an unknown time zone, an empty name, an unknown field and a bad theme', async () => {
    expect((await h.patch('/v1/coach/settings', { timeZone: 'Mars/Olympus' }, token)).statusCode).toBe(400)
    expect((await h.patch('/v1/coach/settings', { displayName: '   ' }, token)).statusCode).toBe(400)
    expect((await h.patch('/v1/coach/settings', { email: 'x@example.test' }, token)).statusCode).toBe(400)
    expect((await h.patch('/v1/coach/settings', { theme: 'neon' }, token)).statusCode).toBe(400)
  })

  it('keeps each person\'s settings to themselves', async () => {
    await h.seedUser('s-other', 'other@example.test')
    const other = await h.tokenFor('s-other')
    expect((await h.get('/v1/coach/settings', other)).json<Settings>()).toMatchObject({ displayName: null, theme: 'system' })
    await h.patch('/v1/coach/settings', { displayName: 'Someone Else' }, other)
    expect((await h.get('/v1/coach/settings', token)).json<Settings>().displayName).toBe('Rahul Mehra')
  })

  it('hands out a signed upload link for a small JPEG only, then shows the photo', async () => {
    const link = await h.post('/v1/coach/settings/photo-upload', { contentType: 'image/jpeg', sizeBytes: 200_000 }, token)
    expect(link.statusCode).toBe(200)
    expect(link.json<{ uploadUrl: string }>().uploadUrl).toContain(`coach-members/${userId}/avatar.jpg`)
    expect((await h.post('/v1/coach/settings/photo-upload', { contentType: 'image/png', sizeBytes: 1000 }, token)).statusCode).toBe(400)
    expect((await h.post('/v1/coach/settings/photo-upload', { contentType: 'image/jpeg', sizeBytes: 2_000_000 }, token)).statusCode).toBe(400)

    const done = await h.patch('/v1/coach/settings', { photoUploaded: true }, token)
    expect(done.json<Settings>().photoUrl).toBe(`https://storage.test/get/coach-members/${userId}/avatar.jpg`)
    const removed = await h.patch('/v1/coach/settings', { removePhoto: true }, token)
    expect(removed.json<Settings>().photoUrl).toBeNull()
  })

  it('needs a sign-in', async () => {
    expect((await h.get('/v1/coach/settings')).statusCode).toBe(401)
    expect((await h.patch('/v1/coach/settings', { theme: 'dark' })).statusCode).toBe(401)
  })
})

describe('settings without photo storage', () => {
  it('says photo upload is not set up, and everything else still works', async () => {
    const h = await createHarness({ storage: null })
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    const res = await h.post('/v1/coach/settings/photo-upload', { contentType: 'image/jpeg', sizeBytes: 1000 }, head.token)
    expect(res.statusCode).toBe(503)
    expect(h.errorCode(res)).toBe('STORAGE_UNAVAILABLE')
    expect((await h.patch('/v1/coach/settings', { displayName: 'Still Works' }, head.token)).statusCode).toBe(200)
    await h.close()
  })
})

describe('menu numbers and notifications', () => {
  it('counts what the person may see, and clears unread notifications', async () => {
    const h = await createHarness()
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    const first = await h.get('/v1/coach/summary', head.token)
    expect(first.json()).toEqual({ clients: 0, coaches: 1, programs: 0, needsAttention: 0, unreadNotifications: 0 })

    await h.pglite.query("insert into coach.notifications (gym_id, recipient_user_id, kind, text) values ($1, $2, 'workout_finished', 'Rohan finished a workout')", [head.gymId, head.userId])
    expect((await h.get('/v1/coach/summary', head.token)).json<{ unreadNotifications: number }>().unreadNotifications).toBe(1)
    const list = (await h.get('/v1/coach/notifications', head.token)).json<{ notifications: Array<{ text: string; read: boolean }> }>().notifications
    expect(list).toEqual([expect.objectContaining({ text: 'Rohan finished a workout', read: false })])
    await h.post('/v1/coach/notifications/read-all', {}, head.token)
    expect((await h.get('/v1/coach/summary', head.token)).json<{ unreadNotifications: number }>().unreadNotifications).toBe(0)
    await h.close()
  })

  it('hides the coach count from a coach', async () => {
    const h = await createHarness()
    const head = await h.seedHeadCoach('s-head', 'head@example.test')
    const coachId = await h.seedUser('s-coach', 'coach@example.test')
    await h.pglite.query("insert into coach.gym_members (gym_id, user_id, role) values ($1, $2, 'coach')", [head.gymId, coachId])
    const body = (await h.get('/v1/coach/summary', await h.tokenFor('s-coach'))).json<{ coaches: number | null }>()
    expect(body.coaches).toBeNull()
    await h.close()
  })
})
