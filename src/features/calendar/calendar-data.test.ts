import { describe, expect, it } from 'vitest'

import { activity, toItems } from '@/test/calendar-fixtures'
import type { CalendarActivity } from '@/lib/api'
import { mergeCalendar } from './calendar-data'

const overview = (activities: CalendarActivity[]) => ({
  from: '2026-11-23',
  to: '2026-11-29',
  today: '2026-11-27',
  timeZone: 'Asia/Kolkata',
  visibleFrom: null,
  visibleTo: null,
  trainings: [],
  activities,
})
const bench = { id: 'x', label: 'A1', block: 'main' as const, name: 'Bench', supersetGroup: null, setCount: 3, reps: 8, weightKg: 60 }

describe('mergeCalendar', () => {
  it('takes workouts and rest days from the calendar API and meals from the overview, sorted by day then position', () => {
    const upper = activity({ id: 'w', day: '2026-11-27', title: 'Upper A', state: 'draft', coachNote: 'Strict', exercises: [bench] })
    const rest = activity({ id: 'r', day: '2026-11-24', type: 'rest', coachNote: 'Walk' })
    const meal = activity({ id: 'm', day: '2026-11-27', type: 'meal', title: 'Lunch', position: 1 })
    const merged = mergeCalendar(overview([upper, meal]), toItems([upper, rest]))
    expect(merged.activities.map((a) => [a.day, a.type, a.title, a.state])).toEqual([
      ['2026-11-24', 'rest', null, 'published'],
      ['2026-11-27', 'workout', 'Upper A', 'draft'],
      ['2026-11-27', 'meal', 'Lunch', 'published'],
    ])
    expect(merged.activities[1]).toMatchObject({ coachNote: 'Strict', exercises: [{ name: 'Bench', setCount: 3, reps: 8, weightKg: 60 }] })
  })

  it('takes the comment count and moved-from day of a workout from the overview, and leaves out a deleted item', () => {
    const w = activity({ id: 'w', day: '2026-11-27', title: 'Upper A' })
    const items = toItems([w])
    const gone = items.map((i) => ({ ...i, id: 'gone', deleted: true }))
    const merged = mergeCalendar(overview([{ ...w, commentCount: 2, movedFromDay: '2026-11-26', trainingId: 't1' }]), [...items, ...gone])
    expect(merged.activities).toHaveLength(1)
    expect(merged.activities[0]).toMatchObject({ commentCount: 2, movedFromDay: '2026-11-26', trainingId: 't1' })
  })

  it('gives null (shown as "varies") for reps that differ between sets', () => {
    const w = activity({ id: 'w', day: '2026-11-27', title: 'Upper A', exercises: [{ ...bench, setCount: 2 }] })
    const [item] = toItems([w])
    if (item?.content.kind !== 'workout') throw new Error('expected a workout')
    const second = item.content.exercises[0]?.sets[1]
    if (second) second.reps = 10
    const merged = mergeCalendar(overview([]), [item])
    expect(merged.activities[0]?.exercises[0]).toMatchObject({ reps: null, weightKg: 60 })
  })
})
