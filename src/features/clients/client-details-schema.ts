import { z } from 'zod'

import type { ClientProfileDetails, ClientProfileDetailsPatch } from '@/lib/api'
import { blank, decimal, latestBirthDate, optionalText, wholeNumber } from './add-client-schema'

// The two edit forms of the Profile and settings tab (CW-ADR-045, Proposed): personal details and address, and daily
// targets. The limits are the ones Add client uses (CW-ADR-032), which are the client app's own. A box left empty means
// "leave it as it is": a value cannot be cleared from here (ADR open point 3).

const ADDRESS_MESSAGE = 'Fill the whole address (line 1, city, state and PIN code) or leave it empty.'

export const personalSchema = z
  .object({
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
      .refine((v) => blank(v) || /^(\+91)?[\s-]?[6-9][0-9]{4}[\s-]?[0-9]{5}$/.test(v), 'Enter a 10-digit Indian mobile number starting with 6 to 9.'),
    addressLine1: optionalText('Address line 1', 100),
    addressLine2: optionalText('Address line 2', 100),
    city: optionalText('City', 60),
    state: optionalText('State', 60),
    pinCode: z
      .string()
      .trim()
      .refine((v) => blank(v) || /^[0-9]{6}$/.test(v), 'A PIN code has 6 digits.'),
  })
  .superRefine((v, ctx) => {
    const parts = [
      ['addressLine1', v.addressLine1],
      ['city', v.city],
      ['state', v.state],
      ['pinCode', v.pinCode],
    ] as const
    const given = parts.filter(([, value]) => !blank(value)).length
    if (given > 0 && given < 4) {
      for (const [path, value] of parts) if (blank(value)) ctx.addIssue({ code: 'custom', path: [path], message: ADDRESS_MESSAGE })
    }
    if (given === 0 && !blank(v.addressLine2)) ctx.addIssue({ code: 'custom', path: ['addressLine1'], message: ADDRESS_MESSAGE })
  })
export type PersonalValues = z.infer<typeof personalSchema>

export const targetsSchema = z.object({
  calories: wholeNumber('Calories', 0, 10000),
  protein: wholeNumber('Protein', 0, 500),
  carbs: wholeNumber('Carbs', 0, 1000),
  fat: wholeNumber('Fat', 0, 1000),
  fibre: wholeNumber('Fibre', 0, 200),
  water: wholeNumber('Water', 500, 6000),
  steps: wholeNumber('Steps', 0, 200000),
  weeklyWorkouts: wholeNumber('Workouts a week', 1, 14),
  bodyWeightKg: decimal('Body weight', 20, 300),
})
export type TargetsValues = z.infer<typeof targetsSchema>

const text = (value: number | string | null | undefined) => (value === null || value === undefined ? '' : String(value))

/** The saved details as the form's text boxes. */
export function personalDefaults(details: ClientProfileDetails): PersonalValues {
  const { profile } = details
  return {
    dateOfBirth: text(profile.dateOfBirth),
    sex: text(profile.sex),
    heightCm: text(profile.heightCm),
    phone: text(profile.phone),
    addressLine1: text(profile.address?.line1),
    addressLine2: text(profile.address?.line2),
    city: text(profile.address?.city),
    state: text(profile.address?.state),
    pinCode: text(profile.address?.pinCode),
  }
}

export function targetsDefaults(details: ClientProfileDetails): TargetsValues {
  const t = details.targets
  return {
    calories: text(t.calories),
    protein: text(t.protein),
    carbs: text(t.carbs),
    fat: text(t.fat),
    fibre: text(t.fibre),
    water: text(t.water),
    steps: text(t.steps),
    weeklyWorkouts: text(t.weeklyWorkouts),
    bodyWeightKg: text(t.bodyWeightKg),
  }
}

const clean = (value: string) => value.trim().replace(/[\s-]/g, '')

/** Only what the coach changed, as the API takes it. Empty when nothing changed. */
export function personalPatch(now: PersonalValues, saved: PersonalValues): ClientProfileDetailsPatch {
  const changed = (key: keyof PersonalValues) => !blank(now[key]) && now[key].trim() !== saved[key].trim()
  const profile: NonNullable<ClientProfileDetailsPatch['profile']> = {}
  if (changed('dateOfBirth')) profile.dateOfBirth = now.dateOfBirth.trim()
  if (changed('sex')) profile.sex = now.sex
  if (changed('heightCm')) profile.heightCm = Number(now.heightCm)
  if (changed('phone')) profile.phone = clean(now.phone)
  if (changed('addressLine1') || changed('addressLine2') || changed('city') || changed('state') || changed('pinCode')) {
    // the client app keeps an address only whole, so all of it goes together
    profile.address = {
      line1: now.addressLine1.trim(),
      ...(blank(now.addressLine2) ? {} : { line2: now.addressLine2.trim() }),
      city: now.city.trim(),
      state: now.state.trim(),
      pinCode: now.pinCode.trim(),
    }
  }
  return Object.keys(profile).length > 0 ? { profile } : {}
}

export function targetsPatch(now: TargetsValues, saved: TargetsValues): ClientProfileDetailsPatch {
  const targets: NonNullable<ClientProfileDetailsPatch['targets']> = {}
  for (const key of Object.keys(now) as Array<keyof TargetsValues>) {
    if (!blank(now[key]) && now[key].trim() !== saved[key].trim()) targets[key] = Number(now[key])
  }
  return Object.keys(targets).length > 0 ? { targets } : {}
}
