import { dateLineFor, firstName, greetingFor } from './greeting'

describe('greetingFor', () => {
  // 25 Nov 2026 in UTC; India is UTC+5:30.
  it('greets by the time of day in the gym time zone, not the browser', () => {
    expect(greetingFor(new Date('2026-11-25T03:00:00Z'), 'Asia/Kolkata')).toBe('Good morning') // 08:30 IST
    expect(greetingFor(new Date('2026-11-25T08:00:00Z'), 'Asia/Kolkata')).toBe('Good afternoon') // 13:30 IST
    expect(greetingFor(new Date('2026-11-25T13:00:00Z'), 'Asia/Kolkata')).toBe('Good evening') // 18:30 IST
    expect(greetingFor(new Date('2026-11-25T03:00:00Z'), 'America/New_York')).toBe('Good evening') // 22:00 the day before
  })

  it('uses India time when no time zone is given', () => {
    expect(greetingFor(new Date('2026-11-25T06:29:00Z'))).toBe('Good morning') // 11:59 IST
    expect(greetingFor(new Date('2026-11-25T06:30:00Z'))).toBe('Good afternoon') // 12:00 IST
  })
})

describe('dateLineFor', () => {
  it('writes the weekday and the date as in the design', () => {
    expect(dateLineFor(new Date('2026-11-25T03:00:00Z'), 'Asia/Kolkata')).toBe('Wednesday · 25 Nov')
  })

  it('follows the time zone across midnight', () => {
    expect(dateLineFor(new Date('2026-11-25T20:00:00Z'), 'Asia/Kolkata')).toBe('Thursday · 26 Nov')
  })
})

describe('firstName', () => {
  it('takes the first word of the saved name, and nothing when none is saved', () => {
    expect(firstName('  Rahul Mehta ')).toBe('Rahul')
    expect(firstName('')).toBeNull()
    expect(firstName(null)).toBeNull()
  })
})
