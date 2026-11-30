import { z } from 'zod'

// Version of the "I am 18 or older" text the client app currently shows. The client API stores it
// with the confirmation time (its REQ-ACC-010), so both apps record the same text version.
export const AGE_CONFIRMATION_TEXT_VERSION = '2026-10-27'

export const emailSchema = z.email('Enter a valid email address.').max(254, 'That email address is too long.')

// Paste and password managers stay allowed (WCAG 3.3.8); there is no "retype it" field.
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(128, 'Use at most 128 characters.')
  .regex(/[A-Za-z]/, 'Include at least one letter.')
  .regex(/[0-9]/, 'Include at least one number.')

export const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  ageConfirmed: z.literal(true, { error: 'Confirm that you are 18 or older.' }),
  termsAccepted: z.literal(true, { error: 'Accept the terms to continue.' }),
})
export type SignUpValues = z.infer<typeof signUpSchema>

// The create-account tab of the sign-in design. Only email, password and the two confirmations are
// sent to the account service today (the backend is unchanged); the role, name, gym name and invite
// code are checked here the way the design shows them and are not saved yet.
export const signUpFormSchema = z
  .object({
    role: z.enum(['head', 'coach']),
    inviteCode: z.string().trim(),
    fullName: z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.'),
    email: emailSchema,
    gymName: z.string().trim().max(80, 'Use at most 80 characters.'),
    password: passwordSchema,
    ageConfirmed: z.literal(true, { error: 'Confirm that you are 18 or older.' }),
    termsAccepted: z.literal(true, { error: 'Accept the terms to continue.' }),
  })
  .superRefine((values, ctx) => {
    if (values.role === 'head' && values.gymName.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['gymName'],
        message: 'Enter your gym or business name. Your coaches will see it.',
      })
    }
    if (values.role === 'coach' && !/^[A-Za-z0-9]{6}$/.test(values.inviteCode)) {
      ctx.addIssue({
        code: 'custom',
        path: ['inviteCode'],
        message: 'Enter the 6-character code from your invite email.',
      })
    }
  })
export type SignUpFormValues = z.infer<typeof signUpFormSchema>

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.'),
})
export type LoginValues = z.infer<typeof loginSchema>

export const forgotSchema = z.object({ email: emailSchema })
export type ForgotValues = z.infer<typeof forgotSchema>

export const newPasswordSchema = z.object({ password: passwordSchema })
export type NewPasswordValues = z.infer<typeof newPasswordSchema>

export const setupSchema = z.object({
  ageConfirmed: z.literal(true, { error: 'Confirm that you are 18 or older.' }),
  termsAccepted: z.literal(true, { error: 'Accept the terms to continue.' }),
})
export type SetupValues = z.infer<typeof setupSchema>

export const teamSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name for your team.').max(80, 'Use at most 80 characters.'),
})
export type TeamValues = z.infer<typeof teamSchema>
