import { lastContactText } from './last-contact'

// "Last contact" on the touchpoints card (D09.3, spec 5.4, AC-DSH-21): counted on the gym's calendar.
const ZONE = 'Asia/Kolkata'
const now = new Date('2026-12-03T06:30:00Z') // Thu 3 Dec, 12:00 in Kolkata

describe('last contact words', () => {
  it('says no contact when there never was one', () => {
    expect(lastContactText(null, now, ZONE)).toBe('No contact yet')
    expect(lastContactText(undefined, now, ZONE)).toBe('No contact yet')
  })

  it('counts whole days on the gym calendar, not 24-hour periods', () => {
    expect(lastContactText('2026-12-03T00:30:00Z', now, ZONE)).toBe('Last contact today') // 06:00 Kolkata today
    expect(lastContactText('2026-12-02T20:00:00Z', now, ZONE)).toBe('Last contact today') // 01:30 Kolkata today
    expect(lastContactText('2026-12-02T17:00:00Z', now, ZONE)).toBe('Last contact yesterday') // 22:30 Kolkata yesterday
    expect(lastContactText('2026-11-24T06:30:00Z', now, ZONE)).toBe('Last contact 9 days ago')
  })
})
