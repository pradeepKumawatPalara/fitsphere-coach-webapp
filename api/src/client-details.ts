import { z } from 'zod'

// The details a coach can fill when adding a client (task D04.3, CW-ADR-032). Everything is optional.
// The limits are the client app's own (its app.profiles and app.targets checks), so a value that passes
// here is one the client's profile and targets can hold.

export const GOALS = ['fat_loss', 'muscle_gain', 'recomp', 'strength', 'general_fitness'] as const
export const SEXES = ['female', 'male', 'other', 'prefer_not_to_say'] as const

/** A blank text box means "not given". */
const blankIsMissing = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value)
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blankIsMissing, schema.optional())

function validTimeZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

function isAdult(isoDate: string, today = new Date()) {
  const born = new Date(`${isoDate}T00:00:00Z`)
  const eighteen = new Date(Date.UTC(born.getUTCFullYear() + 18, born.getUTCMonth(), born.getUTCDate()))
  return born.getUTCFullYear() >= 1900 && eighteen.getTime() <= today.getTime()
}

const integer = (min: number, max: number) => optional(z.number().int().min(min).max(max))

// The client app's own rules (FitSphere D-184): a value that fails them is dropped there, so it is refused here.
const NAME_PART = /^[\p{L}][\p{L} .'-]*$/u
const PLACE = /^[\p{L}][\p{L} .-]*$/u

/** A first or last name: letters, spaces and . ' - ; the two joined with one space are 2 to 60 characters. */
export const namePart = z.string().trim().min(1).max(59).regex(NAME_PART)
export const joinedNameOk = (first: string | undefined, last: string | undefined) => {
  const joined = [first, last].filter((v): v is string => v !== undefined).join(' ')
  return joined.length >= 2 && joined.length <= 60
}

const addressSchema = z
  .strictObject({
    line1: optional(z.string().trim().min(3).max(100)),
    line2: optional(z.string().trim().min(1).max(100)),
    city: optional(z.string().trim().min(2).max(60).regex(PLACE)),
    state: optional(z.string().trim().min(2).max(60).regex(PLACE)),
    // six digits, never starting with 0
    pinCode: optional(z.string().trim().regex(/^[1-9][0-9]{5}$/)),
  })
  // The client app keeps an address only whole: line 1, city, state and PIN together, or none.
  .refine((a) => {
    const required = [a.line1, a.city, a.state, a.pinCode]
    const given = required.filter((v) => v !== undefined).length
    return given === 0 ? a.line2 === undefined : given === 4
  })

export const profileSchema = z
  .strictObject({
  firstName: optional(namePart),
  lastName: optional(namePart),
  dateOfBirth: optional(z.iso.date().refine((d) => isAdult(d), 'Must be 18 or older.')),
  sex: optional(z.enum(SEXES)),
  heightCm: integer(50, 300),
  // Ten digits, or +91 and ten digits, starting 6 to 9. Saved as +91XXXXXXXXXX, the client app's form.
  phone: optional(
    z
      .string()
      .trim()
      .regex(/^(\+91)?[6-9][0-9]{9}$/)
      .transform((p) => (p.startsWith('+91') ? p : `+91${p}`)),
  ),
  address: optional(addressSchema),
  })
  .refine((p) => (p.firstName === undefined && p.lastName === undefined) || joinedNameOk(p.firstName, p.lastName), 'Name must be 2 to 60 characters.')

export const targetsSchema = z.strictObject({
  calories: integer(0, 10000),
  protein: integer(0, 500),
  carbs: integer(0, 1000),
  fat: integer(0, 1000),
  fibre: integer(0, 200),
  steps: integer(0, 200000),
  weeklyWorkouts: integer(1, 14),
  water: integer(500, 6000),
  bodyWeightKg: optional(z.number().min(20).max(300)),
})

export const detailsSchema = z.strictObject({
  goal: optional(z.enum(GOALS)),
  referredBy: optional(z.string().trim().min(1).max(100)),
  timeZone: optional(z.string().trim().max(64).refine(validTimeZone, 'Unknown time zone.')),
  profile: optional(profileSchema),
  targets: optional(targetsSchema),
})
export type ClientDetails = z.infer<typeof detailsSchema>

const isEmpty = (value: unknown) =>
  value === undefined || (typeof value === 'object' && value !== null && Object.values(value).every(isEmpty))

/** What is stored: only what was given, and no empty sections. */
export function storedDetails(details: ClientDetails | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!details) return out
  for (const [key, value] of Object.entries(details)) {
    if (!isEmpty(value)) out[key] = value
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>
}

/** For the audit log: which kinds of detail were given, never their values. */
export const detailKinds = (stored: Record<string, unknown>) => Object.keys(stored).sort()
