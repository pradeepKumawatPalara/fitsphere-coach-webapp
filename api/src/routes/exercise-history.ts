import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient } from './client-access.ts'
import { readLogged } from './calendar-results.ts'

// GET /v1/coach/clients/:clientId/exercise-history (task D07.4, read only, CW-D-26 🟡 Proposed): search what one client
// has logged, for the "Search workout history & metrics" dialog of board "02c". The phone keeps its log in
// app.workouts (read through coach_read.workouts, CW-ADR-028). Nothing is written.
//
// One call answers the three tabs: the counts of all three, and the page of the tab asked for.
//   exercises: each time a matching exercise was logged (date, workout title, sets, the best set marked)
//   workouts : the workouts that held a match
//   metrics  : per exercise, best set, estimated 1-rep max, sessions, top weight first and last
// Matching and maths are here, not in the browser, so the phone can reuse them (CW-ADR-026 decision 1).
//
// Differences from the proposal, to be confirmed: matching is done in this code with the edit-distance rule of the
// board (not pg_trgm, which needs a database extension), over the client's latest 1000 logged workouts. The workout
// title comes from the calendar workout of the same day (the n-th logged goes with the n-th planned, as in
// calendar-results.ts). The board's prescription line and exercise letter are not returned: matching a logged exercise
// to its plan item has the same open point as D07.1 (the phone does not yet send the plan item).
//
// The search text is in the query string; the request log has no query (app.ts), and nothing here logs it.

const uuid = z.uuid()

