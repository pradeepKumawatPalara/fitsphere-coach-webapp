import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { useForm, useWatch } from 'react-hook-form'

import { CheckField, PasswordField, TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AuthLayout, FormError } from './auth-layout'
import { useAuth } from './auth-context'
import { AuthFlowError } from './auth-service'
import { rememberAgeConfirmed } from './pending-signup'
import { signUpFormSchema, type SignUpFormValues } from './schemas'

const ROLES = [
  { value: 'head', title: 'Head coach', text: 'Set up my gym and invite coaches' },
  { value: 'coach', title: 'Coach', text: 'I have an invite from my gym' },
] as const

export function SignUpPage() {
  const { service } = useAuth()
  const navigate = useNavigate()
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpFormSchema),
    defaultValues: { role: 'head', inviteCode: '', gymName: '' },
  })
  const role = useWatch({ control, name: 'role' })
  const password = useWatch({ control, name: 'password' }) ?? ''
  const rules = [
    { label: '10+ characters', ok: password.length >= 10 },
    { label: 'A number', ok: /[0-9]/.test(password) },
    { label: 'A letter', ok: /[A-Za-z]/.test(password) },
  ]

  async function onSubmit(values: SignUpFormValues) {
    setFailure(null)
    try {
      // Only the email and password go to the account service. The role, name, gym name and
      // invite code are not saved yet (the backend is unchanged): the team is still named on the
      // next screen after the email is confirmed.
      await service.signUp(values.email.toLowerCase(), values.password)
    } catch (error) {
      setFailure(
        error instanceof AuthFlowError && error.failure === 'weak_password'
          ? 'That password is too easy to guess. Try a longer one.'
          : 'We could not create your account right now. Try again.',
      )
      return
    }
    rememberAgeConfirmed()
    await navigate({ to: '/check-email', search: { email: values.email.toLowerCase() } })
  }

  return (
    <AuthLayout
      tab="signup"
      title="Create your account"
      subtitle="Pick how you're joining FitSphere Coach."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-extrabold text-accent-text">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="flex flex-col gap-[18px]">
        <FormError>{failure}</FormError>
        <fieldset className="grid grid-cols-2 gap-2.5 max-md:grid-cols-1">
          <legend className="sr-only">I am</legend>
          {ROLES.map((option) => (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer flex-col gap-[3px] rounded-2xl border-[1.5px] border-border bg-background px-3.5 py-3 has-[:checked]:border-primary has-[:checked]:bg-secondary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
              )}
            >
              <input type="radio" value={option.value} className="sr-only" {...register('role')} />
              <b className="text-sm">{option.title}</b>
              <span className="text-xs leading-4 font-semibold text-muted-foreground">{option.text}</span>
            </label>
          ))}
        </fieldset>
        {role === 'coach' ? (
          <TextField
            variant="auth"
            label="Invite code"
            autoComplete="one-time-code"
            placeholder="6 characters, e.g. IRN4K2"
            hint="It's in the invite email from your head coach. Opening the link in that email fills this in."
            error={errors.inviteCode?.message}
            {...register('inviteCode')}
          />
        ) : null}
        <TextField
          variant="auth"
          label="Full name"
          autoComplete="name"
          placeholder="e.g. Rahul Mehra"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <TextField
          variant="auth"
          label="Work email"
          type="email"
          autoComplete="email"
          placeholder="you@yourgym.com"
          error={errors.email?.message}
          {...register('email')}
        />
        {role === 'head' ? (
          <TextField
            variant="auth"
            label="Gym or business name"
            autoComplete="organization"
            placeholder="e.g. Iron Gym"
            error={errors.gymName?.message}
            {...register('gymName')}
          />
        ) : null}
        <PasswordField
          variant="auth"
          label="Password"
          autoComplete="new-password"
          placeholder="At least 10 characters"
          error={errors.password?.message}
          {...register('password')}
        />
        <ul aria-label="Password rules" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {rules.map((rule) => (
            <li
              key={rule.label}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-extrabold',
                rule.ok ? 'bg-success-soft text-success' : 'bg-field text-muted-foreground',
              )}
            >
              {rule.label}
              <span className="sr-only">{rule.ok ? ' (met)' : ' (not met yet)'}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2.5">
          <CheckField
            label="I am 18 years old or older."
            error={errors.ageConfirmed?.message}
            {...register('ageConfirmed')}
          />
          <CheckField
            label="I agree to the terms of use and privacy policy."
            error={errors.termsAccepted?.message}
            {...register('termsAccepted')}
          />
        </div>
        <Button
          type="submit"
          className="h-[52px] w-full rounded-[14px] text-[15px] font-extrabold"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? 'Creating account…'
            : role === 'head'
              ? 'Create account and set up gym'
              : 'Join my gym'}
        </Button>
      </form>
    </AuthLayout>
  )
}
