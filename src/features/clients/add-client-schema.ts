import { z } from 'zod'

import { emailSchema } from '@/features/auth/schemas'

// Fields of the "Add client" dialog (board "02b · A · Add client"). Intake form (check-in forms are not
// in the MVP, spec D04.3 question 5) is left out. The optional details follow what the client app stores
// (its profile and targets) and use its limits; every one of them can be left empty (CW-ADR-032).

export const blank = (value: string) => value.trim() === ''

/** A text box holding a whole number in a range, or nothing. */
export const wholeNumber = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .refine(
      (v) => blank(v) || (/^[0-9]+$/.test(v) && Number(v) >= min && Number(v) <= max),
      `${label} must be a whole number from ${min} to ${max}.`,
    )

export const decimal = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .refine(
      (v) => blank(v) || (/^[0-9]+(\.[0-9]+)?$/.test(v) && Number(v) >= min && Number(v) <= max),
      `${label} must be from ${min} to ${max}.`,
    )

export const optionalText = (label: string, max: number) =>
  z.string().trim().max(max, `${label}: use at most ${max} characters.`)

export const GOALS = [
  { value: 'fat_loss', label: 'Fat loss' },
  { value: 'muscle_gain', label: 'Muscle gain' },
  { value: 'recomp', label: 'Body recomposition' },
  { value: 'strength', label: 'Strength' },
  { value: 'general_fitness', label: 'General fitness' },
] as const

export const SEXES = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
] as const

export const TIME_ZONES = [
  { value: 'Asia/Kolkata', label: 'India (Asia/Kolkata)' },
  { value: 'Asia/Dubai', label: 'Dubai (Asia/Dubai)' },
  { value: 'Asia/Singapore', label: 'Singapore (Asia/Singapore)' },
  { value: 'Europe/London', label: 'London (Europe/London)' },
  { value: 'America/New_York', label: 'New York (America/New_York)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (America/Los_Angeles)' },
  { value: 'Australia/Sydney', label: 'Sydney (Australia/Sydney)' },
] as const

/** The latest birth date that is 18 years old today, as yyyy-mm-dd (the client app is for adults). */
export function latestBirthDate(today = new Date()): string {
  return new Date(Date.UTC(today.getUTCFullYear() - 18, today.getUTCMonth(), today.getUTCDate()))
    .toISOString()
    .slice(0, 10)
}

export const addClientSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Enter a first name.').max(50, 'Use at most 50 characters.'),
    lastName: z.string().trim().min(1, 'Enter a last name.').max(50, 'Use at most 50 characters.'),
    email: emailSchema,
    /** Head coach only; a coach always invites for themselves. */
    coachUserId: z.string(),
    services: z.object({
      training: z.boolean(),
      nutrition: z.boolean(),
      checkins: z.boolean(),
      touchpoints: z.boolean(),
      autonomy: z.boolean(),
    }),

    // Everything below is optional.
    goal: z.string(),
    referredBy: optionalText('Referred by', 100),
    timeZone: z.string(),
    dateOfBirth: z
      .string()
      .trim()
      .refine(
        (v) => blank(v) || (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '1900-01-01' && v <= latestBirthDate()),
        'Enter a date of birth for someone 18 or older.',
      ),
    sex: z.string(),
    heightCm: wholeNumber('Height', 50, 300),
    phone: z
      .string()
      .trim()
      .refine(
        (v) => blank(v) || /^(\+91)?[\s-]?[6-9][0-9]{4}[\s-]?[0-9]{5}$/.test(v),
        'Enter a 10-digit Indian mobile number starting with 6 to 9.',
      ),
    addressLine1: optionalText('Address line 1', 100),
    addressLine2: optionalText('Address line 2', 100),
    city: optionalText('City', 60),
    state: optionalText('State', 60),
    pinCode: z
      .string()
      .trim()
      .refine((v) => blank(v) || /^[0-9]{6}$/.test(v), 'A PIN code has 6 digits.'),
    calories: wholeNumber('Calories', 0, 10000),
    protein: wholeNumber('Protein', 0, 500),
    carbs: wholeNumber('Carbs', 0, 1000),
    fat: wholeNumber('Fat', 0, 1000),
    fibre: wholeNumber('Fibre', 0, 200),
    steps: wholeNumber('Steps', 0, 200000),
    weeklyWorkouts: wholeNumber('Weekly workouts', 1, 14),
    water: wholeNumber('Water', 500, 6000),
    bodyWeightKg: decimal('Body weight', 20, 300),
  })
  .superRefine((v, ctx) => {
    // The client app keeps an address only whole: line 1, city, state and PIN together, or none.
    const parts = [
      ['addressLine1', v.addressLine1],
      ['city', v.city],
      ['state', v.state],
      ['pinCode', v.pinCode],
    ] as const
    const given = parts.filter(([, value]) => !blank(value)).length
    if (given > 0 && given < 4) {
      for (const [path, value] of parts) {
        if (blank(value))
          ctx.addIssue({
            code: 'custom',
            path: [path],
            message: 'Fill the whole address (line 1, city, state and PIN code) or leave it empty.',
          })
      }
    }
    if (given === 0 && !blank(v.addressLine2))
      ctx.addIssue({
        code: 'custom',
        path: ['addressLine1'],
        message: 'Fill the whole address (line 1, city, state and PIN code) or leave it empty.',
      })
  })
