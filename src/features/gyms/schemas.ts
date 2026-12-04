import { z } from 'zod'

import { emailSchema } from '@/features/auth/schemas'

// The Onboard gym and Edit gym details forms (board 06, CW-ADR-052). The API checks the same rules.

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir',
  'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura',
  'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const

const phone = z
  .string()
  .trim()
  .max(20, 'Use at most 20 characters.')
  .regex(/^\+?[0-9 ()-]*$/, 'Use digits, spaces, brackets, dashes and an optional +.')
  .refine((v) => {
    const digits = v.replace(/\D/g, '').length
    return digits >= 10 && digits <= 13
  }, 'Enter a 10-digit mobile or landline number.')

const optional = <T extends z.ZodType>(schema: T) => z.union([z.literal(''), schema])

export const gymDetailsSchema = z.object({
  name: z.string().trim().min(1, 'Enter the gym name.').max(80, 'Use at most 80 characters.'),
  phone,
  email: optional(emailSchema),
  addressLine: z.string().trim().max(160, 'Use at most 160 characters.'),
  area: z.string().trim().min(1, 'Enter the area or locality.').max(80, 'Use at most 80 characters.'),
  city: z.string().trim().min(1, 'Enter the city.').max(80, 'Use at most 80 characters.'),
  state: z.string().trim().min(1, 'Choose the state.').max(60),
  pinCode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'PIN code has 6 digits.'),
  gstin: optional(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'GSTIN has 15 characters: 2 digits, then letters and digits.'),
  ),
})
export type GymDetailsValues = z.infer<typeof gymDetailsSchema>

export const personSchema = z.object({
  firstName: z.string().trim().min(1, 'Enter a first name.').max(50, 'Use at most 50 characters.'),
  lastName: z.string().trim().min(1, 'Enter a last name.').max(50, 'Use at most 50 characters.'),
  email: emailSchema,
  phone: optional(phone),
})
export type PersonValues = z.infer<typeof personSchema>

/** Onboard gym: the head coach part is checked only for "Save and invite". */
export const onboardSchema = z.object({ gym: gymDetailsSchema, headCoach: personSchema })
export type OnboardValues = z.infer<typeof onboardSchema>
export const gymOnlySchema = z.object({ gym: gymDetailsSchema, headCoach: z.unknown() })

export const EMPTY_GYM: GymDetailsValues = { name: '', phone: '', email: '', addressLine: '', area: '', city: '', state: '', pinCode: '', gstin: '' }
export const EMPTY_PERSON: PersonValues = { firstName: '', lastName: '', email: '', phone: '' }

/** The form's values as the API takes them: blank optional fields left out. */
export function gymInput(values: GymDetailsValues) {
  return {
    name: values.name.trim(),
    phone: values.phone.trim(),
    area: values.area.trim(),
    city: values.city.trim(),
    state: values.state,
    pinCode: values.pinCode.trim(),
    ...(values.email ? { email: values.email.trim().toLowerCase() } : {}),
    ...(values.addressLine.trim() ? { addressLine: values.addressLine.trim() } : {}),
    ...(values.gstin ? { gstin: values.gstin.trim().toUpperCase() } : {}),
  }
}

export function personInput(values: PersonValues) {
  return {
    firstName: values.firstName.trim(),
    lastName: values.lastName.trim(),
    email: values.email.trim().toLowerCase(),
    ...(values.phone ? { phone: values.phone.trim() } : {}),
  }
}

/** Plain messages for the API's answers on this page. */
export const GYM_ERRORS: Record<string, string> = {
  MEMBER_OF_ANOTHER_GYM: 'This person already belongs to a gym. One person can be in one gym only.',
  INVITEE_IS_ADMIN: 'That email belongs to a FitSphere admin and cannot join a gym.',
  ALREADY_MEMBER: 'That person is already in this gym.',
  ALREADY_INVITED: 'An invitation to that email is already pending for this gym. Resend it instead.',
  HEAD_COACH_ALREADY_INVITED: 'This gym already has a pending head coach invitation. Resend or cancel it first.',
  HEAD_COACH_TAKEN: 'Someone else just became head coach of this gym. Refresh to see who.',
  COACH_HAS_CLIENTS: 'This coach still has active clients. The head coach must move them first.',
  CANNOT_DEACTIVATE_HEAD: 'The head coach cannot be removed. Make another coach head coach first.',
  INVALID_COACH: 'That person is not a coach in this gym.',
  INVITE_INVALID: 'This invitation is no longer valid. Refresh the page.',
  INVITE_EXPIRED: 'This invitation has expired. Resend it to make a new link.',
  VALIDATION_FAILED: 'Some details are missing or not valid.',
  NOT_FOUND: 'This gym no longer exists. Refresh the page.',
}
