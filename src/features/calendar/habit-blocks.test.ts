import {
  blocksFor,
  BLOCK_DAYS,
  clockText,
  habitLine,
  loggedText,
  targetText,
  trim,
  weekdayWord,
} from './habit-blocks'
import { emptyHabit, habitSchema, toHabitInput, valuesOf } from './habit-schema'
import { dayDiff, mondayOf } from './calendar-weeks'
import { habit } from '@/test/calendar-fixtures'

describe('habit blocks', () => {
  it('covers the weeks on screen with blocks of four weeks that start on a Monday and do not overlap', () => {
    const blocks = blocksFor('2026-11-09', 5)
    expect(blocks.length).toBeGreaterThanOrEqual(2)
    for (const b of blocks) {
      expect(mondayOf(b.from)).toBe(b.from)
      expect(dayDiff(b.to, b.from)).toBe(BLOCK_DAYS - 1)
      expect(BLOCK_DAYS - 1).toBeLessThan(62) // the habits API answers for at most 62 days
    }
    expect((blocks[0]?.from ?? '9') <= '2026-11-09').toBe(true)
    expect((blocks.at(-1)?.to ?? '0') >= '2026-12-13').toBe(true)
    blocks.slice(1).forEach((b, i) => expect(dayDiff(b.from, blocks[i]?.to ?? '')).toBe(1))
  })

  it('cuts the blocks the same way whichever week the screen starts on, so each block is fetched once', () => {
    const a = blocksFor('2026-11-09', 5)
    const b = blocksFor('2026-11-23', 5)
    const shared = a.filter((x) => b.some((y) => y.from === x.from))
    expect(shared.length).toBeGreaterThan(0)
    for (const x of shared) expect(b.find((y) => y.from === x.from)?.to).toBe(x.to)
  })

  it('says what a habit asks for and how the day went, in plain words', () => {
    const water = habit({ id: 'h1' })
    expect(targetText(water)).toBe('3 litres ± 0.5')
    expect(targetText(habit({ id: 'h2', tolerance: 0, targetValue: 15, unit: 'min' }))).toBe('15 min')
    expect(habitLine(water)).toBe('3 litres ± 0.5 · daily')
    expect(habitLine(habit({ id: 'h3', repeatRule: 'weekdays' }))).toBe('3 litres ± 0.5 · Mon to Fri')
    expect(loggedText(water, 2.2)).toBe('2.2 of 3 litres')
    expect(trim(2.5)).toBe('2.5')
    expect(trim(3)).toBe('3')
    expect(weekdayWord('2026-11-29')).toBe('Sunday')
    expect(clockText('20:00')).toBe('8:00 pm')
    expect(clockText('00:15')).toBe('12:15 am')
    expect(clockText('06:30')).toBe('6:30 am')
  })
})

describe('habit form values', () => {
  const full = {
    ...emptyHabit('2026-11-28'),
    name: 'Water',
    targetValue: '3',
    tolerance: '0.5',
    reminderTime: '20:00',
  }

  it('turns the checked form into what the API takes, with empty boxes as nothing', () => {
    const parsed = habitSchema.parse(full)
    expect(toHabitInput(parsed)).toEqual({
      name: 'Water',
      note: null,
      targetValue: 3,
      unit: 'litres',
      tolerance: 0.5,
      startDate: '2026-11-28',
      reminderTime: '20:00',
      repeatRule: 'daily',
      repeatWeeks: 4,
    })
    const bare = habitSchema.parse({ ...full, tolerance: '', reminderTime: '', repeatWeeks: '', note: '  ' })
    expect(toHabitInput(bare)).toMatchObject({
      tolerance: 0,
      reminderTime: null,
      repeatWeeks: null,
      note: null,
    })
  })

  it('sends no weeks for a habit that does not repeat, even if a number is left in the box', () => {
    const none = habitSchema.parse({ ...full, repeatRule: 'none', repeatWeeks: '4' })
    expect(toHabitInput(none).repeatWeeks).toBeNull()
  })

  it('rejects what the API would reject', () => {
    for (const bad of [
      { name: '' },
      { name: 'x'.repeat(61) },
      { targetValue: '' },
      { targetValue: '-1' },
      { targetValue: 'abc' },
      { tolerance: 'x' },
      { startDate: 'tomorrow' },
      { reminderTime: '8 pm' },
      { repeatWeeks: '0' },
      { repeatWeeks: '53' },
      { repeatWeeks: '1.5' },
      { repeatRule: 'monthly' },
      { note: 'x'.repeat(201) },
    ])
      expect(habitSchema.safeParse({ ...full, ...bad }).success, JSON.stringify(bad)).toBe(false)
  })

  it('fills the form from a habit read from the server and gives the same habit back', () => {
    const water = habit({ id: 'h1', note: 'Sip through the day' })
    const values = valuesOf(water)
    expect(values).toMatchObject({
      name: 'Water',
      targetValue: '3',
      tolerance: '0.5',
      repeatWeeks: '4',
      note: 'Sip through the day',
    })
    expect(toHabitInput(habitSchema.parse(values))).toMatchObject({
      name: 'Water',
      targetValue: 3,
      tolerance: 0.5,
      repeatWeeks: 4,
    })
    expect(valuesOf(habit({ id: 'h2', tolerance: 0, repeatWeeks: null, reminderTime: null }))).toMatchObject({
      tolerance: '',
      repeatWeeks: '',
      reminderTime: '',
    })
  })
})
