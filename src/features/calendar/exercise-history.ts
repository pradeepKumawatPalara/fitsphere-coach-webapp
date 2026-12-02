import { durationText, weightIn } from '@/features/workouts/prescription'
import type { HistoryMetric, HistorySet } from '@/lib/api'

// How the exercise history dialog (board "02c · History icon on an exercise opens search", D07.4, CW-D-26) words
// what the API returns. Weights come as grams and are shown in the coach's unit; the maths itself is on the server.

type Unit = 'kg' | 'lb'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-11-23" → "Mon, 23 Nov 2026". */
export function longDay(day: string): string {
  return new Date(`${day}T00:00:00Z`)
    .toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    .replace(',', '')
    .replace(/^(\w+) /, '$1, ')
}

/** "2026-11-23" → "23 Nov". */
export function shortDay(day: string): string {
  const [, month, date] = day.split('-').map(Number)
  return `${date} ${MONTHS[(month ?? 1) - 1]}`
}

const number = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''))

export function weightText(grams: number, unit: Unit): string {
  return `${number(weightIn(grams, unit))} ${unit}`
}

/** "Set 2 · 60 kg × 8", "Set 1 · 8 reps", "Set 3 · 45 s"; "Set 4 · not logged" when the client left it empty. */
export function setLine(index: number, set: HistorySet, unit: Unit): string {
  const label = `Set ${index + 1} · `
  const weight = set.weightGrams !== null && set.weightGrams > 0 ? weightText(set.weightGrams, unit) : null
  if (set.reps !== null) return `${label}${weight ? `${weight} × ${set.reps}` : `${set.reps} reps`}`
  if (set.seconds !== null) return `${label}${weight ? `${weight} × ` : ''}${durationText(set.seconds)}`
  return `${label}not logged`
}

/** The line under the search box. */
export function modeText(query: string, exact: boolean): string {
  const text = query.trim()
  if (text === '') return 'Showing every logged exercise. Type to filter.'
  if (exact) return `Exact match: only exercises named exactly “${text}”.`
  return 'Close match: also finds typos and related names, e.g. “dumble” finds every dumbbell exercise.'
}

export type MetricLines = {
  best: string
  bestOn: string
  oneRepMax: string
  sessions: string
  span: string
  change: string
  changeSub: string
  /** True when the top weight went up, so the number can be shown in the "good" colour (the words say it too). */
  up: boolean
}

export function metricLines(m: HistoryMetric, unit: Unit): MetricLines {
  const first = m.topWeightFirstGrams
  const last = m.topWeightLastGrams
  const once = m.sessions < 2
  const diff = first !== null && last !== null ? weightIn(last, unit) - weightIn(first, unit) : null
  const since = shortDay(m.firstDay)
  return {
    best: m.bestSet ? `${weightText(m.bestSet.weightGrams, unit)} × ${m.bestSet.reps}` : '–',
    bestOn: m.bestSet ? `on ${shortDay(m.bestSet.day)}` : 'no weight and reps logged',
    oneRepMax:
      m.estimatedOneRepMaxGrams === null
        ? '–'
        : `${number(Math.round(weightIn(m.estimatedOneRepMaxGrams, unit) * 2) / 2)} ${unit}`,
    sessions: String(m.sessions),
    span: once ? 'logged once' : `since ${since}`,
    change:
      last === null
        ? '–'
        : once
          ? weightText(last, unit)
          : diff === 0 || diff === null
            ? 'No change'
            : `${diff > 0 ? '+' : ''}${number(diff)} ${unit}`,
    changeSub:
      last === null ? 'no weight logged' : once ? 'first time' : diff === 0 ? `still ${weightText(last, unit)}` : `now ${weightText(last, unit)}, since ${since}`,
    up: !once && diff !== null && diff > 0,
  }
}
