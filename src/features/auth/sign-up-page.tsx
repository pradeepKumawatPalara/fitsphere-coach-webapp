import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { useForm, useWatch } from 'react-hook-form'

import { CheckField, PasswordField, TextField } from '@/components/form-field'
import { LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { INVITE_MESSAGES, readInviteToken, rememberInviteToken, roleText } from '@/features/invitations/pending-invite'
import { useInvitationPreview } from '@/features/invitations/use-invitation-preview'
import { ApiRequestError, type InvitationPreview } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AuthLayout, FormError } from './auth-layout'
import { useAuth } from './auth-context'
import { AuthFlowError } from './auth-service'
import { rememberAgeConfirmed } from './pending-signup'
import { signUpFormSchema, type SignUpFormValues } from './schemas'

// Create account. Opened from an invitation link (CW-ADR-031) it is "Join {gym}": the email and the role
// come from the invitation, so the person cannot pick another email. The API still refuses to let any other
// email accept the invitation. Without an invitation it is the plain form: nobody sets up a gym here any more,
// the FitSphere admin does (CW-ADR-052), so it reminds the person to use the email they were invited with.
export function SignUpPage({ invite }: { invite?: string | undefined }) {
  // The link in the address, or the one the person opened earlier in this tab (before choosing Create account).
  const token = invite ?? readInviteToken() ?? undefined
  const preview = useInvitationPreview(token)

  if (token && preview.isPending) {
    return (
      <AuthLayout tab="signup" title="Create your account">
        <LoadingState label="Opening your invitation" />
      </AuthLayout>
    )
  }
  if (token && preview.isSuccess) return <SignUpForm invitation={preview.data} token={token} />
  // A link in the address that does not work says so. An old link left in this tab is ignored: the
  // person is just creating an account.
  if (invite && preview.isError) {
    const code = preview.error instanceof ApiRequestError ? preview.error.code : ''
    return (
      <AuthLayout
        tab="signup"
        title="We could not open this invitation"
        subtitle={INVITE_MESSAGES[code] ?? 'We could not open this invitation. Check your connection and try again.'}
      >
        <Link to="/login" className="text-sm font-bold underline">
          Go to sign in
        </Link>
      </AuthLayout>
    )
  }
  return <SignUpForm />
}

function SignUpForm({ invitation, token }: { invitation?: InvitationPreview; token?: string }) {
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
    defaultValues: invitation ? { email: invitation.email, fullName: invitation.invitedName ?? '' } : {},
  })
  const invitedBy = invitation?.role === 'head_coach' ? 'FitSphere' : 'your head coach'
  const password = useWatch({ control, name: 'password' }) ?? ''
  const rules = [
    { label: '10+ characters', ok: password.length >= 10 },
    { label: 'A number', ok: /[0-9]/.test(password) },
    { label: 'A letter', ok: /[A-Za-z]/.test(password) },
  ]

  async function onSubmit(values: SignUpFormValues) {
    setFailure(null)
    // From an invitation the email is the invited one, whatever the field holds.
    const email = (invitation?.email ?? values.email).toLowerCase()
    try {
      // Only the email and password go to the account service. The person joins their gym through the
      // invitation; the API lets only the account with the invited email accept it.
      await service.signUp(email, values.password)
    } catch (error) {
      setFailure(
        error instanceof AuthFlowError && error.failure === 'weak_password'
          ? 'That password is too easy to guess. Try a longer one.'
          : 'We could not create your account right now. Try again.',
      )
      return
    }
    rememberAgeConfirmed()
    // After the email is confirmed the welcome page joins the team with this link.
    if (token) rememberInviteToken(token)
    await navigate({ to: '/check-email', search: { email } })
  }

  return (
    <AuthLayout
      tab="signup"
      title={invitation ? `Join ${invitation.gymName}` : 'Create your account'}
      subtitle={
        invitation
          ? `You are joining ${invitation.gymName} as ${roleText(invitation.role)}. Create your account with the email ${invitedBy} invited.`
          : 'FitSphere coaches join with an invitation.'
      }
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
        {invitation ? null : (
          <p className="rounded-2xl bg-field px-3.5 py-3 text-xs leading-4 font-semibold text-muted-foreground">
            Use the email address your invitation was sent to, then open the invitation link to join your gym. Gyms are set up by FitSphere.
          </p>
        )}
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
          {...(invitation ? { readOnly: true, hint: `This is the email ${invitedBy} invited. It cannot be changed.` } : {})}
          {...register('email')}
        />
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
            : invitation
              ? `Join ${invitation.gymName}`
              : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  )
}
