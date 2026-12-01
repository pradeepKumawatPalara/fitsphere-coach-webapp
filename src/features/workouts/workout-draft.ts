import type { LogType, WorkoutContent, WorkoutInput, WorkoutSet } from '@/lib/api'
import { fieldsFor, weightIn, type SetField } from './prescription'

// The editor's working copy of a workout (board "02d"): text fields stay strings while the coach types; nothing is
// sent until Save. Letters are worked out here the same way the API does, so they update as the coach reorders;
// the API works them out again on save and its answer is what is stored.

export type ExerciseRef = {
  code: string | null
  customId: string | null
  name: string
  logType: LogType | null
  equipment: string | null
}

/** One set as typed: every field a string ('' = empty). */
export type DraftSet = Record<SetField, string>

export type DraftExercise = {
  key: string
  block: 'main' | 'conditioning'
  exercise: ExerciseRef | null
  pattern: string
  supersetWithNext: boolean
  perSide: boolean
  note: string
  /** false: every set the same (`sets[0]` repeated `count` times); true: one row per set. */
  vary: boolean
  count: number
  sets: DraftSet[]
}

export type WorkoutDraft = {
  name: string
  coachNote: string
  warmup: string
  cooldown: string
  exercises: DraftExercise[]
}

let next = 0
export const newKey = () => `x${Date.now().toString(36)}${(next++).toString(36)}`

export const EMPTY_SET: DraftSet = {
  reps: '',
  weight: '',
  rpe: '',
  tempo: '',
  rest: '',
  duration: '',
  distance: '',
}

export function emptyExercise(block: 'main' | 'conditioning'): DraftExercise {
  return {
    key: newKey(),
    block,
    exercise: null,
    pattern: '',
    supersetWithNext: false,
    perSide: false,
    note: '',
    vary: false,
    count: 3,
    sets: [{ ...EMPTY_SET }],
  }
}

export const EMPTY_WORKOUT: WorkoutDraft = {
  name: '',
  coachNote: '',
  warmup: '',
  cooldown: '',
  exercises: [],
}

const str = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v))

function toDraftSet(s: WorkoutSet, unit: 'kg' | 'lb'): DraftSet {
  return {
    reps: str(s.reps),
    weight: s.weightGrams === null ? '' : String(weightIn(s.weightGrams, unit)),
    rpe: str(s.rpe),
    tempo: s.tempo ?? '',
    rest: str(s.restSeconds),
    duration: str(s.durationSeconds),
    distance: str(s.distanceMetres),
  }
}

const sameSet = (a: DraftSet, b: DraftSet) => (Object.keys(a) as SetField[]).every((k) => a[k] === b[k])

/** From what the API returned to what the editor holds. */
export function toDraft(content: WorkoutContent | null | undefined, unit: 'kg' | 'lb'): WorkoutDraft {
  if (!content) return { ...EMPTY_WORKOUT, exercises: [] }
  return {
    name: content.name,
    coachNote: content.coachNote ?? '',
    warmup: content.warmup ?? '',
    cooldown: content.cooldown ?? '',
    exercises: content.exercises.map((e) => {
      const sets = e.sets.map((s) => toDraftSet(s, unit))
      const first = sets[0] ?? { ...EMPTY_SET }
      const vary = sets.some((s) => !sameSet(s, first))
      return {
        key: newKey(),
        block: e.block,
        exercise: {
          code: e.exercise.code,
          customId: e.exercise.customId,
          name: e.exercise.name,
          logType: e.exercise.logType,
          equipment: e.exercise.equipment,
        },
        pattern: e.pattern ?? '',
        supersetWithNext: e.supersetWithNext,
        perSide: e.perSide,
        note: e.note ?? '',
        vary,
        count: Math.max(1, sets.length),
        sets: vary ? sets : [first],
      }
    }),
  }
}

const num = (v: string) => {
  const t = v.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}
const int = (v: string) => {
  const n = num(v)
  return n === null || Number.isNaN(n) ? n : Math.round(n)
}
const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** The sets an exercise will save: the shared row repeated, or each row. */
export function expandSets(e: DraftExercise): DraftSet[] {
  if (e.vary) return e.sets
  const first = e.sets[0] ?? { ...EMPTY_SET }
  return Array.from({ length: e.count }, () => first)
}

export type DraftProblem = { key: string | null; message: string }

