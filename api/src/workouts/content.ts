import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'

// The content of one workout, shared by program workouts (coach.workout_templates) and client calendar workouts
// (coach.calendar_activities), Programs slice P2, CW-ADR-037, spec docs/specs/D08-programs.md section 5.3.
//
// - Only real exercises: a FitSphere code that exists, or a custom exercise of the caller's gym. The name always
//   comes from the library, never from the browser.
// - Letters (A1, A2, B) are worked out here from the order, per block, never sent by the browser.
// - Weight comes in the coach's unit and is stored in grams.

const LB_GRAMS = 453.59237

const text = (max: number) => z.string().trim().max(max)
const optionalText = (max: number) => text(max).nullable().optional()

const setSchema = z.strictObject({
  reps: z.number().int().min(1).max(200).nullable().optional(),
  weight: z.number().min(0.1).max(1000).nullable().optional(),
  rpe: z.number().min(1).max(10).multipleOf(0.5).nullable().optional(),
  tempo: z.string().trim().max(10).nullable().optional(),
  restSeconds: z.number().int().min(0).max(3600).nullable().optional(),
  durationSeconds: z.number().int().min(1).max(86400).nullable().optional(),
  distanceMetres: z.number().int().min(1).max(500000).nullable().optional(),
  note: optionalText(200),
})

const exerciseSchema = z.strictObject({
  exercise: z.union([
    z.strictObject({ code: z.string().trim().min(1).max(120) }),
    z.strictObject({ customId: z.uuid() }),
  ]),
  pattern: optionalText(40),
  block: z.enum(['main', 'conditioning']).default('main'),
  supersetWithNext: z.boolean().default(false),
  perSide: z.boolean().default(false),
  note: optionalText(500),
  sets: z.array(setSchema).min(1).max(20),
})

export const workoutInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  coachNote: optionalText(1000),
  warmup: optionalText(1000),
  cooldown: optionalText(1000),
  weightUnit: z.enum(['kg', 'lb']).default('kg'),
  exercises: z.array(exerciseSchema).max(30),
})
export type WorkoutInput = z.input<typeof workoutInputSchema>

export type WorkoutSet = {
  reps: number | null
  weightGrams: number | null
  rpe: number | null
  tempo: string | null
  restSeconds: number | null
  durationSeconds: number | null
  distanceMetres: number | null
  note: string | null
}

export type WorkoutExercise = {
  position: number
  label: string
  block: 'main' | 'conditioning'
  exercise: {
    code: string | null
    customId: string | null
    name: string
    logType: string | null
    equipment: string | null
    videoUrl: string | null
  }
  pattern: string | null
  supersetGroup: number | null
  supersetWithNext: boolean
  perSide: boolean
  note: string | null
  sets: WorkoutSet[]
}

/** A workout as stored and returned: names from the library, letters worked out. */
export type WorkoutContent = {
  name: string
  coachNote: string | null
  warmup: string | null
  cooldown: string | null
  exercises: WorkoutExercise[]
}

const orNull = (v: string | null | undefined) => (v && v.trim() !== '' ? v.trim() : null)

/** Letters per block: a run linked as a superset shares a letter and is numbered (A1, A2); a lone one is "B". */
export function letterExercises<T extends { block: 'main' | 'conditioning'; supersetWithNext: boolean }>(
  items: T[],
): Array<T & { label: string; supersetGroup: number | null }> {
  const out: Array<T & { label: string; supersetGroup: number | null }> = []
  for (const block of ['main', 'conditioning'] as const) {
    const inBlock = items.map((item, index) => ({ item, index })).filter((x) => x.item.block === block)
    let letter = 0
    let group = 0
    let i = 0
    while (i < inBlock.length) {
      // the run: this one and every following one while the previous says "superset with next"
      let end = i
      while (end < inBlock.length - 1 && inBlock[end]?.item.supersetWithNext) end += 1
      const char = String.fromCharCode(65 + (letter % 26))
      const run = inBlock.slice(i, end + 1)
      if (run.length > 1) group += 1
      run.forEach((x, n) => {
        // the last one of a run, and a lone one, never point to a next one
        const last = n === run.length - 1
        out[x.index] = {
          ...x.item,
          supersetWithNext: !last,
          label: run.length > 1 ? `${char}${n + 1}` : char,
          supersetGroup: run.length > 1 ? group : null,
        }
      })
      letter += 1
      i = end + 1
    }
  }
  return out
}

type LibraryRow = {
  code: string
  name: string
  log_type: string
  equipment: string | null
  video_url: string | null
}
type CustomRow = { id: string; name: string; equipment: string | null; video_url: string | null }

