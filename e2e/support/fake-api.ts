import type { Page, Request, Route } from '@playwright/test'

import type {
  AdminGym,
  AdminGymDetail,
  CalendarActivity,
  CalendarItem,
  ClientCalendar,
  ClientCompliance,
  ClientCounts,
  ClientInvitation,
  ClientListItem,
  ClientOverview,
  ClientServices,
  ClientTag,
  CoachMember,
  DashboardTask,
  GymSettings,
  Invitation,
  InvitedClientItem,
  Me,
  NeedKey,
  ProgramCard,
  ProgramDayItem,
  ProgramDetail,
  WorkoutContent,
  Settings,
  Summary,
} from '../../src/lib/api'

// A stand-in for the coach API for the browser tests (see playwright.config.ts). It answers the requests the
// app makes with data in the shape of the real API (the types come from src/lib/api.ts), keeps what the
// tests change (an invitation, a service switch) and records every call. A request it does not know is
// answered 404 and listed in `unhandled`, so a test can fail on a call nobody planned for.
//
// The filter, sort and needs rules below copy api/src/routes/clients.ts closely enough for the screens; they
// are NOT the real rules (those have their own tests in api/test).

export const API = 'http://api.e2e.test'
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
}
const NEEDS: readonly NeedKey[] = ['overdue', 'due_soon', 'no_plan', 'no_touchpoint']
const AS_OF = '2026-11-27'
const DAY = 86_400_000

type Spec = {
  name: string
  coach?: 'u2' | 'u3' | null
  goal?: string | null
  t30?: number | null
  n30?: number | null
  due?: [number, string]
  next?: string | null
  touch?: number
  tags?: string[]
  joined?: string
}

const COACHES: Record<string, { userId: string; displayName: string; email: string }> = {
  u2: { userId: 'u2', displayName: 'Neha Kapoor', email: 'neha@example.test' },
  u3: { userId: 'u3', displayName: 'Arjun Rao', email: 'arjun@example.test' },
}
const TAGS: ClientTag[] = [
  { id: 't1', name: 'Fat loss', clientCount: 0 },
  { id: 't2', name: 'Knee injury', clientCount: 0 },
]

/** The JSON the app sent, or an empty object when it sent none. */
function readBody(request: Request): Record<string, unknown> {
  try {
    return (request.postDataJSON() ?? {}) as Record<string, unknown>
  } catch {
    return {}
  }
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY)

function compliance(s: Spec): ClientCompliance {
  const t = s.t30 === undefined ? 70 : s.t30
  const n = s.n30 === undefined ? 60 : s.n30
  const win = (v: number | null) => ({
    d7: v === null ? null : Math.max(0, v - 5),
    d30: v,
    d90: v === null ? null : Math.min(100, v + 4),
  })
  return {
    training: win(t),
    nutrition: win(n),
    streak: { current: 3, best: 9 },
    touchpoints: { thisWeek: s.touch ?? 1, goal: 1, met: (s.touch ?? 1) >= 1 },
    nextDue: s.next === null ? null : { type: 'workout', title: 'Upper A', day: s.next ?? '2026-12-04' },
    due: s.due ? { count: s.due[0], oldestDay: s.due[1] } : { count: 0, oldestDay: null },
    asOf: AS_OF,
  }
}

function needsOf(c: ClientCompliance): NeedKey[] {
  const out: NeedKey[] = []
  if (c.due && c.due.count > 0) out.push('overdue')
  if (c.nextDue && daysBetween(c.nextDue.day, c.asOf) <= 2) out.push('due_soon')
  if (!c.nextDue) out.push('no_plan')
  if (c.touchpoints && c.touchpoints.thisWeek === 0) out.push('no_touchpoint')
  return out
}

const SPECS: Spec[] = [
  {
    name: 'Aisha Khan',
    coach: 'u2',
    goal: 'Fat loss',
    t30: 42,
    n30: 56,
    due: [1, '2026-11-16'],
    next: '2026-11-28',
    tags: ['t1'],
    joined: '2026-10-02',
  },
  { name: 'Aditya Verma', coach: 'u3', goal: 'Strength', t30: 91, n30: 88, joined: '2026-10-20' },
  {
    name: 'Anjali Ghosh',
    coach: 'u2',
    goal: 'Muscle gain',
    t30: 88,
    n30: 79,
    tags: ['t1'],
    joined: '2026-10-05',
  },
  {
    name: 'Dev Patel',
    coach: 'u3',
    goal: 'Strength',
    t30: 60,
    n30: null,
    next: '2026-11-27',
    joined: '2026-10-11',
  },
  { name: 'Harsh Mehta', coach: 'u3', goal: 'Muscle gain', t30: 87, n30: 76, joined: '2026-11-02' },
  { name: 'Isha Sen', coach: 'u2', goal: 'Wedding prep', t30: 92, n30: 85, joined: '2026-10-14' },
  { name: 'Kabir Shah', coach: 'u3', goal: 'Recomp', t30: 71, n30: 64, tags: ['t2'], joined: '2026-10-08' },
  { name: 'Meera Iyer', coach: 'u2', goal: 'Fat loss', t30: 74, n30: 52, next: null, joined: '2026-10-18' },
  {
    name: 'Nikhil Jain',
    coach: null,
    goal: 'General fitness',
    t30: null,
    n30: 68,
    next: null,
    touch: 0,
    joined: '2026-10-22',
  },
  { name: 'Priya Nair', coach: 'u2', goal: 'Fat loss', t30: 84, n30: 70, tags: ['t1'], joined: '2026-10-26' },
  {
    name: 'Rhea Kapoor',
    coach: 'u2',
    goal: 'Postnatal',
    t30: 63,
    n30: 58,
    tags: ['t2'],
    joined: '2026-11-04',
  },
  { name: 'Rohan Sharma', coach: 'u3', goal: 'Muscle gain', t30: 90, n30: 72, joined: '2026-10-29' },
  { name: 'Sana Ali', coach: 'u3', goal: 'General fitness', t30: 96, n30: 91, joined: '2026-11-06' },
  {
    name: 'Tarun Jain',
    coach: 'u3',
    goal: 'Fat loss',
    t30: 18,
    n30: 25,
    due: [3, '2026-11-09'],
    next: '2026-12-02',
    touch: 0,
    joined: '2026-10-01',
  },
]

const DEFAULT_SERVICES: ClientServices = {
  training: true,
  nutrition: true,
  checkins: true,
  touchpoints: true,
  autonomy: false,
}

