import type { HistoryMetric } from '@/lib/api'
import { longDay, metricLines, modeText, setLine, shortDay } from './exercise-history'

// D07.4: how the exercise history dialog words what the API returns.

const metric = (over: Partial<HistoryMetric> = {}): HistoryMetric => ({
  name: 'Bench press',
  sessions: 3,
  firstDay: '2026-11-09',
  lastDay: '2026-11-23',
  bestSet: { weightGrams: 60000, reps: 8, day: '2026-11-23' },
  estimatedOneRepMaxGrams: 76000,
  topWeightFirstGrams: 55000,
  topWeightLastGrams: 62500,
  ...over,
})

describe('exercise history wording', () => {
  it('words days', () => {
    expect(longDay('2026-11-23')).toBe('Mon, 23 Nov 2026')
    expect(shortDay('2026-11-09')).toBe('9 Nov')
  })

  it('words a set in the coach unit', () => {
    expect(setLine(0, { reps: 8, weightGrams: 60000, seconds: null }, 'kg')).toBe('Set 1 · 60 kg × 8')
    expect(setLine(1, { reps: 8, weightGrams: 62500, seconds: null }, 'kg')).toBe('Set 2 · 62.5 kg × 8')
    expect(setLine(0, { reps: 10, weightGrams: 45359, seconds: null }, 'lb')).toBe('Set 1 · 100 lb × 10')
    expect(setLine(2, { reps: 12, weightGrams: null, seconds: null }, 'kg')).toBe('Set 3 · 12 reps')
    expect(setLine(0, { reps: null, weightGrams: null, seconds: 45 }, 'kg')).toBe('Set 1 · 45 s')
    expect(setLine(3, { reps: null, weightGrams: null, seconds: null }, 'kg')).toBe('Set 4 · not logged')
  })

  it('says which match rule is on', () => {
    expect(modeText('', false)).toMatch(/Showing every logged exercise/)
    expect(modeText(' dumble ', false)).toMatch(/^Close match/)
    expect(modeText('Bench press', true)).toBe('Exact match: only exercises named exactly “Bench press”.')
  })

  it('words the metrics: best set, 1-rep max, sessions and the change in top weight', () => {
    expect(metricLines(metric(), 'kg')).toMatchObject({
      best: '60 kg × 8',
      bestOn: 'on 23 Nov',
      oneRepMax: '76 kg',
      sessions: '3',
      span: 'since 9 Nov',
      change: '+7.5 kg',
      changeSub: 'now 62.5 kg, since 9 Nov',
      up: true,
    })
  })

  it('words an exercise logged once, with no change, and with no weights', () => {
    expect(metricLines(metric({ sessions: 1 }), 'kg')).toMatchObject({ span: 'logged once', change: '62.5 kg', changeSub: 'first time', up: false })
    expect(metricLines(metric({ topWeightFirstGrams: 62500 }), 'kg')).toMatchObject({ change: 'No change', changeSub: 'still 62.5 kg', up: false })
    expect(
      metricLines(metric({ bestSet: null, estimatedOneRepMaxGrams: null, topWeightFirstGrams: null, topWeightLastGrams: null }), 'kg'),
    ).toMatchObject({ best: '–', oneRepMax: '–', change: '–', changeSub: 'no weight logged' })
  })
})