/** Checks every exercise is real and returns the stored form. Throws VALIDATION_FAILED when one is not. */
export async function resolveWorkout(q: Queryable, raw: unknown): Promise<WorkoutContent> {
  const parsed = workoutInputSchema.safeParse(raw)
  if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
  const input = parsed.data
  const codes = [...new Set(input.exercises.flatMap((e) => ('code' in e.exercise ? [e.exercise.code] : [])))]
  const customIds = [
    ...new Set(input.exercises.flatMap((e) => ('customId' in e.exercise ? [e.exercise.customId] : []))),
  ]

  const library = new Map<string, LibraryRow>()
  if (codes.length > 0) {
    const rows = await q.query<LibraryRow>(
      'select code, name, log_type, equipment, video_url from coach_read.exercise_library where code = any($1::text[])',
      [codes],
    )
    for (const r of rows.rows) library.set(r.code, r)
  }
  const custom = new Map<string, CustomRow>()
  if (customIds.length > 0) {
    // row level security: only the caller's gym's custom exercises are visible
    const rows = await q.query<CustomRow>(
      'select id, name, equipment, video_url from coach.exercises where id = any($1::uuid[])',
      [customIds],
    )
    for (const r of rows.rows) custom.set(r.id, r)
  }
  if (library.size !== codes.length || custom.size !== customIds.length)
    throw new ApiError('VALIDATION_FAILED')

  const toGrams = (w: number | null | undefined) =>
    w === null || w === undefined ? null : Math.round(input.weightUnit === 'lb' ? w * LB_GRAMS : w * 1000)

  const lettered = letterExercises(input.exercises)
  return {
    name: input.name,
    coachNote: orNull(input.coachNote),
    warmup: orNull(input.warmup),
    cooldown: orNull(input.cooldown),
    exercises: lettered.map((e, position) => {
      const lib = 'code' in e.exercise ? library.get(e.exercise.code) : undefined
      const own = 'customId' in e.exercise ? custom.get(e.exercise.customId) : undefined
      return {
        position,
        label: e.label,
        block: e.block,
        exercise: lib
          ? {
              code: lib.code,
              customId: null,
              name: lib.name.slice(0, 80),
              logType: lib.log_type,
              equipment: lib.equipment,
              videoUrl: lib.video_url,
            }
          : {
              code: null,
              customId: own?.id ?? null,
              name: (own?.name ?? '').slice(0, 80),
              logType: null,
              equipment: own?.equipment ?? null,
              videoUrl: own?.video_url ?? null,
            },
        pattern: orNull(e.pattern),
        supersetGroup: e.supersetGroup,
        supersetWithNext: e.supersetWithNext,
        perSide: e.perSide,
        note: orNull(e.note),
        sets: e.sets.map((s) => ({
          reps: s.reps ?? null,
          weightGrams: toGrams(s.weight),
          rpe: s.rpe ?? null,
          tempo: orNull(s.tempo),
          restSeconds: s.restSeconds ?? null,
          durationSeconds: s.durationSeconds ?? null,
          distanceMetres: s.distanceMetres ?? null,
          note: orNull(s.note),
        })),
      }
    }),
  }
}

/** Saves the movement patterns the coach wrote, for the gym (an empty one removes it). */
export async function savePatterns(q: Queryable, gymId: string, content: WorkoutContent, sent: unknown) {
  // Only exercises whose pattern field was sent at all change the gym's pattern.
  const sentList = (sent as { exercises?: Array<{ pattern?: unknown }> } | null)?.exercises ?? []
  for (const [i, e] of content.exercises.entries()) {
    if (sentList[i] === undefined || !('pattern' in (sentList[i] ?? {}))) continue
    const key = e.exercise.code
      ? { col: 'exercise_code', value: e.exercise.code }
      : { col: 'custom_exercise_id', value: e.exercise.customId }
    if (e.pattern === null) {
      await q.query(`delete from coach.gym_exercise_patterns where ${key.col} = $1`, [key.value])
    } else {
      await q.query(
        `insert into coach.gym_exercise_patterns (gym_id, ${key.col}, pattern) values ($1, $2, $3)
         on conflict (gym_id, ${key.col}) where ${key.col} is not null do update set pattern = excluded.pattern`,
        [gymId, key.value, e.pattern],
      )
    }
  }
}

type Owner = { kind: 'template'; id: string } | { kind: 'activity'; id: string }

/** An exercise's identity for matching: the library code, or the gym's own exercise id. */
const identityOf = (e: { exercise: { code: string | null; customId: string | null } }) =>
  e.exercise.code !== null ? `code:${e.exercise.code}` : `custom:${e.exercise.customId ?? ''}`

/**
 * The id each new exercise gets. An exercise keeps the id of the existing one with the same identity (the n-th Bench
 * Press takes the n-th existing Bench Press), so what hangs on that id survives an edit: the client's marks and
 * comments in the phone's progress (keyed by workout_exercises.id), and the coach's reactions. A new exercise gets a
 * new id; an existing one the coach removed is not matched and is deleted.
 */