const query = z.object({
  q: z.string().trim().max(80).default(''),
  exact: z
    .enum(['0', '1'])
    .default('0')
    .transform((v) => v === '1'),
  tab: z.enum(['exercises', 'workouts', 'metrics']).default('exercises'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(5000).default(0),
})

const MAX_WORKOUTS = 1000

const SYNONYMS: Record<string, string> = {
  db: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
  rdl: 'romanian deadlift',
  ohp: 'overhead press',
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

function distance(a: string, b: string): number {
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = cur
  }
  return prev[b.length] ?? 0
}

/** Does one typed word match one word of an exercise name (inside it, or a typo of it)? */
function wordHit(token: string, nameWords: string[]): boolean {
  return nameWords.some(
    (w) =>
      w.includes(token) ||
      (token.length >= 3 && distance(token, w.slice(0, token.length)) <= (token.length >= 6 ? 2 : 1)) ||
      (token.length >= 4 && distance(token, w) <= 2),
  )
}

/**
 * The search rule of board 02c. Exact: the whole name equals the text, ignoring case. Close (default): every typed
 * word (abbreviations such as "db" expanded) must match a word of the name, typos allowed, so "dumble" finds every
 * dumbbell exercise. No text matches everything.
 */
export function nameMatches(name: string, text: string, exact: boolean): boolean {
  const typed = text.trim()
  const tokens = words(typed)
    .map((t) => SYNONYMS[t] ?? t)
    .join(' ')
    .split(' ')
    .filter(Boolean)
  if (tokens.length === 0) return true
  if (exact) return name.trim().toLowerCase() === typed.toLowerCase()
  const nameWords = words(name)
  return tokens.every((t) => wordHit(t, nameWords))
}

/** Estimated 1-rep max (Epley, CW-ADR-026): weight × (1 + reps ÷ 30), in the unit of the weight. */
export const epley = (weight: number, reps: number) => weight * (1 + reps / 30)

type Set = { reps: number | null; weightGrams: number | null; seconds: number | null }

/** The set with the highest estimate among those with a weight and reps; null when there is none. */
export function bestSetIndex(sets: Set[]): number | null {
  let at: number | null = null
  let top = -1
  sets.forEach((s, i) => {
    if (s.weightGrams === null || s.weightGrams <= 0 || s.reps === null || s.reps <= 0) return
    const v = epley(s.weightGrams, s.reps)
    if (v > top) {
      top = v
      at = i
    }
  })
  return at
}

type Occurrence = { day: string; workoutTitle: string | null; name: string; sets: Set[] }

const key = (name: string) => name.trim().toLowerCase()

export function metricsOf(occurrences: Occurrence[]) {
  // oldest first, so "first" and "last" are in order
  const ordered = occurrences.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const byName = new Map<string, Occurrence[]>()
  for (const o of ordered) byName.set(key(o.name), [...(byName.get(key(o.name)) ?? []), o])
  return [...byName.values()]
    .map((list) => {
      let best: { weightGrams: number; reps: number; day: string; estimate: number } | null = null
      const tops: number[] = []
      for (const o of list) {
        const top = Math.max(0, ...o.sets.map((s) => s.weightGrams ?? 0))
        if (top > 0) tops.push(top)
        for (const s of o.sets) {
          if (s.weightGrams === null || s.weightGrams <= 0 || s.reps === null || s.reps <= 0) continue
          const estimate = epley(s.weightGrams, s.reps)
          if (!best || estimate > best.estimate) best = { weightGrams: s.weightGrams, reps: s.reps, day: o.day, estimate }
        }
      }
      const first = list[0] as Occurrence
      const last = list[list.length - 1] as Occurrence
      return {
        name: last.name,
        sessions: list.length,
        firstDay: first.day,
        lastDay: last.day,
        bestSet: best ? { weightGrams: best.weightGrams, reps: best.reps, day: best.day } : null,
        estimatedOneRepMaxGrams: best ? Math.round(best.estimate) : null,
        topWeightFirstGrams: tops[0] ?? null,
        topWeightLastGrams: tops[tops.length - 1] ?? null,
      }
    })
    .sort((a, b) => (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.name.localeCompare(b.name)))
}

export function registerExerciseHistoryRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { clientId: string }; Querystring: Record<string, string> }>(
    '/v1/coach/clients/:clientId/exercise-history',
    { config: { access: 'member' } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const client = uuid.safeParse(request.params.clientId)
      if (!client.success) throw new ApiError('NOT_FOUND')
      const parsed = query.safeParse(request.query)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const { q, exact, tab, limit, offset } = parsed.data

      const result = await deps.db.run(
        async (db) => {
          await accessibleClient(db, client.data, membership.role === 'head_coach' ? null : account.id)
          const logged = (
            await db.query<{ day: string; exercises: unknown }>(
              `select day::text as day, exercises from coach_read.workouts
                where client_user_id = $1
                order by day desc, recorded_at desc, id desc limit $2`,
              [client.data, MAX_WORKOUTS],
            )
          ).rows
          if (logged.length === 0) return { occurrences: [] as Occurrence[], workouts: [] as Array<{ day: string; title: string | null; names: string[] }> }

          // titles of the calendar workouts on those days, in the order the results drawer pairs them
          const from = logged[logged.length - 1]?.day
          const to = logged[0]?.day
          const planned = (
            await db.query<{ day: string; title: string | null }>(
              `select day::text as day, title from coach.calendar_activities
                where client_user_id = $1 and type = 'workout' and deleted_at is null and day between $2::date and $3::date
                order by day, position, created_at, id`,
              [client.data, from, to],
            )
          ).rows
          const titles = new Map<string, Array<string | null>>()
          for (const p of planned) titles.set(p.day, [...(titles.get(p.day) ?? []), p.title])

          // logged workouts of one day, oldest first, are paired with the planned ones in order
          const perDay = new Map<string, typeof logged>()
          for (const row of logged.slice().reverse()) perDay.set(row.day, [...(perDay.get(row.day) ?? []), row])

          const occurrences: Occurrence[] = []
          const workouts: Array<{ day: string; title: string | null; names: string[] }> = []
          for (const [day, rows] of perDay) {
            rows.forEach((row, i) => {
              const title = titles.get(day)?.[i] ?? null
              const names: string[] = []
              for (const e of readLogged(row.exercises)) {
                if (!nameMatches(e.name, q, exact)) continue
                occurrences.push({ day, workoutTitle: title, name: e.name, sets: e.sets })
                names.push(e.name)
              }
              if (names.length > 0) workouts.push({ day, title, names })
            })
          }
          const newestFirst = <T extends { day: string }>(list: T[]) =>
            list.slice().sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
          return { occurrences: newestFirst(occurrences), workouts: newestFirst(workouts) }
        },
        membership.gymId,
        account.id,
      )

      const metrics = metricsOf(result.occurrences)
      const page = <T>(list: T[]) => ({ items: list.slice(offset, offset + limit), hasMore: list.length > offset + limit })
      const shown =
        tab === 'exercises'
          ? page(
              result.occurrences.map((o) => ({
                day: o.day,
                workoutTitle: o.workoutTitle,
                name: o.name,
                sets: o.sets,
                bestSetIndex: o.sets.length > 1 ? bestSetIndex(o.sets) : null,
              })),
            )
          : tab === 'workouts'
            ? page(result.workouts)
            : page(metrics)

      void reply.header('cache-control', 'private, no-store')
      return {
        tab,
        counts: { exercises: result.occurrences.length, workouts: result.workouts.length, metrics: metrics.length },
        ...shown,
      }
    },
  )
}