/** What stops a save, in the editor's words. Empty when the draft can be saved. */
export function problems(d: WorkoutDraft): DraftProblem[] {
  const out: DraftProblem[] = []
  if (d.name.trim() === '') out.push({ key: null, message: 'Give the workout a name.' })
  if (d.name.trim().length > 80) out.push({ key: null, message: 'Use 80 characters or fewer for the name.' })
  if (d.exercises.length > 30) out.push({ key: null, message: 'A workout can have up to 30 exercises.' })
  for (const e of d.exercises) {
    if (!e.exercise) {
      out.push({ key: e.key, message: 'Pick an exercise from the list, or remove this row.' })
      continue
    }
    const sets = expandSets(e)
    if (sets.length < 1 || sets.length > 20) out.push({ key: e.key, message: 'Use 1 to 20 sets.' })
    const bad = sets.some((s) =>
      (Object.keys(s) as SetField[]).some((k) => k !== 'tempo' && Number.isNaN(num(s[k]))),
    )
    if (bad) out.push({ key: e.key, message: 'Use numbers in the set fields.' })
  }
  return out
}

/** What the editor sends to the API. Only the fields of each exercise's type are sent. */
export function toInput(d: WorkoutDraft, unit: 'kg' | 'lb'): WorkoutInput {
  return {
    name: d.name.trim(),
    coachNote: orNull(d.coachNote),
    warmup: orNull(d.warmup),
    cooldown: orNull(d.cooldown),
    weightUnit: unit,
    exercises: d.exercises.flatMap((e) => {
      if (!e.exercise) return []
      const fields = new Set(fieldsFor(e.exercise.logType))
      return [
        {
          exercise: e.exercise.code ? { code: e.exercise.code } : { customId: e.exercise.customId ?? '' },
          pattern: orNull(e.pattern),
          block: e.block,
          supersetWithNext: e.supersetWithNext,
          perSide: e.perSide,
          note: orNull(e.note),
          sets: expandSets(e).map((s) => ({
            reps: fields.has('reps') ? int(s.reps) : null,
            weight: fields.has('weight') ? num(s.weight) : null,
            rpe: fields.has('rpe') ? num(s.rpe) : null,
            tempo: fields.has('tempo') ? orNull(s.tempo) : null,
            restSeconds: fields.has('rest') ? int(s.rest) : null,
            durationSeconds: fields.has('duration') ? int(s.duration) : null,
            distanceMetres: fields.has('distance') ? int(s.distance) : null,
          })),
        },
      ]
    }),
  }
}

/** A saved workout sent back exactly as it was (Undo after a delete, Paste): weight in kg with no rounding. */
export function contentToInput(content: WorkoutContent): WorkoutInput {
  return {
    name: content.name,
    coachNote: content.coachNote,
    warmup: content.warmup,
    cooldown: content.cooldown,
    weightUnit: 'kg',
    exercises: content.exercises.flatMap((e) => {
      const ref = e.exercise.code
        ? { code: e.exercise.code }
        : e.exercise.customId
          ? { customId: e.exercise.customId }
          : null
      if (!ref) return []
      return [
        {
          exercise: ref,
          pattern: e.pattern,
          block: e.block,
          supersetWithNext: e.supersetWithNext,
          perSide: e.perSide,
          note: e.note,
          sets: e.sets.map((s) => ({
            reps: s.reps,
            weight: s.weightGrams === null ? null : s.weightGrams / 1000,
            rpe: s.rpe,
            tempo: s.tempo,
            restSeconds: s.restSeconds,
            durationSeconds: s.durationSeconds,
            distanceMetres: s.distanceMetres,
          })),
        },
      ]
    }),
  }
}

/** Letters per block, as the API works them out: A1, A2 for a superset, B for a lone one. */
export function letters(exercises: Array<Pick<DraftExercise, 'block' | 'supersetWithNext'>>): string[] {
  const out: string[] = []
  for (const block of ['main', 'conditioning'] as const) {
    const idx = exercises.map((e, i) => ({ e, i })).filter((x) => x.e.block === block)
    let letter = 0
    let i = 0
    while (i < idx.length) {
      let end = i
      while (end < idx.length - 1 && idx[end]?.e.supersetWithNext) end += 1
      const char = String.fromCharCode(65 + (letter % 26))
      const run = idx.slice(i, end + 1)
      run.forEach((x, n) => {
        out[x.i] = run.length > 1 ? `${char}${n + 1}` : char
      })
      letter += 1
      i = end + 1
    }
  }
  return out
}

/** Moves one exercise up or down among the exercises of its block. */
export function moveWithinBlock(list: DraftExercise[], key: string, step: -1 | 1): DraftExercise[] {
  const from = list.findIndex((e) => e.key === key)
  const item = list[from]
  if (!item) return list
  let to = from + step
  while (to >= 0 && to < list.length && list[to]?.block !== item.block) to += step
  if (to < 0 || to >= list.length) return list
  const copy = [...list]
  copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}
