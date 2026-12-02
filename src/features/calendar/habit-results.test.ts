import type { HabitEntry, HabitStatus } from '@/lib/api'
import { dayDiff } from './calendar-weeks'
import { chartScale, resultsOf, resultsRange } from './habit-results'

const TODAY = '2026-11-27' // a Friday
const e = (day: string, status: HabitStatus, value: number | null = null): HabitEntry => ({
  habitId: 'h1',
  day,
  value,
  status,
})
const HABIT = { id: 'h1' }

describe('habit results', () => {
  it('asks for a range that holds the chosen week and the 30 days, and no more than the API allows', () => {
    for (const day of ['2026-11-24', '2026-11-27', '2026-12-03', '2026-10-01']) {
      const r = resultsRange(day, TODAY)
      expect(dayDiff(r.to, r.from) + 1).toBeLessThanOrEqual(62)
      expect(r.from <= day && r.to >= day).toBe(true)
    }
    // today's week and the 30 days up to today
    expect(resultsRange(TODAY, TODAY)).toEqual({ from: '2026-10-29', to: '2026-11-29' })
    // a day in the future still shows its own week, but the 30 days stop at today
    expect(resultsRange('2026-12-03', TODAY)).toEqual({ from: '2026-10-29', to: '2026-12-06' })
  })

  it('counts the week from Monday to Sunday and scores only the days that are over', () => {
    const entries = [
      e('2026-11-23', 'met', 3),
      e('2026-11-24', 'under', 2.2),
      e('2026-11-25', 'met', 3.2),
      e('2026-11-26', 'met', 2.6),
      e('2026-11-27', 'due', 1.5),
      e('2026-11-28', 'planned'),
      e('2026-11-29', 'planned'),
    ]
    const r = resultsOf(entries, HABIT, '2026-11-24', TODAY)
    expect(r.week.map((w) => w.day)).toEqual([
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
    ])
    expect(r.weekMet).toBe(3)
    expect(r.weekScored).toBe(4) // today is due and the weekend is planned: not scored yet
    expect(r.logged.map((x) => x.day)).toEqual([
      '2026-11-27',
      '2026-11-26',
      '2026-11-25',
      '2026-11-24',
      '2026-11-23',
    ])
  })

  it('counts the run of met days back from the latest scored day, and a miss ends it', () => {
    const entries = [
      e('2026-11-22', 'met', 3),
      e('2026-11-23', 'missed'),
      e('2026-11-24', 'met', 3),
      e('2026-11-25', 'met', 3),
      e('2026-11-26', 'met', 3),
      e('2026-11-27', 'due'),
    ]
    expect(resultsOf(entries, HABIT, TODAY, TODAY).run).toBe(3) // 24, 25, 26; today is not scored yet
    expect(resultsOf([e('2026-11-26', 'under', 1)], HABIT, TODAY, TODAY).run).toBe(0)
    expect(resultsOf([], HABIT, TODAY, TODAY)).toMatchObject({
      run: 0,
      weekMet: 0,
      weekScored: 0,
      last30Scored: 0,
    })
  })

  it('keeps the 30 days to the ones that end on the chosen day, or on today for a day ahead', () => {
    const entries = [
      e('2026-10-27', 'met', 3),
      e('2026-10-28', 'met', 3),
      e('2026-11-27', 'due'),
      e('2026-12-01', 'planned'),
    ]
    const now = resultsOf(entries, HABIT, TODAY, TODAY)
    expect(now.last30End).toBe(TODAY)
    expect(now.last30.map((x) => x.day)).toEqual(['2026-11-27'])
    const ahead = resultsOf(entries, HABIT, '2026-12-01', TODAY)
    expect(ahead.last30End).toBe(TODAY)
    // another habit's days are left out
    const other = [{ ...e('2026-11-26', 'met', 3), habitId: 'h2' }]
    expect(resultsOf(other, HABIT, TODAY, TODAY).last30).toEqual([])
  })

  it('scales the bars to the highest value and puts the met band between the target limits', () => {
    const scale = chartScale({ metMin: 2.5, metMax: 3.5 }, [
      e('2026-11-23', 'met', 3),
      e('2026-11-24', 'over', 4),
    ])
    expect(scale.pct(4)).toBeCloseTo(100 / 1.15, 1)
    expect(scale.pct(0)).toBe(0)
    expect(scale.bandBottom).toBeLessThan(scale.pct(3))
    expect(scale.bandBottom + scale.bandHeight).toBeGreaterThan(scale.pct(3))
    // nothing logged: the band alone sets the scale
    expect(chartScale({ metMin: 15, metMax: 15 }, []).pct(15)).toBeGreaterThan(0)
  })
})
