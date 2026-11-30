import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useInviteCoach } from '@/features/app/queries'
import { emailSchema } from '@/features/auth/schemas'
import { ApiRequestError, type InviteResult } from '@/lib/api'
import { InviteLinkNotice } from './invite-link-notice'

const schema = z.object({
  firstName: z.string().trim().min(1, 'Enter a first name.').max(50, 'Use at most 50 characters.'),
  lastName: z.string().trim().min(1, 'Enter a last name.').max(50, 'Use at most 50 characters.'),
  email: emailSchema,
})
type Values = z.infer<typeof schema>

const MESSAGES: Record<string, string> = {
  INVITE_LIMIT: 'You have reached the limit of 20 invitations a day. Try again tomorrow.',
  ALREADY_MEMBER: 'That person is already on your team.',
  ALREADY_INVITED: 'An invitation to that email is already pending. Resend it from the list instead.',
}

// "Add coach" (design: Coaches, state A). The coach joins only after accepting the invitation.
export function AddCoachDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const invite = useInviteCoach()
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<InviteResult | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) })

  function close(next: boolean) {
    if (!next) {
      reset()
      setFailure(null)
      setResult(null)
    }
    onOpenChange(next)
  }

  async function onSubmit(values: Values) {
    setFailure(null)
    try {
      const sent = await invite.mutateAsync({ firstName: values.firstName, lastName: values.lastName, email: values.email.toLowerCase() })
      if (sent.delivery === 'email') {
        toast.success(`Invitation sent to ${sent.invitation.email}`)
        close(false)
      } else {
        setResult(sent)
      }
    } catch (error) {
      setFailure(error instanceof ApiRequestError && MESSAGES[error.code] ? (MESSAGES[error.code] ?? '') : 'We could not send the invitation. Try again.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Invitation created</DialogTitle>
              <DialogDescription>{result.invitation.email} joins your team when they accept.</DialogDescription>
            </DialogHeader>
            <InviteLinkNotice result={result} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>Add coach</DialogTitle>
              <DialogDescription>They get an email to join your team. Adding coaches does not change what you pay.</DialogDescription>
            </DialogHeader>
            {failure ? (
              <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
                {failure}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <TextField label="First name" autoComplete="off" error={errors.firstName?.message} {...register('firstName')} />
              <TextField label="Last name" autoComplete="off" error={errors.lastName?.message} {...register('lastName')} />
            </div>
            <TextField label="Email" type="email" autoComplete="off" error={errors.email?.message} {...register('email')} />
            <div className="space-y-1.5">
              <label htmlFor="coach-role" className="text-sm leading-none font-medium">
                Role
              </label>
              <select
                id="coach-role"
                disabled
                className="h-9 w-full rounded-lg border border-input bg-muted px-3 text-sm"
                aria-describedby="coach-role-hint"
                defaultValue="coach"
              >
                <option value="coach">Coach: sees only their own clients</option>
              </select>
              <p id="coach-role-hint" className="text-xs text-muted-foreground">
                A gym has one head coach. You can hand that over later.
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Sending…' : 'Send invite'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
