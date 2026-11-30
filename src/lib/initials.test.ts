import { initials } from './initials'

describe('initials', () => {
  it('uses the first letters of the first two words of a name', () => {
    expect(initials('Priya Nair')).toBe('PN')
    expect(initials('  neha   kapoor ')).toBe('NK')
  })
  it('uses the first two letters of a single word or an email', () => {
    expect(initials('Arjun')).toBe('AR')
    expect(initials('rahul@example.test')).toBe('RA')
  })
  it('shows a question mark when there is nothing', () => {
    expect(initials(null)).toBe('?')
    expect(initials('  ')).toBe('?')
  })
})
