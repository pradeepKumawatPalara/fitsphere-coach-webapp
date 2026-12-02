import { z } from 'zod'

import type { Habit, HabitInput, HabitRepeat } from '@/lib/api'

// The fields of the "Assign habit" drawer (board "02g · Habit · 2", D08.2, CW-D-42). Number boxes hold text, as the
// repo's other forms do; toHabitInput() turns the checked values into what the habits API takes. The limits are
// the API's (api/src/routes/habits.ts): the database holds a name up to 60 characters, a note up to 200.

const blank = (v: string) => v.trim() === ''

export const UNITS = ['litres', 'ml', 'glasses', 'min', 'hours', 'steps', 'times', 'pages'] as const

export const REPEATS: { value: HabitRepeat; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'every_other_day', label: 'Every other day' },
  { value: 'weekly', label: 'Weekly on the same day' },
  { value: 'weekdays', label: 'Weekdays (Mon to Fri)' },
]

export const habitSchema = z.object({
  name: z.string().trim().min(1, 'Give the habit a name.').max(60, 'Use at most 60 characters.'),
  note: z.string().trim().max(200, 'Use at most 200 characters.'),
  targetValue: z
    .string()
    .trim()
    .refine((v) => /^[0-9]+(\.[0-9]+)?$/.test(v) && Number(v) <= 100_000, 'Enter the target, for example 3.'),
  unit: z.string().trim().min(1, 'Choose a unit.').max(20),
  tolerance: z
    .string()
    .trim()
    .refine(
      (v) => blank(v) || (/^[0-9]+(\.[0-9]+)?$/.test(v) && Number(v) <= 100_000),
      'Enter a number, for example 0.5.',
    ),
  startDate: z.iso.date('Choose the first day.'),
  reminderTime: z
    .string()
    .refine((v) => blank(v) || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'Enter a time, for example 20:00.'),
  repeatRule: z.enum(['none', 'daily', 'every_other_day', 'weekly', 'weekdays']),
  repeatWeeks: z
    .string()
    .trim()
    .refine(
      (v) => blank(v) || (/^[0-9]+$/.test(v) && Number(v) >= 1 && Number(v) <= 52),
      'Use a whole number from 1 to 52, or leave it empty.',
    ),
})
export type HabitValues = z.infer<typeof habitSchema>

export const emptyHabit = (startDate: string): HabitValues => ({
  name: '',
  note: '',
  targetValue: '',
  unit: 'litres',
  tolerance: '',
  startDate,
  reminderTime: '',
  repeatRule: 'daily',
  repeatWeeks: '4',
})

export function valuesOf(h: Habit): HabitValues {
  return {
    name: h.name,
    note: h.note ?? '',
    targetValue: String(h.targetValue),
    unit: h.unit,
    tolerance: h.tolerance > 0 ? String(h.tolerance) : '',
    startDate: h.startDate,
    reminderTime: h.reminderTime ?? '',
    repeatRule: h.repeatRule,
    repeatWeeks: h.repeatWeeks === null ? '' : String(h.repeatWeeks),
  }
}

/** The quick picks: a starting point the coach can still change. */
export const QUICK_PICKS: {
  label: string
  values: Pick<
    HabitValues,
    'name' | 'targetValue' | 'unit' | 'tolerance' | 'repeatRule' | 'repeatWeeks' | 'reminderTime'
  >
}[] = [
  {
    label: 'Water',
    values: {
      name: 'Water',
      targetValue: '3',
      unit: 'litres',
      tolerance: '0.5',
      repeatRule: 'daily',
      repeatWeeks: '4',
      reminderTime: '20:00',
    },
  },
  {
    label: 'Mobility',
    values: {
      name: 'Mobility',
      targetValue: '15',
      unit: 'min',
      tolerance: '',
      repeatRule: 'weekdays',
      repeatWeeks: '4',
      reminderTime: '06:30',
    },
  },
  {
    label: 'No screens at night',
    values: {
      name: 'Screens off by 10 pm',
      targetValue: '1',
      unit: 'times',
      tolerance: '',
      repeatRule: 'daily',
      repeatWeeks: '4',
      reminderTime: '21:30',
    },
  },
  {
    label: 'Walk',
    values: {
      name: 'Walk after dinner',
      targetValue: '20',
      unit: 'min',
      tolerance: '5',
      repeatRule: 'every_other_day',
      repeatWeeks: '4',
      reminderTime: '20:30',
    },
  },
]

export function toHabitInput(v: HabitValues): HabitInput {
  const repeats = v.repeatRule !== 'none'
  return {
    name: v.name.trim(),
    note: blank(v.note) ? null : v.note.trim(),
    targetValue: Number(v.targetValue),
    unit: v.unit.trim(),
    tolerance: blank(v.tolerance) ? 0 : Number(v.tolerance),
    startDate: v.startDate,
    reminderTime: blank(v.reminderTime) ? null : v.reminderTime,
    repeatRule: v.repeatRule,
    repeatWeeks: repeats && !blank(v.repeatWeeks) ? Number(v.repeatWeeks) : null,
  }
}
