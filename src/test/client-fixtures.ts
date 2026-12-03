import { http, HttpResponse } from 'msw'

import type { ClientDetail, ClientNote, ClientProfileDetails, ClientServices, ClientTag } from '@/lib/api'
import { API } from './render-app'
import { server } from './server'

// Sample data and mock-server handlers for the client page and the D05.1 / D05.2 dialogs.

export const CLIENT_ID = '6b6f0a3e-0000-4000-8000-000000000001'

export const SERVICES: ClientServices = {
  training: true,
  nutrition: true,
  checkins: false,
  touchpoints: true,
  autonomy: false,
}

export const AISHA: ClientDetail = {
  client: {
    userId: CLIENT_ID,
    name: 'Aisha Khan',
    goal: 'Fat loss',
    status: 'active',
    startedAt: '2026-03-02T00:00:00.000Z',
    coach: { userId: 'u2', displayName: 'Neha Kapoor', email: 'u2@example.test' },
    tags: [{ id: 't1', name: 'VIP' }],
    compliance: {
      training: { d7: 50, d30: 60, d90: 70 },
      nutrition: { d7: 40, d30: 55, d90: 65 },
      streak: { current: 4, best: 20 },
      touchpoints: { thisWeek: 1, goal: 1, met: true },
      nextDue: null,
      due: { count: 0, oldestDay: null },
      asOf: '2026-11-30',
    },
    needs: [],
  },
  services: SERVICES,
}

export const AISHA_DETAILS: ClientProfileDetails = {
  email: 'aisha.khan@example.test',
  profile: {
    firstName: null,
    lastName: null,
    dateOfBirth: '1994-03-14',
    sex: 'female',
    heightCm: 162,
    phone: '+919876543210',
    address: {
      line1: 'B-204, Lotus Residency',
      line2: 'Near Sector 12 market',
      city: 'Noida',
      state: 'Uttar Pradesh',
      pinCode: '201301',
    },
  },
  targets: {
    calories: 1700,
    protein: 110,
    carbs: 180,
    fat: 55,
    fibre: 28,
    steps: 8000,
    weeklyWorkouts: 4,
    water: 3000,
    bodyWeightKg: 62,
  },
  targetHistory: [
    {
      kind: 'protein',
      day: '2026-12-01',
      value: 110,
      setAt: '2026-12-01T03:42:00.000Z',
      setBy: 'Neha Kapoor',
    },
    { kind: 'protein', day: '2026-11-10', value: 100, setAt: '2026-11-10T05:10:00.000Z', setBy: 'client' },
    {
      kind: 'bodyWeightKg',
      day: '2026-11-10',
      value: 62,
      setAt: '2026-11-10T05:10:00.000Z',
      setBy: 'Neha Kapoor',
    },
  ],
  currentWeightKg: 68.5,
}

export const ARCHIVED: ClientDetail = {
  client: { ...AISHA.client, status: 'archived', compliance: null },
  services: SERVICES,
}

export const TAGS: ClientTag[] = [
  { id: 't1', name: 'VIP', clientCount: 3 },
  { id: 't2', name: 'Competition', clientCount: 0 },
]

export const note = (over: Partial<ClientNote> & { id: string; body: string }): ClientNote => ({
  pinned: false,
  createdAt: '2026-11-20T10:00:00.000Z',
  editedAt: null,
  author: { userId: 'u2', name: 'Neha Kapoor' },
  mine: false,
  ...over,
})

/** Answers the client page's own calls. Returns what the page sent, so a test can check it. */
export function serveClient(
  detail: ClientDetail = AISHA,
  options: { notes?: ClientNote[]; details?: ClientProfileDetails | 'unavailable' } = {},
) {
  const sent: Array<{ method: string; path: string; body: unknown }> = []
  let notes = [...(options.notes ?? [])]
  server.use(
    http.get(`${API}/v1/coach/clients/${CLIENT_ID}`, () => HttpResponse.json(detail)),
    http.get(`${API}/v1/coach/clients/${CLIENT_ID}/services`, () =>
      HttpResponse.json({ services: detail.services }),
    ),
    http.patch(`${API}/v1/coach/clients/${CLIENT_ID}/services`, async ({ request }) => {
      const body = (await request.json()) as Partial<ClientServices>
      sent.push({ method: 'PATCH', path: 'services', body })
      return HttpResponse.json({ services: { ...detail.services, ...body } })
    }),
    http.get(`${API}/v1/coach/clients/${CLIENT_ID}/details`, () =>
      options.details === 'unavailable'
        ? HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 })
        : HttpResponse.json({ details: options.details ?? AISHA_DETAILS }),
    ),
    http.patch(`${API}/v1/coach/clients/${CLIENT_ID}/details`, async ({ request }) => {
      sent.push({ method: 'PATCH', path: 'details', body: await request.json() })
      return HttpResponse.json({ saved: ['profile'] })
    }),
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [] })),
    http.get(`${API}/v1/coach/tags`, () => HttpResponse.json({ tags: TAGS })),
    http.get(`${API}/v1/coach/clients/${CLIENT_ID}/notes`, () =>
      HttpResponse.json({ total: notes.length, notes }),
    ),
    http.post(`${API}/v1/coach/clients/${CLIENT_ID}/notes`, async ({ request }) => {
      const body = (await request.json()) as { body: string; pinned?: boolean }
      sent.push({ method: 'POST', path: 'notes', body })
      const created = note({
        id: `n${notes.length + 1}`,
        body: body.body,
        pinned: body.pinned ?? false,
        mine: true,
        author: { userId: 'u1', name: 'Rahul Mehra' },
      })
      notes = [created, ...notes]
      return HttpResponse.json({ note: created }, { status: 201 })
    }),
    http.patch(`${API}/v1/coach/clients/${CLIENT_ID}/notes/:noteId`, async ({ request, params }) => {
      const body = (await request.json()) as { body?: string; pinned?: boolean }
      sent.push({ method: 'PATCH', path: `notes/${String(params.noteId)}`, body })
      notes = notes.map((n) =>
        n.id === params.noteId
          ? { ...n, ...body, editedAt: body.body ? '2026-11-30T09:00:00.000Z' : n.editedAt }
          : n,
      )
      return HttpResponse.json({ note: notes.find((n) => n.id === params.noteId) })
    }),
    http.delete(`${API}/v1/coach/clients/${CLIENT_ID}/notes/:noteId`, ({ params }) => {
      sent.push({ method: 'DELETE', path: `notes/${String(params.noteId)}`, body: null })
      notes = notes.filter((n) => n.id !== params.noteId)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/clients/${CLIENT_ID}/archive`, () => {
      sent.push({ method: 'POST', path: 'archive', body: null })
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/clients/${CLIENT_ID}/restore`, async ({ request }) => {
      sent.push({ method: 'POST', path: 'restore', body: await request.json() })
      return new HttpResponse(null, { status: 204 })
    }),
    http.patch(`${API}/v1/coach/clients/${CLIENT_ID}/tags`, async ({ request }) => {
      const body = (await request.json()) as { tagIds: string[] }
      sent.push({ method: 'PATCH', path: 'tags', body })
      return HttpResponse.json({
        tags: TAGS.filter((t) => body.tagIds.includes(t.id)).map(({ id, name }) => ({ id, name })),
      })
    }),
  )
  return sent
}