// Programs (D08.3): two of the head coach's, one of a coach's. Filters copy api/src/routes/programs.ts loosely.
const PROGRAM = (over: Partial<ProgramCard> & { id: string; name: string }): ProgramCard => ({
  description: null,
  type: 'standard',
  level: 'intermediate',
  owner: { userId: 'u1', name: 'Rahul Mehra', initials: 'RM' },
  weeks: 8,
  daysPerWeek: { min: 4, max: 4 },
  activeClients: 0,
  clientInitials: [],
  canEdit: true,
  archived: false,
  createdAt: '2026-11-20T00:00:00.000Z',
  ...over,
})
const PROGRAMS: ProgramCard[] = [
  PROGRAM({
    id: 'p1',
    name: 'Hypertrophy Block A',
    description: 'Upper/lower split. Volume climbs weeks 1–6, deload in week 7.',
    activeClients: 4,
    clientInitials: ['RS', 'IS', 'KS'],
  }),
  PROGRAM({
    id: 'p2',
    name: 'Iron Gym WOD',
    description: "The daily class workout. Everyone sees today's session.",
    type: 'live',
    level: 'all',
    weeks: null,
    daysPerWeek: null,
    activeClients: 9,
    clientInitials: ['DP', 'ZM', 'VB'],
  }),
  PROGRAM({
    id: 'p3',
    name: 'Fat loss foundations',
    description: '3 full-body days plus 2 walks.',
    level: 'beginner',
    weeks: 6,
    daysPerWeek: { min: 3, max: 3 },
    owner: { userId: 'u2', name: 'Neha Kapoor', initials: 'NK' },
  }),
]

export type FakeOptions = {
  role?: 'head_coach' | 'coach'
  /** This many more active clients ("Bulk 01" ...), to fill more than a screen and test scrolling. */
  extra?: number
  /** The FitSphere admin (CW-ADR-052): no team, only the Gyms page. */
  admin?: boolean
}

const adminCounts = (gyms: AdminGym[]) => ({
  all: gyms.length,
  active: gyms.filter((g) => g.status === 'active').length,
  pending: gyms.filter((g) => g.status === 'pending').length,
  expired: gyms.filter((g) => g.status === 'expired').length,
  none: gyms.filter((g) => g.status === 'none').length,
  coaches: gyms.reduce((n, g) => n + g.coaches, 0),
  clients: gyms.reduce((n, g) => n + g.clients, 0),
  onboardedLast30Days: gyms.length,
})

export class FakeApi {
  /** Every call as "METHOD /path?query", in order. */
  calls: string[] = []
  /** Calls the stand-in has no answer for. A test can assert this stays empty. */
  unhandled: string[] = []
  clients: ClientListItem[]
  invited: InvitedClientItem[]
  /** Coaches deactivated during the test (Coaches page), and coach invitations created during it. */
  private leftCoaches = new Set<string>()
  private coachInvites: Invitation[] = []
  private services = new Map<string, ClientServices>()
  programs: ProgramCard[] = PROGRAMS.map((p) => ({ ...p }))
  /** Builder items and week names per program (Programs slice P3). */
  days = new Map<string, ProgramDayItem[]>()
  weekNames = new Map<string, Array<string | null>>()
  private next = 1
  /** Today's to-do (D09.3): the signed-in person's tasks. */
  tasks: DashboardTask[] = []
  /** The gym's touchpoint goal and week start (D09.3 S2). */
  gym: GymSettings = { touchpointWeeklyGoal: 1, weekResetDay: 1 }
  readonly role: 'head_coach' | 'coach'
  readonly admin: boolean
  /** The admin's gyms (Gyms page). */
  adminGyms: AdminGym[] = [
    {
      id: 'g1',
      name: 'Iron Gym',
      createdAt: '2026-11-02T06:00:00Z',
      status: 'active',
      area: 'Andheri West',
      city: 'Mumbai',
      coaches: 2,
      clients: 41,
      openInvites: 0,
      headCoach: { userId: 'u1', name: 'Rahul Mehra', email: 'head@example.test' },
      invite: null,
    },
  ]

  constructor(options: FakeOptions = {}) {
    this.role = options.role ?? 'head_coach'
    this.admin = options.admin ?? false
    this.clients = SPECS.map((s, i) => this.build(s, `c${i + 1}`))
    for (let i = 1; i <= (options.extra ?? 0); i++) {
      this.clients.push(
        this.build(
          {
            name: `Bulk ${String(i).padStart(2, '0')}`,
            coach: i % 2 === 0 ? 'u2' : 'u3',
            goal: 'General fitness',
            t30: 50 + (i % 40),
            n30: 40 + (i % 50),
            joined: `2026-09-${String(1 + (i % 28)).padStart(2, '0')}`,
          },
          `b${i}`,
        ),
      )
    }
    this.clients.push({
      ...this.build({ name: 'Old Timer', coach: 'u2', goal: null }, 'c99'),
      status: 'archived',
      compliance: null,
      needs: [],
    })
    this.invited = [
      this.invitation('i1', 'Pooja Verma', 'pooja@example.test', 'u2', 'pending'),
      this.invitation('i2', 'Zoya Khan', 'zoya@example.test', null, 'expired'),
    ]
  }

  private build(s: Spec, userId: string): ClientListItem {
    const c = compliance(s)
    this.services.set(userId, { ...DEFAULT_SERVICES })
    return {
      userId,
      name: s.name,
      goal: s.goal ?? null,
      status: 'active',
      startedAt: `${s.joined ?? '2026-10-01'}T00:00:00.000Z`,
      coach: s.coach ? (COACHES[s.coach] ?? null) : null,
      tags: (s.tags ?? []).map((id) => ({ id, name: TAGS.find((t) => t.id === id)?.name ?? id })),
      compliance: c,
      needs: needsOf(c),
    }
  }

  private invitation(
    id: string,
    name: string,
    email: string,
    coach: 'u2' | null,
    status: 'pending' | 'expired',
  ): InvitedClientItem {
    const sent =
      status === 'pending' ? Date.parse('2026-11-25T04:00:00Z') : Date.parse('2026-11-18T04:00:00Z')
    return {
      userId: null,
      invitationId: id,
      name,
      email,
      goal: null,
      status,
      startedAt: new Date(sent).toISOString(),
      expiresAt: new Date(sent + 7 * DAY).toISOString(),
      resendCount: 0,
      coach: coach ? (COACHES[coach] ?? null) : null,
      tags: [],
    }
  }

  private active() {
    return this.clients.filter((c) => c.status === 'active')
  }

  private overview(): ClientOverview {
    const active = this.active()
    const mean = (v: number[]) =>
      v.length === 0 ? null : Math.floor((2 * v.reduce((a, b) => a + b, 0) + v.length) / (2 * v.length))
    const training = active.flatMap((c) =>
      c.compliance?.training?.d30 == null ? [] : [c.compliance.training.d30],
    )
    const nutrition = active.flatMap((c) =>
      c.compliance?.nutrition?.d30 == null ? [] : [c.compliance.nutrition.d30],
    )
    const needs: Record<NeedKey, number> = { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 }
    for (const c of active) for (const n of c.needs) needs[n] += 1
    const goal = active.filter((c) => c.compliance?.touchpoints && c.compliance.touchpoints.goal > 0)
    return {
      compliance: {
        both: mean([...training, ...nutrition]),
        training: mean(training),
        nutrition: mean(nutrition),
      },
      touchpoints: { met: goal.filter((c) => c.compliance?.touchpoints?.met).length, of: goal.length },
      needs,
    }
  }