export function matchExerciseIds(
  existing: Array<{ id: string; exercise_code: string | null; custom_exercise_id: string | null }>,
  incoming: Array<{ exercise: { code: string | null; customId: string | null } }>,
  newId: () => string = randomUUID,
): string[] {
  const free = new Map<string, string[]>()
  for (const row of existing) {
    const key = identityOf({ exercise: { code: row.exercise_code, customId: row.custom_exercise_id } })
    free.set(key, [...(free.get(key) ?? []), row.id])
  }
  return incoming.map((e) => free.get(identityOf(e))?.shift() ?? newId())
}

/**
 * Replaces the normalised exercises and sets of a template or a (published) calendar item. Exercises that stay keep
 * their ids (see matchExerciseIds); their other fields and their sets are rewritten.
 */
export async function writeExercises(q: Queryable, gymId: string, owner: Owner, content: WorkoutContent) {
  const ownerCol = owner.kind === 'template' ? 'workout_id' : 'activity_id'
  const existing = (
    await q.query<{ id: string; exercise_code: string | null; custom_exercise_id: string | null }>(
      `select id, exercise_code, custom_exercise_id from coach.workout_exercises where ${ownerCol} = $1 order by position`,
      [owner.id],
    )
  ).rows
  const ids = matchExerciseIds(existing, content.exercises)
  // Removed exercises go (their sets and comments cascade); the kept ones are moved out of the way of the unique
  // (owner, position) index and then written back in their new place.
  await q.query(`delete from coach.workout_exercises where ${ownerCol} = $1 and id <> all($2::uuid[])`, [owner.id, ids])
  if (ids.length === 0) return
  await q.query(`update coach.workout_exercises set position = position + 1000 where ${ownerCol} = $1`, [owner.id])
  await q.query('delete from coach.exercise_sets where workout_exercise_id = any($1::uuid[])', [ids])
  const col = <K extends keyof WorkoutExercise>(k: K) => content.exercises.map((e) => e[k])
  await q.query(
    `insert into coach.workout_exercises (id, gym_id, ${ownerCol}, position, label, block, exercise_code, custom_exercise_id,
       exercise_name, superset_group, coach_note, demo_video_url)
     select x.id, $2, $3, x.position, x.label, x.block, x.code, x.custom_id, x.name, x.grp, x.note, x.video
       from unnest($1::uuid[], $4::int[], $5::text[], $6::text[], $7::text[], $8::uuid[], $9::text[], $10::smallint[], $11::text[], $12::text[])
         as x(id, position, label, block, code, custom_id, name, grp, note, video)
     on conflict (id) do update set position = excluded.position, label = excluded.label, block = excluded.block,
       exercise_code = excluded.exercise_code, custom_exercise_id = excluded.custom_exercise_id,
       exercise_name = excluded.exercise_name, superset_group = excluded.superset_group,
       coach_note = excluded.coach_note, demo_video_url = excluded.demo_video_url`,
    [
      ids,
      gymId,
      owner.id,
      col('position'),
      col('label'),
      col('block'),
      content.exercises.map((e) => e.exercise.code),
      content.exercises.map((e) => e.exercise.customId),
      content.exercises.map((e) => e.exercise.name),
      col('supersetGroup'),
      col('note'),
      content.exercises.map((e) =>
        e.exercise.videoUrl && /^https?:\/\//.test(e.exercise.videoUrl)
          ? e.exercise.videoUrl.slice(0, 500)
          : null,
      ),
    ],
  )
  const sets = content.exercises.flatMap((e, i) =>
    e.sets.map((s, position) => ({ ...s, position, exerciseId: ids[i] as string, perSide: e.perSide })),
  )
  await q.query(
    `insert into coach.exercise_sets (gym_id, workout_exercise_id, position, reps, weight_grams, tempo, rpe, rest_seconds,
       duration_seconds, distance_metres, per_side, note)
     select $1, x.ex, x.position, x.reps, x.weight, x.tempo, x.rpe, x.rest, x.duration, x.distance, x.per_side, x.note
       from unnest($2::uuid[], $3::int[], $4::int[], $5::int[], $6::text[], $7::numeric[], $8::int[], $9::int[], $10::int[], $11::boolean[], $12::text[])
         as x(ex, position, reps, weight, tempo, rpe, rest, duration, distance, per_side, note)`,
    [
      gymId,
      sets.map((s) => s.exerciseId),
      sets.map((s) => s.position),
      sets.map((s) => s.reps),
      sets.map((s) => s.weightGrams),
      sets.map((s) => s.tempo),
      sets.map((s) => s.rpe),
      sets.map((s) => s.restSeconds),
      sets.map((s) => s.durationSeconds),
      sets.map((s) => s.distanceMetres),
      sets.map((s) => s.perSide),
      sets.map((s) => s.note),
    ],
  )
}

