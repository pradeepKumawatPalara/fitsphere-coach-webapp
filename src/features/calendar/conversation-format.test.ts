import { initials, whenText } from './conversation-format'

// D07.2: the small text helpers of the workout conversation.

describe('whenText', () => {
  const now = new Date('2026-11-27T10:00:00Z')
  it('gives the weekday and time within the last week, in the gym time zone', () => {
    // 12:10 UTC is 17:40 in India
    expect(whenText('2026-11-27T12:10:00Z', now)).toBe('Fri 5:40 pm')
    expect(whenText('2026-11-23T01:00:00Z', now)).toBe('Mon 6:30 am')
  })
  it('gives the date and time after that', () => {
    expect(whenText('2026-11-12T12:10:00Z', now)).toBe('12 Nov, 5:40 pm')
  })
})

describe('initials', () => {
  it('uses the first and last name, or the first two letters of one name', () => {
    expect(initials('Neha Kapoor')).toBe('NK')
    expect(initials('  anil kumar singh ')).toBe('AS')
    expect(initials('Dev')).toBe('DE')
    expect(initials(null)).toBe('?')
    expect(initials('   ')).toBe('?')
  })
})