  private list(url: URL) {
    const p = url.searchParams
    const status = p.get('status') ?? 'active'
    const q = (p.get('q') ?? '').toLowerCase()
    const limit = Number(p.get('limit') ?? 9)
    const offset = Number(p.get('offset') ?? 0)
    const sort = p.get('sort') ?? 'name'
    if (status === 'invited') {
      const rows = this.invited.filter((i) => `${i.name ?? ''} ${i.email}`.toLowerCase().includes(q))
      rows.sort((a, b) =>
        sort === 'newest'
          ? b.startedAt.localeCompare(a.startedAt)
          : (a.name ?? '').localeCompare(b.name ?? ''),
      )
      return { total: rows.length, clients: rows.slice(offset, offset + limit) }
    }
    const coaches = p.get('coaches')?.split(',') ?? null
    const tags = p.get('tags')?.split(',') ?? null
    const needs = p.get('needs')?.split(',').filter(Boolean) ?? null
    let rows = this.clients.filter((c) => c.status === status)
    rows = rows.filter((c) => (c.name ?? '').toLowerCase().includes(q))
    if (coaches) rows = rows.filter((c) => c.coach !== null && coaches.includes(c.coach.userId))
    if (tags) rows = rows.filter((c) => c.tags.some((t) => tags.includes(t.id)))
    if (needs && status === 'active') rows = rows.filter((c) => c.needs.some((n) => needs.includes(n)))
    if (needs && status !== 'active') rows = []
    const byName = (a: ClientListItem, b: ClientListItem) => (a.name ?? '').localeCompare(b.name ?? '')
    if (sort === 'newest') rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt) || byName(a, b))
    else if (sort === 'urgent' && status === 'active') {
      const rank = (c: ClientListItem) => {
        const first = NEEDS.findIndex((k) => c.needs.includes(k))
        return first === -1 ? NEEDS.length : first
      }
      const day = (c: ClientListItem) =>
        rank(c) === 0
          ? (c.compliance?.due?.oldestDay ?? '')
          : rank(c) === 1
            ? (c.compliance?.nextDue?.day ?? '')
            : ''
      rows.sort((a, b) => rank(a) - rank(b) || day(a).localeCompare(day(b)) || byName(a, b))
    } else rows.sort(byName)
    return { total: rows.length, clients: rows.slice(offset, offset + limit) }
  }

  private programDetail(p: ProgramCard): ProgramDetail {
    return {
      ...p,
      settings: {
        clientsCanComment: true,
        clientsCanMessageCoach: true,
        clientsCanUploadVideos: false,
        showPastDays: null,
        showUpcomingDays: null,
      },
      weekList: p.type === 'standard' ? this.weeksOf(p).map((name, i) => ({ weekNo: i + 1, name })) : [],
      syncToClients: true,
      pendingClients: 0,
    }
  }

  private programList(url: URL) {
    const p = url.searchParams
    const q = (p.get('q') ?? '').toLowerCase()
    const level = p.get('level')
    const type = p.get('type')
    let rows = this.programs.filter((x) => !x.archived)
    rows = rows.filter((x) => `${x.name} ${x.description ?? ''}`.toLowerCase().includes(q))
    if (level) rows = rows.filter((x) => x.level === level || x.level === 'all')
    const counts = {
      all: rows.length,
      standard: rows.filter((x) => x.type === 'standard').length,
      live: rows.filter((x) => x.type === 'live').length,
    }
    if (type) rows = rows.filter((x) => x.type === type)
    return { programs: rows, total: rows.length, counts }
  }

  private weeksOf(p: ProgramCard): Array<string | null> {
    const names = this.weekNames.get(p.id) ?? Array.from({ length: p.weeks ?? 1 }, () => null)
    this.weekNames.set(p.id, names)
    return names
  }

  /** The picker's search: a few FitSphere exercises, matched on the start of a word. */
  private exerciseSearch(url: URL) {
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const all = [
      ['goblet-squat', 'Goblet Squat', 'Dumbbell'],
      ['back-squat', 'Back Squat', 'Barbell'],
      ['dumbbell-flat-bench-press', 'Dumbbell Flat Bench Press', 'Dumbbell'],
      ['lat-pulldown-wide-grip', 'Lat Pulldown (Wide Grip)', 'Cable machine'],
    ] as const
    const hits = q
      ? all.filter(([, name]) =>
          name
            .toLowerCase()
            .split(/\W+/)
            .some((w) => w.startsWith(q.split(' ')[0] ?? '')),
        )
      : []
    return {
      exercises: hits.map(([code, name, equipment]) => ({
        code,
        customId: null,
        name,
        group: 'x',
        logType: 'weight_reps',
        equipment,
        primaryMuscle: 'Legs',
        videoUrl: null,
        source: 'fitsphere',
        pattern: null,
      })),
      equipment: [],
      patterns: [],
    }
  }

  /** Stored form of what the editor sends: names from the search list, letters A, B, C. */
  private toContent(input: Record<string, unknown>): WorkoutContent {
    const names: Record<string, string> = {
      'goblet-squat': 'Goblet Squat',
      'back-squat': 'Back Squat',
      'dumbbell-flat-bench-press': 'Dumbbell Flat Bench Press',
      'lat-pulldown-wide-grip': 'Lat Pulldown (Wide Grip)',
    }
    const exercises =
      (input.exercises as
        | Array<{
            exercise: { code: string }
            sets: Array<{ reps?: number | null; weight?: number | null; restSeconds?: number | null }>
          }>
        | undefined) ?? []
    return {
      name: typeof input.name === 'string' ? input.name : 'Workout',
      coachNote: null,
      warmup: null,
      cooldown: null,
      exercises: exercises.map((e, i) => ({
        position: i,
        label: String.fromCharCode(65 + i),
        block: 'main',
        exercise: {
          code: e.exercise.code,
          customId: null,
          name: names[e.exercise.code] ?? e.exercise.code,
          logType: 'weight_reps',
          equipment: null,
          videoUrl: null,
        },
        pattern: null,
        supersetGroup: null,
        supersetWithNext: false,
        perSide: false,
        note: null,
        sets: e.sets.map((s) => ({
          reps: s.reps ?? null,
          weightGrams: s.weight ? Math.round(s.weight * 1000) : null,
          rpe: null,
          tempo: null,
          restSeconds: s.restSeconds ?? null,
          durationSeconds: null,
          distanceMetres: null,
          note: null,
        })),
      })),
    }
  }

  /** The program builder: days and weeks of a Standard program (enough for the screens). */
  private builderAnswer(
    method: string,
    path: string,
    url: URL,
    body: Record<string, unknown>,
  ): { status?: number; json: unknown } | null {
    const m = /^\/v1\/coach\/programs\/([^/]+)\/(days|weeks)(?:\/([^/]+))?(?:\/(move|copy))?$/.exec(path)
    const program = this.programs.find((p) => p.id === m?.[1])
    if (!m || !program) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
    const list = this.days.get(program.id) ?? []
    const save = (next: ProgramDayItem[]) => {
      this.days.set(program.id, next)
      // the card's days a week follows the builder, as the real API does
      const perWeek = this.weeksOf(program).map(
        (_, w) =>
          new Set(next.filter((i) => i.weekNo === w + 1 && i.type === 'workout').map((i) => i.dayNo)).size,
      )
      const max = Math.max(0, ...perWeek)
      program.daysPerWeek = max === 0 ? null : { min: Math.min(...perWeek), max }
      program.weeks = this.weeksOf(program).length
    }
    const at = (weekNo: number, dayNo: number) =>
      list.filter((i) => i.weekNo === weekNo && i.dayNo === dayNo).length
    const make = (
      weekNo: number,
      dayNo: number,
      b: Record<string, unknown>,
      position = at(weekNo, dayNo),
    ): ProgramDayItem => ({
      id: `pd${this.next++}`,
      weekNo,
      dayNo,
      date: null,
      position,
      type: b.type === 'rest' ? 'rest' : 'workout',
      restNote: b.type === 'rest' ? (typeof b.restNote === 'string' ? b.restNote : '') : null,
      workout: b.type === 'rest' ? null : this.toContent((b.content as Record<string, unknown>) ?? {}),
    })
    if (m[2] === 'days') {
      if (method === 'GET')
        return {
          json: {
            items: list
              .filter((i) => i.weekNo === Number(url.searchParams.get('week')))
              .sort((a, b) => (a.dayNo ?? 0) - (b.dayNo ?? 0) || a.position - b.position),
          },
        }
      if (method === 'POST' && !m[3]) {
        const item = make(
          Number(body.weekNo),
          Number(body.dayNo),
          body,
          typeof body.position === 'number' ? body.position : undefined,
        )
        save([...list, item])
        return { status: 201, json: { item } }
      }
      if (method === 'POST' && m[3] === 'copy') {
        const to = body.to as { weekNo: number; dayNo: number }
        const copies = (body.ids as string[]).map((id, n) => ({
          ...(list.find((i) => i.id === id) as ProgramDayItem),
          id: `pd${this.next++}`,
          weekNo: to.weekNo,
          dayNo: to.dayNo,
          position: at(to.weekNo, to.dayNo) + n,
        }))
        save([...list, ...copies])
        return { status: 201, json: { items: copies } }
      }
      const item = list.find((i) => i.id === m[3])
      if (!item) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
      if (method === 'POST' && m[4] === 'move') {
        const moved = {
          ...item,
          weekNo: Number(body.weekNo),
          dayNo: Number(body.dayNo),
          position: at(Number(body.weekNo), Number(body.dayNo)),
        }
        save(list.map((i) => (i.id === item.id ? moved : i)))
        return { json: { item: moved } }
      }
      if (method === 'PUT') {
        const next =
          item.type === 'rest'
            ? { ...item, restNote: typeof body.restNote === 'string' ? body.restNote : '' }
            : { ...item, workout: this.toContent(body) }
        save(list.map((i) => (i.id === item.id ? next : i)))
        return { json: { item: next } }
      }
      if (method === 'DELETE') {
        save(list.filter((i) => i.id !== item.id))
        return { status: 204, json: null }
      }
      return null
    }
    // weeks
    const names = this.weeksOf(program)
    const weeks = () => names.map((name, i) => ({ weekNo: i + 1, name }))
    if (method === 'POST' && !m[3]) {
      names.push(null)
      save(list)
      return { status: 201, json: { weeks: weeks() } }
    }
    const n = Number(m[3])
    if (method === 'PATCH') {
      names[n - 1] = (body.name as string | null) ?? null
      return { json: { weeks: weeks() } }
    }
    if (method === 'POST' && m[4] === 'copy') {
      let to = typeof body.toWeek === 'number' ? body.toWeek : undefined
      if (to === undefined) {
        names.push(names[n - 1] ?? null)
        to = names.length
      }
      const target = to
      const copies = list
        .filter((i) => i.weekNo === n)
        .map((i) => ({
          ...i,
          id: `pd${this.next++}`,
          weekNo: target,
          position: at(target, i.dayNo ?? 1) + i.position,
        }))
      save([...list, ...copies])
      return { status: 201, json: { weeks: weeks(), toWeek: target, copied: copies.length } }
    }
    if (method === 'DELETE') {
      names.splice(n - 1, 1)
      save(
        list
          .filter((i) => i.weekNo !== n)
          .map((i) => (i.weekNo !== null && i.weekNo > n ? { ...i, weekNo: i.weekNo - 1 } : i)),
      )
      return { json: { weeks: weeks() } }
    }
    return null
  }

  /** Assigning (Programs slice P4): who may get the program, who is on it, assign and remove. */
  private trainings = new Map<
    string,
    Array<{ trainingId: string; userId: string; name: string | null; startDate: string }>
  >()

  private assignAnswer(
    method: string,
    path: string,
    body: Record<string, unknown>,
  ): { status?: number; json: unknown } | null {
    const m =
      /^\/v1\/coach\/programs\/([^/]+)\/(assignable|assign|clients|publish-changes)(?:\/([^/]+)\/remove)?$/.exec(
        path,
      )
    const program = this.programs.find((p) => p.id === m?.[1])
    if (!m || !program) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
    const on = this.trainings.get(program.id) ?? []
    const save = (next: typeof on) => {
      this.trainings.set(program.id, next)
      program.activeClients = next.length
    }
    if (method === 'GET' && m[2] === 'assignable') {
      const mine =
        this.role === 'head_coach' ? this.active() : this.active().filter((c) => c.coach?.userId === 'u1')
      return {
        json: {
          clients: mine.map((c) => ({
            userId: c.userId,
            name: c.name,
            coachUserId: c.coach?.userId ?? null,
            currentProgram: null,
            plannedAfter: 0,
          })),
        },
      }
    }
    if (method === 'POST' && m[2] === 'assign') {
      const ids = (body.clientIds as string[] | undefined) ?? []
      const added = ids.map((userId) => ({
        trainingId: `t${this.next++}`,
        userId,
        name: this.clients.find((c) => c.userId === userId)?.name ?? null,
        startDate: String(body.startDate),
      }))
      save([...on, ...added])
      return { status: 201, json: { batch: 'b1', assigned: ids.length } }
    }
    if (method === 'GET' && m[2] === 'clients') {
      return { json: { clients: on.map((t) => ({ ...t, week: 1, ofWeeks: program.weeks, progress: 0 })) } }
    }
    if (method === 'POST' && m[2] === 'clients' && m[3]) {
      save(on.filter((t) => t.trainingId !== m[3]))
      return { status: 204, json: null }
    }
    if (method === 'POST' && m[2] === 'publish-changes')
      return { json: { clients: on.length, updated: on.length } }
    return null
  }

  /** Programs: list, one, create, change, copy, archive and restore. */
  private programAnswer(
    method: string,
    path: string,
    url: URL,
    body: Record<string, unknown>,
  ): { status?: number; json: unknown } | null {
    const missing = { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
    if (method === 'GET' && path === '/v1/coach/programs') return { json: this.programList(url) }
    const one = /^\/v1\/coach\/programs\/([^/]+)(?:\/(copy|archive|restore))?$/.exec(path)
    if (method === 'POST' && path === '/v1/coach/programs') {
      const made = PROGRAM({
        id: `p${100 + this.next++}`,
        name: String(body.name),
        description: typeof body.description === 'string' ? body.description : null,
        type: body.type === 'live' ? 'live' : 'standard',
        level: (body.level as ProgramCard['level'] | undefined) ?? 'all',
        weeks: body.type === 'live' ? null : 1,
        daysPerWeek: null,
        createdAt: new Date().toISOString(),
      })
      this.programs.unshift(made)
      return { status: 201, json: { program: this.programDetail(made) } }
    }
    if (!one?.[1]) return null
    const found = this.programs.find((x) => x.id === one[1])
    if (!found) return missing
    if (method === 'GET' && !one[2]) return { json: { program: this.programDetail(found) } }
    if (method === 'PATCH' && !one[2]) {
      Object.assign(
        found,
        Object.fromEntries(
          Object.entries(body).filter(([k]) => ['name', 'description', 'level'].includes(k)),
        ),
      )
      return { json: { program: this.programDetail(found) } }
    }
    if (method === 'POST' && one[2] === 'archive') {
      found.archived = true
      return { status: 204, json: null }
    }
    if (method === 'POST' && one[2] === 'restore') {
      found.archived = false
      return { status: 204, json: null }
    }
    if (method === 'POST' && one[2] === 'copy') {
      const copy = {
        ...found,
        id: `p${100 + this.next++}`,
        name: `Copy of ${found.name}`.slice(0, 80),
        activeClients: 0,
        clientInitials: [],
        canEdit: true,
      }
      this.programs.unshift(copy)
      return { status: 201, json: { program: this.programDetail(copy) } }
    }
    return null
  }

  /** The answer to one request, or null when there is none (the caller then answers 404). */
  /** The tasks routes (D09.3, spec section 7.1), kept in memory. */
  private taskAnswer(
    method: string,
    path: string,
    url: URL,
    body: Record<string, unknown>,
  ): { status?: number; json: unknown } {
    const missing = { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
    const counts = () => ({
      todo: this.tasks.filter((t) => t.status === 'todo').length,
      done: this.tasks.filter((t) => t.status === 'done').length,
    })
    if (method === 'GET' && path === '/v1/coach/dashboard/tasks') {
      const status = url.searchParams.get('status') ?? 'todo'
      const rows = this.tasks.filter((t) => t.status === status)
      return { json: { tasks: rows, counts: counts(), total: rows.length } }
    }
    if (method === 'POST' && path === '/v1/coach/dashboard/tasks/status') {
      const ids = (body.ids as string[] | undefined) ?? []
      const done = body.done === true
      for (const t of this.tasks)
        if (ids.includes(t.id))
          Object.assign(t, { status: done ? 'done' : 'todo', doneAt: done ? new Date().toISOString() : null })
      return { json: { updated: ids.length } }
    }
    if (method === 'POST' && path === '/v1/coach/dashboard/tasks') {
      const clientId = typeof body.clientId === 'string' ? body.clientId : null
      const named = clientId ? this.clients.find((c) => c.userId === clientId) : undefined
      const task: DashboardTask = {
        id: `task-${this.next++}`,
        kind: 'manual',
        text: typeof body.text === 'string' ? body.text.trim() : '',
        dueDate: typeof body.dueDate === 'string' ? body.dueDate : null,
        client: named ? { userId: named.userId, name: named.name } : null,
        formerClient: false,
        status: body.done === true ? 'done' : 'todo',
        doneAt: body.done === true ? new Date().toISOString() : null,
        createdAt: new Date().toISOString(),
      }
      this.tasks.unshift(task)
      return { json: task }
    }
    const one = /^\/v1\/coach\/dashboard\/tasks\/([^/]+)$/.exec(path)
    const found = one?.[1] ? this.tasks.find((t) => t.id === one[1]) : undefined
    if (!found) return missing
    if (method === 'PATCH') {
      if (typeof body.text === 'string') found.text = body.text.trim()
      if (body.dueDate !== undefined) found.dueDate = typeof body.dueDate === 'string' ? body.dueDate : null
      return { json: found }
    }
    if (method === 'DELETE') {
      this.tasks = this.tasks.filter((t) => t !== found)
      return { json: found }
    }
    return missing
  }


  /** The admin's Gyms page (CW-ADR-052): the list with a status filter and search, one gym's summary, onboarding. */
  private adminAnswer(method: string, path: string, url: URL, body: Record<string, unknown>): { status?: number; json: unknown } | null {
    if (!this.admin) return { status: 403, json: { error: { code: 'FORBIDDEN', message: 'x' } } }
    const base = '/v1/coach/admin/gyms'
    if (method === 'GET' && path === base) {
      const status = url.searchParams.get('status') ?? 'all'
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const shown = this.adminGyms.filter(
        (g) => (status === 'all' || g.status === status) && (!q || `${g.name} ${g.city ?? ''}`.toLowerCase().includes(q)),
      )
      return { json: { gyms: shown, total: shown.length, counts: adminCounts(this.adminGyms) } }
    }
    if (method === 'GET' && path === `${base}/name-check`)
      return { json: { taken: this.adminGyms.some((g) => g.name === url.searchParams.get('name')) } }
    if (method === 'POST' && path === base) {
      const gym = body.gym as { name: string; area: string; city: string }
      const head = body.headCoach as { firstName: string; lastName: string; email: string } | undefined
      const id = `g${this.adminGyms.length + 1}`
      const invite = head
        ? { id: `i-${id}`, name: `${head.firstName} ${head.lastName}`, email: head.email, sentAt: '2026-11-27T05:00:00Z', expiresAt: '2026-12-04T05:00:00Z' }
        : null
      this.adminGyms.unshift({
        id,
        name: gym.name,
        createdAt: '2026-11-27T05:00:00Z',
        status: head ? 'pending' : 'none',
        area: gym.area,
        city: gym.city,
        coaches: 0,
        clients: 0,
        openInvites: head ? 1 : 0,
        headCoach: null,
        invite,
      })
      if (!invite) return { status: 201, json: { gym: { id, name: gym.name } } }
      const invitation: Invitation = {
        id: invite.id,
        email: invite.email,
        invitedName: invite.name,
        role: 'head_coach',
        status: 'pending',
        sentAt: invite.sentAt,
        expiresAt: invite.expiresAt,
        resendCount: 0,
      }
      return { status: 201, json: { gym: { id, name: gym.name }, invitation, delivery: 'link', inviteLink: `http://localhost/accept-invite?token=e2e-${id}` } }
    }
    const one = /^\/v1\/coach\/admin\/gyms\/([^/]+)$/.exec(path)
    const found = one ? this.adminGyms.find((g) => g.id === one[1]) : undefined
    if (method === 'GET' && found) {
      const detail: AdminGymDetail = {
        gym: {
          ...found,
          timezone: 'Asia/Kolkata',
          phone: '+91 98200 11223',
          email: null,
          addressLine: null,
          state: 'Maharashtra',
          pinCode: '400053',
          gstin: null,
          headCoach: found.headCoach ? { ...found.headCoach, phone: null, since: found.createdAt, clients: 20 } : null,
        },
        coaches: found.headCoach
          ? [
              { userId: found.headCoach.userId, name: found.headCoach.name, email: found.headCoach.email, role: 'head_coach', clients: 20 },
              { userId: 'u2', name: 'Neha Kapoor', email: 'neha@example.test', role: 'coach', clients: 21 },
            ]
          : [],
        invitations: found.invite
          ? [
              {
                id: found.invite.id,
                email: found.invite.email,
                invitedName: found.invite.name,
                role: 'head_coach',
                status: 'pending',
                sentAt: found.invite.sentAt,
                expiresAt: found.invite.expiresAt,
                resendCount: 0,
              },
            ]
          : [],
      }
      return { json: detail }
    }
    return null
  }

  private answer(
    method: string,
    path: string,
    url: URL,
    body: Record<string, unknown>,
  ): { status?: number; json: unknown } | null {
    const me: Me = this.admin
      ? { user: { id: 'a1', email: 'admin@fitsphere.test', onboardedAt: '2026-10-01T00:00:00Z' }, team: null, admin: true }
      : {
          user: { id: 'u1', email: 'head@example.test', onboardedAt: '2026-10-01T00:00:00Z' },
          team: { id: 'g1', name: 'Iron Gym', role: this.role },
          admin: false,
        }
    if (path.startsWith('/v1/coach/admin/gyms')) return this.adminAnswer(method, path, url, body)
    if (path === '/v1/coach/exercises' && method === 'GET') return { json: this.exerciseSearch(url) }
    // the gym's touchpoint goal (D09.3 S2): any member reads it, the head coach changes it
    if (path === '/v1/coach/gym-settings') {
      if (method === 'GET') return { json: this.gym }
      if (method === 'PATCH') {
        if (this.role !== 'head_coach') return { status: 403, json: { error: { code: 'FORBIDDEN', message: 'x' } } }
        if (typeof body.touchpointWeeklyGoal === 'number') this.gym.touchpointWeeklyGoal = body.touchpointWeeklyGoal
        if (typeof body.weekResetDay === 'number') this.gym.weekResetDay = body.weekResetDay
        return { json: this.gym }
      }
    }
    // the Live feed (D09.3 S3): no client has logged anything in this stand-in
    if (path === '/v1/coach/dashboard/feed' && method === 'GET') return { json: { items: [], nextCursor: null } }
    if (/^\/v1\/coach\/programs\/[^/]+\/(days|weeks)/.test(path))
      return this.builderAnswer(method, path, url, body)
    if (/^\/v1\/coach\/programs\/[^/]+\/(assignable|assign|clients|publish-changes)/.test(path))
      return this.assignAnswer(method, path, body)
    if (path.startsWith('/v1/coach/programs')) return this.programAnswer(method, path, url, body)
    if (path.startsWith('/v1/coach/dashboard/tasks')) return this.taskAnswer(method, path, url, body)
    if (method === 'GET') {
      if (path === '/v1/coach/me') return { json: me }
      if (path === '/v1/coach/summary')
        return {
          json: {
            clients: this.active().length,
            coaches: this.role === 'head_coach' ? 3 : null,
            programs: 0,
            needsAttention: 0,
            unreadNotifications: 0,
          } satisfies Summary,
        }
      if (path === '/v1/coach/settings')
        return {
          json: {
            email: 'head@example.test',
            displayName: 'Rahul Mehra',
            theme: 'system',
            weightUnit: 'kg',
            timeZone: 'Asia/Kolkata',
            photoUrl: null,
          } satisfies Settings,
        }
      if (path === '/v1/coach/notifications') return { json: { notifications: [] } }
      if (path === '/v1/coach/invitations/mine') return { json: { invitations: [] } }
      if (path === '/v1/coach/invitations') return { json: { invitations: this.coachInvites } }
      if (path === '/v1/coach/coaches') {
        if (this.role !== 'head_coach')
          return { status: 403, json: { error: { code: 'FORBIDDEN', message: 'x' } } }
        const gone = this.leftCoaches.size
        if (url.searchParams.get('status') === 'deactivated') {
          const left: CoachMember[] = [
            ...[...this.leftCoaches].map(
              (id): CoachMember => ({
                id: `m-${id}`,
                userId: id,
                role: 'coach',
                status: 'deactivated',
                displayName: COACHES[id]?.displayName ?? id,
                email: COACHES[id]?.email ?? '',
                clientCount: 0,
                deactivatedAt: '2026-12-02T08:00:00.000Z',
              }),
            ),
            {
              id: 'm9',
              userId: 'u9',
              role: 'coach',
              status: 'deactivated',
              displayName: 'Priya Nair',
              email: 'priya@example.test',
              clientCount: 0,
              deactivatedAt: '2026-11-12T08:00:00.000Z',
            },
          ]
          return { json: { coaches: left, counts: { active: 3 - gone, deactivated: 1 + gone } } }
        }
        const people: CoachMember[] = [
          {
            id: 'm1',
            userId: 'u1',
            role: 'head_coach',
            status: 'active',
            displayName: 'Rahul Mehra',
            email: 'head@example.test',
            clientCount: 0,
          },
          {
            id: 'm2',
            userId: 'u2',
            role: 'coach',
            status: 'active',
            displayName: 'Neha Kapoor',
            email: 'neha@example.test',
            clientCount: this.active().filter((c) => c.coach?.userId === 'u2').length,
          },
          {
            id: 'm3',
            userId: 'u3',
            role: 'coach',
            status: 'active',
            displayName: 'Arjun Rao',
            email: 'arjun@example.test',
            clientCount: this.active().filter((c) => c.coach?.userId === 'u3').length,
          },
        ]
        const stay = people.filter((m) => !this.leftCoaches.has(m.userId))
        return { json: { coaches: stay, counts: { active: 3 - gone, deactivated: 1 + gone } } }
      }
      const coachClients = /^\/v1\/coach\/coaches\/([^/]+)\/clients$/.exec(path)
      if (coachClients?.[1]) {
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        const limit = Number(url.searchParams.get('limit') ?? 100)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        const rows = this.active().filter(
          (c) => c.coach?.userId === coachClients[1] && (c.name ?? '').toLowerCase().includes(q),
        )
        return {
          json: {
            total: rows.length,
            clients: rows
              .slice(offset, offset + limit)
              .map((c) => ({ userId: c.userId, name: c.name, goal: c.goal, since: c.startedAt })),
          },
        }
      }
      const coachInvited = /^\/v1\/coach\/coaches\/([^/]+)\/invited-clients$/.exec(path)
      if (coachInvited?.[1]) {
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        const rows = this.invited.filter(
          (i) =>
            i.coach?.userId === coachInvited[1] && `${i.name ?? ''} ${i.email}`.toLowerCase().includes(q),
        )
        return {
          json: {
            total: rows.length,
            clients: rows.map((i) => ({
              invitationId: i.invitationId,
              name: i.name,
              email: i.email,
              status: i.status,
              sentAt: i.startedAt,
              expiresAt: i.expiresAt,
            })),
          },
        }
      }
      if (path === '/v1/coach/clients') return { json: this.list(url) }
      if (path === '/v1/coach/clients/counts') {
        const counts: ClientCounts = {
          active: this.active().length,
          invited: this.invited.length,
          archived: this.clients.filter((c) => c.status === 'archived').length,
        }
        return { json: counts }
      }
      // Needs attention (D09.2): nobody has an alert in this stand-in
      if (path === '/v1/coach/dashboard/alerts')
        return {
          json: {
            total: 0,
            all: 0,
            snoozed: 0,
            counts: {
              missed_workouts_in_row: 0,
              training_due: 0,
              no_food_logged: 0,
              training_under_50: 0,
              nutrition_under_50: 0,
              protein_under_target: 0,
              no_weigh_in: 0,
              plan_ends_soon: 0,
            },
            clients: [],
          },
        }
      if (path === '/v1/coach/clients/overview') return { json: this.overview() }
      if (path === '/v1/coach/tags')
        return {
          json: {
            tags: TAGS.map((t) => ({
              ...t,
              clientCount: this.active().filter((c) => c.tags.some((x) => x.id === t.id)).length,
            })),
          },
        }
      const calendar = /^\/v1\/coach\/clients\/([^/]+)\/calendar\/overview$/.exec(path)
      if (calendar?.[1])
        return {
          json: this.calendar(url.searchParams.get('from') ?? AS_OF, url.searchParams.get('to') ?? AS_OF),
        }
      // the workouts and rest days come from the calendar API (CW-ADR-037), the rest from the overview above
      const items = /^\/v1\/coach\/clients\/([^/]+)\/calendar$/.exec(path)
      if (items?.[1] && method === 'GET')
        return { json: { items: this.calendarItems(url.searchParams.get('from') ?? AS_OF, url.searchParams.get('to') ?? AS_OF) } }
      // habits (D08.2): the stand-in has none, so the calendar shows its days as before
      const habits = /^\/v1\/coach\/clients\/([^/]+)\/habits$/.exec(path)
      if (habits?.[1] && method === 'GET') {
        const from = url.searchParams.get('from') ?? AS_OF
        const to = url.searchParams.get('to') ?? AS_OF
        return { json: { from, to, today: AS_OF, timeZone: 'Asia/Kolkata', habits: [], entries: [] } }
      }
      // plans (D08.1): the stand-in has none, so the calendar shows no orange line and no plan band
      const plans = /^\/v1\/coach\/clients\/([^/]+)\/plans$/.exec(path)
      if (plans?.[1] && method === 'GET') return { json: { today: AS_OF, timeZone: 'Asia/Kolkata', plans: [] } }
      const detail = /^\/v1\/coach\/clients\/([^/]+)$/.exec(path)
      const known = detail?.[1] ? this.clients.find((c) => c.userId === detail[1]) : undefined
      if (known) return { json: { client: known, services: this.services.get(known.userId) } }
      const services = /^\/v1\/coach\/clients\/([^/]+)\/services$/.exec(path)
      if (services?.[1]) {
        const s = this.services.get(services[1])
        return s
          ? { json: { services: s } }
          : { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
      }
    }
    if (method === 'PATCH') {
      const services = /^\/v1\/coach\/clients\/([^/]+)\/services$/.exec(path)
      if (services?.[1]) {
        const s = this.services.get(services[1])
        if (!s) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
        const next = { ...s, ...(body as Partial<ClientServices>) }
        this.services.set(services[1], next)
        return { json: { services: next } }
      }
    }
    if (method === 'POST') {
      // Coaches page (D04.2): invite a coach, move a client, deactivate a coach
      if (path === '/v1/coach/invitations') {
        const id = `ci${100 + this.next++}`
        const invitation: Invitation = {
          id,
          email: String(body.email),
          invitedName: `${String(body.firstName)} ${String(body.lastName)}`,
          role: 'coach',
          status: 'pending',
          sentAt: '2026-12-02T05:00:00.000Z',
          expiresAt: '2026-12-09T05:00:00.000Z',
          resendCount: 0,
        }
        this.coachInvites.push(invitation)
        return { status: 201, json: { invitation, delivery: 'link', inviteLink: `https://app.e2e.test/join?token=${id}` } }
      }
      const moveClient = /^\/v1\/coach\/clients\/([^/]+)\/move$/.exec(path)
      if (moveClient?.[1]) {
        const client = this.clients.find((c) => c.userId === moveClient[1])
        const to = typeof body.toCoachUserId === 'string' ? body.toCoachUserId : ''
        if (!client) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
        client.coach = COACHES[to] ?? null
        return { json: { ok: true } }
      }
      const deactivate = /^\/v1\/coach\/coaches\/([^/]+)\/deactivate$/.exec(path)
      if (deactivate?.[1]) {
        const from = deactivate[1]
        const allTo = typeof body.allTo === 'string' ? body.allTo : null
        for (const c of this.clients.filter((x) => x.coach?.userId === from)) c.coach = allTo ? (COACHES[allTo] ?? null) : null
        this.leftCoaches.add(from)
        return { json: { ok: true } }
      }
      if (path === '/v1/coach/clients') {
        const userId = `c${300 + this.next++}`
        const coachId = typeof body.coachUserId === 'string' ? body.coachUserId : 'u1'
        const added = this.build(
          {
            name: `${String(body.firstName)} ${String(body.lastName)}`,
            coach: coachId === 'u2' || coachId === 'u3' ? coachId : null,
            t30: null,
            n30: null,
            next: null,
            touch: 0,
            joined: '2026-11-27',
          },
          userId,
        )
        this.clients.push(added)
        return { status: 201, json: { client: { userId } } }
      }
      if (path === '/v1/coach/client-invitations') {
        const id = `i${100 + this.next++}`
        const coachId = typeof body.coachUserId === 'string' ? body.coachUserId : null
        const name = `${String(body.firstName)} ${String(body.lastName)}`
        const row = this.invitation(id, name, String(body.email), coachId === 'u2' ? 'u2' : null, 'pending')
        row.startedAt = '2026-11-27T05:00:00.000Z'
        row.expiresAt = '2026-12-04T05:00:00.000Z'
        this.invited.push(row)
        const invitation: ClientInvitation = {
          id,
          email: row.email,
          invitedName: name,
          coachUserId: coachId,
          status: 'pending',
          sentAt: row.startedAt,
          expiresAt: row.expiresAt,
          resendCount: 0,
          services: body.services as ClientServices,
        }
        return {
          status: 201,
          json: { invitation, delivery: 'link', inviteLink: `https://app.e2e.test/join?token=${id}` },
        }
      }
      const inv = /^\/v1\/coach\/client-invitations\/([^/]+)\/(resend|cancel|simulate-accept)$/.exec(path)
      if (inv?.[1] && inv[2]) {
        const row = this.invited.find((i) => i.invitationId === inv[1])
        if (!row) return { status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }
        if (inv[2] === 'resend') {
          row.status = 'pending'
          row.resendCount += 1
          return {
            json: {
              invitation: { id: row.invitationId, status: 'pending', expiresAt: row.expiresAt },
              delivery: 'link',
              inviteLink: `https://app.e2e.test/join?token=${row.invitationId}-again`,
            },
          }
        }
        this.invited = this.invited.filter((i) => i !== row)
        if (inv[2] === 'cancel') return { json: { ok: true } }
        const userId = `c${200 + this.next++}`
        const added = this.build(
          {
            name: row.name ?? row.email,
            coach: row.coach?.userId === 'u2' ? 'u2' : null,
            t30: null,
            n30: null,
            next: null,
            touch: 0,
            joined: '2026-11-27',
          },
          userId,
        )
        this.clients.push(added)
        return { json: { client: { userId } } }
      }
      const move = /^\/v1\/coach\/clients\/([^/]+)\/move$/.exec(path)
      if (move?.[1]) {
        const c = this.clients.find((x) => x.userId === move[1])
        const to = typeof body.toCoachUserId === 'string' ? COACHES[body.toCoachUserId] : undefined
        if (!c || !to) return { status: 400, json: { error: { code: 'INVALID_COACH', message: 'x' } } }
        c.coach = to
        return { json: { ok: true } }
      }
    }
    return null
  }

  /** A calendar like the board's: Upper, Lower, nothing, Upper, Engine, rest, nothing; past workouts done, one missed a week. */
  private calendar(from: string, to: string): ClientCalendar {
    const names = ['Upper A', 'Lower A', null, 'Upper B', 'Conditioning', 'Rest', null]
    const activities: CalendarActivity[] = []
    for (let n = daysBetween(from, '1970-01-01'); n <= daysBetween(to, '1970-01-01'); n++) {
      const day = new Date(n * DAY).toISOString().slice(0, 10)
      const name = names[(new Date(n * DAY).getUTCDay() + 6) % 7]
      if (!name) continue
      const past = day < AS_OF
      const base = {
        id: `a-${day}`,
        day,
        position: 0,
        title: name,
        movedFromDay: null,
        coachNote: null,
        trainingId: 't1',
        commentCount: n % 4 === 0 ? 1 : 0,
        state: 'published' as const,
      }
      if (name === 'Rest') {
        activities.push({
          ...base,
          type: 'rest',
          title: null,
          coachNote: 'Walk 8,000 steps',
          status: 'planned',
          exercises: [],
        })
        continue
      }
      const exercises = [
        {
          id: `${day}-1`,
          label: 'A1',
          block: 'main' as const,
          name: 'Bench press',
          supersetGroup: 1,
          setCount: 4,
          reps: 8,
          weightKg: 60,
        },
        {
          id: `${day}-2`,
          label: 'A2',
          block: 'main' as const,
          name: 'Bent-over row',
          supersetGroup: 1,
          setCount: 4,
          reps: 10,
          weightKg: 40,
        },
        {
          id: `${day}-3`,
          label: 'B',
          block: 'main' as const,
          name: 'Incline DB press',
          supersetGroup: null,
          setCount: 3,
          reps: 10,
          weightKg: 16,
        },
      ]
      activities.push({
        ...base,
        type: 'workout',
        status: past ? (n % 7 === 0 ? 'missed' : 'done') : 'planned',
        exercises,
      })
    }
    return { from, to, today: AS_OF, timeZone: 'Asia/Kolkata', visibleFrom: null, visibleTo: null, activities, trainings: [{ id: 't1', programName: 'Fat loss block', startDate: '2026-10-05' }] }
  }

  /** The same days as calendar(), as the calendar API returns its workouts and rest days. */
  private calendarItems(from: string, to: string): CalendarItem[] {
    return this.calendar(from, to).activities.flatMap((a): CalendarItem[] => {
      if (a.type !== 'workout' && a.type !== 'rest') return []
      const common = {
        id: a.id,
        day: a.day,
        position: a.position,
        status: a.status,
        state: a.state,
        deleted: false,
        updatedAt: `${a.day}T00:00:00.000Z`,
      }
      if (a.type === 'rest')
        return [
          { ...common, type: 'rest', title: 'Rest day', content: { kind: 'rest', coachNote: a.coachNote } },
        ]
      return [
        {
          ...common,
          type: 'workout',
          title: a.title ?? 'Workout',
          content: {
            kind: 'workout',
            name: a.title ?? 'Workout',
            coachNote: a.coachNote,
            warmup: null,
            cooldown: null,
            exercises: a.exercises.map((e, position) => ({
              position,
              label: e.label ?? 'A',
              block: e.block,
              exercise: {
                code: 'x',
                customId: null,
                name: e.name,
                logType: null,
                equipment: null,
                videoUrl: null,
              },
              pattern: null,
              supersetGroup: e.supersetGroup,
              supersetWithNext: false,
              perSide: false,
              note: null,
              sets: Array.from({ length: e.setCount }, () => ({
                reps: e.reps,
                weightGrams: e.weightKg === null ? null : e.weightKg * 1000,
                rpe: null,
                tempo: null,
                restSeconds: null,
                durationSeconds: null,
                distanceMetres: null,
                note: null,
              })),
            })),
          },
        },
      ]
    })
  }

  /** The handler to give to page.route for the API's address. */
  handler = async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const url = new URL(request.url())
    this.calls.push(`${request.method()} ${url.pathname}${url.search}`)
    const body = readBody(request)
    const answer = this.answer(request.method(), url.pathname, url, body)
    if (!answer) {
      this.unhandled.push(`${request.method()} ${url.pathname}`)
      return route.fulfill({
        status: 404,
        headers: { ...CORS, 'content-type': 'application/json' },
        body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'x' } }),
      })
    }
    if (answer.status === 204) return route.fulfill({ status: 204, headers: CORS })
    return route.fulfill({
      status: answer.status ?? 200,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: JSON.stringify(answer.json),
    })
  }

  /** Starts answering for the API's address on this page. */
  async attach(page: Page) {
    await page.route(`${API}/**`, this.handler)
  }

  names(): string[] {
    return this.active().map((c) => c.name ?? '')
  }
}