export type AddClientValues = z.infer<typeof addClientSchema>
export type ServiceKey = keyof AddClientValues['services']

export const DEFAULT_SERVICES: AddClientValues['services'] = {
  training: true,
  nutrition: true,
  checkins: true,
  touchpoints: true,
  autonomy: false,
}

/** Every optional detail empty. */
export const EMPTY_DETAILS = {
  goal: '',
  referredBy: '',
  timeZone: '',
  dateOfBirth: '',
  sex: '',
  heightCm: '',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pinCode: '',
  calories: '',
  protein: '',
  carbs: '',
  fat: '',
  fibre: '',
  steps: '',
  weeklyWorkouts: '',
  water: '',
  bodyWeightKg: '',
} satisfies Partial<AddClientValues>

/** The fields that live in the collapsible "more details" part, to open it when one of them has an error. */
export const DETAIL_FIELDS = Object.keys(EMPTY_DETAILS) as ReadonlyArray<keyof typeof EMPTY_DETAILS>

/** The `details` the API takes: only what was filled, nothing for an empty box. */
export function toInviteDetails(v: AddClientValues) {
  const text = (value: string) => (blank(value) ? undefined : value.trim())
  const int = (value: string) => (blank(value) ? undefined : Number(value))
  const prune = <T extends Record<string, unknown>>(object: T): T | undefined => {
    const kept = Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))
    return Object.keys(kept).length > 0 ? (kept as T) : undefined
  }
  const address = prune({
    line1: text(v.addressLine1),
    line2: text(v.addressLine2),
    city: text(v.city),
    state: text(v.state),
    pinCode: text(v.pinCode),
  })
  const profile = prune({
    dateOfBirth: text(v.dateOfBirth),
    sex: text(v.sex),
    heightCm: int(v.heightCm),
    phone: text(v.phone)?.replace(/[\s-]/g, ''),
    address,
  })
  const targets = prune({
    calories: int(v.calories),
    protein: int(v.protein),
    carbs: int(v.carbs),
    fat: int(v.fat),
    fibre: int(v.fibre),
    steps: int(v.steps),
    weeklyWorkouts: int(v.weeklyWorkouts),
    water: int(v.water),
    bodyWeightKg: blank(v.bodyWeightKg) ? undefined : Number(v.bodyWeightKg),
  })
  return prune({
    goal: text(v.goal),
    referredBy: text(v.referredBy),
    timeZone: text(v.timeZone),
    profile,
    targets,
  })
}

/** The five switches with the board's wording (neutral pronouns). */
export const SERVICES: ReadonlyArray<{ key: ServiceKey; title: string; text: string }> = [
  { key: 'training', title: 'Training', text: 'Plans, workouts, training alerts' },
  { key: 'nutrition', title: 'Nutrition', text: 'Targets, diet plan, food alerts' },
  { key: 'checkins', title: 'Weekly check-ins', text: 'Form every Sunday' },
  { key: 'touchpoints', title: 'Touchpoints', text: 'Count them in your weekly goal' },
  { key: 'autonomy', title: 'Client freedom', text: 'They can move workouts and add their own' },
]