type ExerciseRow = {
  id: string
  position: number
  label: string | null
  block: 'main' | 'conditioning'
  exercise_code: string | null
  custom_exercise_id: string | null
  exercise_name: string
  superset_group: number | null
  coach_note: string | null
  demo_video_url: string | null
  log_type: string | null
  equipment: string | null
  pattern: string | null
}
type SetRow = {
  workout_exercise_id: string
  reps: number | null
  weight_grams: number | null
  tempo: string | null
  rpe: string | null
  rest_seconds: number | null
  duration_seconds: number | null
  distance_metres: number | null
  per_side: boolean
  note: string | null
}

/** Reads the normalised exercises and sets of a template or a calendar item, with each exercise's type and the gym's pattern. */
export async function readExercises(q: Queryable, owner: Owner): Promise<WorkoutExercise[]> {
  const ownerCol = owner.kind === 'template' ? 'workout_id' : 'activity_id'
  const ex = await q.query<ExerciseRow>(
    `select e.id, e.position, e.label, e.block, e.exercise_code, e.custom_exercise_id, e.exercise_name, e.superset_group,
            e.coach_note, e.demo_video_url, l.log_type, coalesce(l.equipment, c.equipment) as equipment, p.pattern
       from coach.workout_exercises e
       left join coach_read.exercise_library l on l.code = e.exercise_code
       left join coach.exercises c on c.id = e.custom_exercise_id
       left join coach.gym_exercise_patterns p on p.gym_id = coach.current_gym_id()
             and (p.exercise_code = e.exercise_code or p.custom_exercise_id = e.custom_exercise_id)
      where e.${ownerCol} = $1 order by e.position`,
    [owner.id],
  )
  if (ex.rows.length === 0) return []
  const sets = await q.query<SetRow>(
    `select workout_exercise_id, reps, weight_grams, tempo, rpe::text as rpe, rest_seconds, duration_seconds, distance_metres, per_side, note
       from coach.exercise_sets where workout_exercise_id = any($1::uuid[]) order by workout_exercise_id, position`,
    [ex.rows.map((r) => r.id)],
  )
  const byExercise = new Map<string, SetRow[]>()
  for (const s of sets.rows)
    byExercise.set(s.workout_exercise_id, [...(byExercise.get(s.workout_exercise_id) ?? []), s])
  const rows = ex.rows
  return rows.map((r, i) => {
    const own = byExercise.get(r.id) ?? []
    const next = rows[i + 1]
    return {
      position: r.position,
      label: r.label ?? '',
      block: r.block,
      exercise: {
        code: r.exercise_code,
        customId: r.custom_exercise_id,
        name: r.exercise_name,
        logType: r.log_type,
        equipment: r.equipment,
        videoUrl: r.demo_video_url,
      },
      pattern: r.pattern,
      supersetGroup: r.superset_group,
      supersetWithNext:
        r.superset_group !== null &&
        next !== undefined &&
        next.superset_group === r.superset_group &&
        next.block === r.block,
      perSide: own.some((s) => s.per_side),
      note: r.coach_note,
      sets: own.map((s) => ({
        reps: s.reps,
        weightGrams: s.weight_grams,
        rpe: s.rpe === null ? null : Number(s.rpe),
        tempo: s.tempo,
        restSeconds: s.rest_seconds,
        durationSeconds: s.duration_seconds,
        distanceMetres: s.distance_metres,
        note: s.note,
      })),
    }
  })
}

/** Saves a program workout's whole content (header and exercises) in the caller's transaction. */
export async function writeTemplate(
  q: Queryable,
  gymId: string,
  templateId: string,
  content: WorkoutContent,
) {
  await q.query(
    'update coach.workout_templates set name = $2, coach_note = $3, warmup_text = $4, cooldown_text = $5 where id = $1',
    [templateId, content.name, content.coachNote, content.warmup, content.cooldown],
  )
  await writeExercises(q, gymId, { kind: 'template', id: templateId }, content)
}

export async function readTemplate(q: Queryable, templateId: string): Promise<WorkoutContent | null> {
  const head = (
    await q.query<{
      name: string
      coach_note: string | null
      warmup_text: string | null
      cooldown_text: string | null
    }>('select name, coach_note, warmup_text, cooldown_text from coach.workout_templates where id = $1', [
      templateId,
    ])
  ).rows[0]
  if (!head) return null
  return {
    name: head.name,
    coachNote: head.coach_note,
    warmup: head.warmup_text,
    cooldown: head.cooldown_text,
    exercises: await readExercises(q, { kind: 'template', id: templateId }),
  }
}
