import type { LogType, WorkoutSet } from '@/lib/api'

// How a set list reads on the boards ("04a · Program builder", "02d · Paste"): "4 × 8 @ 60 kg · RPE 7 · rest 2:00",
// "3 × 12 each leg", "3 × 45 s", "20 min", varying sets as "3 × 10–8". One function for the editor, the builder
// cards (P3) and the calendar.

const LB_GRAMS = 453.59237

/** Grams in the coach's unit, to the nearest 0.5. */
export function weightIn(grams: number, unit: 'kg' | 'lb'): number {
  const value = unit === 'lb' ? grams / LB_GRAMS : grams / 1000
  return Math.round(value * 2) / 2
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))

/** 45 → "45 s", 90 → "1:30", 1200 → "20 min", 3600 → "60 min". */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  if (seconds % 60 === 0) return `${seconds / 60} min`
  const m = Math.floor(seconds / 60)
  return `${m}:${String(seconds % 60).padStart(2, '0')}`
}

/** 120 → "2:00", 45 → "0:45". */
export function restText(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function distanceText(metres: number): string {
  return metres >= 1000 ? `${fmt(metres / 1000)} km` : `${metres} m`
}

/** "8", or "10–8" when the sets differ. Null when no set has the value. */
function range(values: Array<number | null>, show: (n: number) => string = fmt): string | null {
  const present = values.filter((v): v is number => v !== null)
  if (present.length === 0) return null
  const first = present[0] as number
  const last = present[present.length - 1] as number
  if (present.every((v) => v === first)) return show(first)
  return `${show(first)}–${show(last)}`
}

export function prescriptionText(
  sets: WorkoutSet[],
  options: { unit?: 'kg' | 'lb'; perSide?: boolean; logType?: LogType | null } = {},
): string {
  if (sets.length === 0) return ''
  const unit = options.unit ?? 'kg'
  const n = sets.length
  const reps = range(sets.map((s) => s.reps))
  const duration = range(
    sets.map((s) => s.durationSeconds),
    durationText,
  )
  const distance = range(
    sets.map((s) => s.distanceMetres),
    distanceText,
  )

  let main: string
  if (reps) main = `${n} × ${reps}`
  else if (distance && duration)
    main = n === 1 ? `${distance} in ${duration}` : `${n} × ${distance} in ${duration}`
  else if (distance) main = n === 1 ? distance : `${n} × ${distance}`
  else if (duration) main = n === 1 ? duration : `${n} × ${duration}`
  else main = n === 1 ? '1 set' : `${n} sets`

  if (options.perSide) main += ' each side'
  const weight = range(sets.map((s) => (s.weightGrams === null ? null : weightIn(s.weightGrams, unit))))
  if (weight) main += ` @ ${weight} ${unit}`

  const parts = [main]
  const rpe = range(sets.map((s) => s.rpe))
  if (rpe) parts.push(`RPE ${rpe}`)
  const tempo = sets.find((s) => s.tempo)?.tempo
  if (tempo) parts.push(`tempo ${tempo}`)
  const rest = range(
    sets.map((s) => s.restSeconds),
    restText,
  )
  if (rest) parts.push(`rest ${rest}`)
  return parts.join(' · ')
}

/** Which set fields the editor shows for an exercise type (spec 5.4, owner-confirmed for weight × reps). */
export type SetField = 'reps' | 'weight' | 'rpe' | 'tempo' | 'rest' | 'duration' | 'distance'
export function fieldsFor(logType: LogType | null | undefined): SetField[] {
  switch (logType) {
    case 'reps':
      return ['reps', 'rpe', 'tempo', 'rest']
    case 'time':
    case 'time_only':
      return ['duration', 'rest']
    case 'weight_time':
      return ['weight', 'duration', 'rest']
    case 'distance_time':
    case 'cardio_machine':
    case 'treadmill':
      return ['distance', 'duration', 'rest']
    default:
      // weight × reps, and the gym's own exercises (no type)
      return ['reps', 'weight', 'rpe', 'tempo', 'rest']
  }
}
