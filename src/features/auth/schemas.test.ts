import { loginSchema, passwordSchema, signUpSchema, teamSchema } from './schemas'

const valid = { email: 'coach@example.com', password: 'longenough1', ageConfirmed: true, termsAccepted: true }

describe('sign-up rules', () => {
  it('accepts a good sign-up', () => {
    expect(signUpSchema.safeParse(valid).success).toBe(true)
  })

  it('blocks a missing 18+ confirmation', () => {
    const result = signUpSchema.safeParse({ ...valid, ageConfirmed: false })
    expect(result.success).toBe(false)
  })

  it('blocks missing terms', () => {
    expect(signUpSchema.safeParse({ ...valid, termsAccepted: false }).success).toBe(false)
  })

  it.each([
    ['too short', 'abc12'],
    ['no number', 'onlyletters'],
    ['no letter', '1234567890'],
  ])('blocks a weak password: %s', (_name, password) => {
    expect(passwordSchema.safeParse(password).success).toBe(false)
  })

  it('allows a long password with symbols and spaces', () => {
    expect(passwordSchema.safeParse('correct horse battery 9 staple!').success).toBe(true)
  })

  it('rejects a bad email', () => {
    expect(loginSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false)
  })
})

describe('team name', () => {
  it('trims and requires a name', () => {
    expect(teamSchema.parse({ name: '  Iron Gym ' }).name).toBe('Iron Gym')
    expect(teamSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(teamSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false)
  })
})
