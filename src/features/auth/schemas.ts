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
// sent to the account service; the name is checked here as the design shows it. There is no role choice
// and no gym name: the FitSphere admin sets up gyms and invites head coaches, and head coaches invite
// coaches (CW-ADR-052). Each person joins with their invitation link; the API checks the email matches.
export const signUpFormSchema = z.object({
  fullName: z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.'),
  email: emailSchema,
  password: passwordSchema,
  ageConfirmed: z.literal(true, { error: 'Confirm that you are 18 or older.' }),
  termsAccepted: z.literal(true, { error: 'Accept the terms to continue.' }),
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
