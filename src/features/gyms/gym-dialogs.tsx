import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { toast } from 'sonner'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { ApiRequestError, type AdminGymDetail, type Invitation } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  useAdminCancelInvite,
  useAdminInvite,
  useGymNameTaken,
  useOnboardGym,
  usePromoteCoach,
  useRemoveCoach,
  useUpdateGym,
} from './gym-queries'
import {
  EMPTY_GYM,
  EMPTY_PERSON,
  GYM_ERRORS,
  INDIAN_STATES,
  gymDetailsSchema,
  gymInput,
  onboardSchema,
  personInput,
  personSchema,
  type GymDetailsValues,
  type OnboardValues,
  type PersonValues,
} from './schemas'

// Dialogs of the admin's Gyms page (boards 06 and 06b, CW-ADR-052). Invitation emails are not sent yet
// (CLAUDE.md rule 10): every invitation ends on a link the admin copies and shares by hand.

const messageFor = (error: unknown, fallback: string) =>
  error instanceof ApiRequestError ? (GYM_ERRORS[error.code] ?? fallback) : fallback

function Failure({ children }: { children: string | null }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
      {children}
    </p>
  )
}

/** A labelled native select, styled like the inputs. */
function SelectField({ label, error, children, ...props }: Omit<ComponentProps<'select'>, 'id'> & { label: ReactNode; error?: string | undefined }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm aria-invalid:border-destructive focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function SectionTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2.5 pt-1 text-[0.9375rem] font-extrabold">
      <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full bg-action text-xs text-action-foreground">
        {n}
      </span>
      {children}
    </p>
  )
}

type GymFieldErrors = FieldErrors<GymDetailsValues> | undefined

/** The gym fields, shared by Onboard gym and Edit gym details. `prefix` is 'gym.' inside the onboarding form. */
function GymFields({
  register,
  errors,
  prefix,
  nameWarning,
  onNameBlur,
}: {
  // The two forms have different value types; both have these fields under `prefix`.
  register: UseFormRegister<never>
  errors: GymFieldErrors
  prefix: '' | 'gym.'
  nameWarning: string | null
  onNameBlur: (name: string) => void
}) {
  const reg = (field: keyof GymDetailsValues) => register(`${prefix}${field}` as never)
  const name = reg('name')
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label="Gym name *"
          aria-required="true"
          placeholder="e.g. Iron Gym"
          autoComplete="organization"
          error={errors?.name?.message}
          hint={nameWarning ?? 'Shown to coaches and in the client app.'}
          {...name}
          onBlur={(event) => {
            void name.onBlur(event)
            onNameBlur(event.currentTarget.value)
          }}
        />
        <TextField label="Gym phone *" aria-required="true" type="tel" autoComplete="off" error={errors?.phone?.message} {...reg('phone')} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Gym email (optional)" type="email" autoComplete="off" error={errors?.email?.message} {...reg('email')} />
        <TextField label="Address line (optional)" placeholder="Building, street" autoComplete="off" error={errors?.addressLine?.message} {...reg('addressLine')} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <TextField label="Area / locality *" aria-required="true" autoComplete="off" error={errors?.area?.message} {...reg('area')} />
        <TextField label="City *" aria-required="true" autoComplete="off" error={errors?.city?.message} {...reg('city')} />
        <TextField label="PIN code *" aria-required="true" inputMode="numeric" maxLength={6} autoComplete="off" error={errors?.pinCode?.message} {...reg('pinCode')} />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <SelectField label="State *" aria-required="true" error={errors?.state?.message} {...reg('state')}>
          <option value="">Choose a state</option>
          {INDIAN_STATES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </SelectField>
        <SelectField label="Time zone" value="Asia/Kolkata" disabled onChange={() => undefined}>
          <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
        </SelectField>
        <TextField label="GSTIN (optional)" placeholder="15 characters" autoComplete="off" error={errors?.gstin?.message} {...reg('gstin')} />
      </div>
    </>
  )
}

/** After an invitation is made: the link to copy. */
function InviteLinkPanel({ name, email, link, note }: { name: string; email: string; link: string; note?: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div role="status" className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Emails aren't sent yet. Copy the link and send it to {email} yourself. It works once, only for that email, for 7 days.
      </p>
      <div className="flex items-center gap-2 rounded-xl bg-field p-2.5">
        <input
          readOnly
          aria-label={`Invitation link for ${name}`}
          value={link}
          onFocus={(event) => event.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-card px-2 text-xs"
        />
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      {note ? <p className="rounded-xl bg-accent p-3 text-sm font-bold text-accent-text">{note}</p> : null}
    </div>
  )
}

export type LinkResult = { title: string; name: string; email: string; link: string; note?: string }

export function InviteLinkDialog({ result, onClose }: { result: LinkResult | null; onClose: () => void }) {
  return (
    <Dialog open={result !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{result?.title}</DialogTitle>
          <DialogDescription className="sr-only">Copy the invitation link and share it.</DialogDescription>
        </DialogHeader>
        {result ? <InviteLinkPanel name={result.name} email={result.email} link={result.link} {...(result.note ? { note: result.note } : {})} /> : null}
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const newKey = () => crypto.randomUUID()

/** Onboard gym: the gym's details, then the head coach invitation. "Save gym only" skips the invitation. */
export function OnboardGymDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; onDone: (gymId: string) => void }) {
  const onboard = useOnboardGym()
  const nameTaken = useGymNameTaken()
  // One key per form: a retried or double-clicked save makes one gym (FUNC-012).
  const [requestKey, setRequestKey] = useState(newKey)
  const [failure, setFailure] = useState<string | null>(null)
  const [nameWarning, setNameWarning] = useState<string | null>(null)
  const [done, setDone] = useState<LinkResult | null>(null)
  const {
    register,
    handleSubmit,
    trigger,
    getValues,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<OnboardValues>({ resolver: zodResolver(onboardSchema), defaultValues: { gym: EMPTY_GYM, headCoach: EMPTY_PERSON } })

  function close(next: boolean) {
    if (!next) {
      reset({ gym: EMPTY_GYM, headCoach: EMPTY_PERSON })
      setFailure(null)
      setNameWarning(null)
      setDone(null)
      setRequestKey(newKey())
    }
    onOpenChange(next)
  }

  async function checkName(name: string) {
    if (!name.trim()) return setNameWarning(null)
    try {
      setNameWarning((await nameTaken(name.trim())).taken ? 'Another gym is already called this. You can still save.' : null)
    } catch {
      setNameWarning(null)
    }
  }

  async function save(values: OnboardValues, invite: boolean) {
    setFailure(null)
    try {
      const result = await onboard.mutateAsync({
        requestKey,
        gym: gymInput(values.gym),
        ...(invite ? { headCoach: personInput(values.headCoach) } : {}),
      })
      onDone(result.gym.id)
      if (invite && result.inviteLink) {
        const name = `${values.headCoach.firstName.trim()} ${values.headCoach.lastName.trim()}`
        setDone({
          title: `Share this link with ${name}`,
          name,
          email: values.headCoach.email.trim().toLowerCase(),
          link: result.inviteLink,
          note: `${result.gym.name} shows "Invite pending" until ${values.headCoach.firstName.trim()} accepts. Then it becomes Active and they can invite their coaches.`,
        })
      } else {
        toast.success(result.replayed ? `${result.gym.name} was already saved` : `${result.gym.name} saved. No head coach yet.`)
        close(false)
      }
    } catch (error) {
      setFailure(messageFor(error, 'We could not save the gym. Try again.'))
    }
  }

  async function saveGymOnly() {
    if (await trigger('gym')) await save(getValues(), false)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-[48.75rem]">
        {done ? (
          <>
            <DialogHeader>
              <span className="inline-flex h-6 w-fit items-center rounded-full bg-success-soft px-2.5 text-xs font-extrabold text-success">Gym saved</span>
              <DialogTitle>{done.title}</DialogTitle>
              <DialogDescription className="sr-only">The gym is saved. Copy the head coach's invitation link.</DialogDescription>
            </DialogHeader>
            <InviteLinkPanel name={done.name} email={done.email} link={done.link} {...(done.note ? { note: done.note } : {})} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={(e) => void handleSubmit((v) => save(v, true))(e)} noValidate className="space-y-3">
            <DialogHeader>
              <DialogTitle className="text-[1.375rem] font-extrabold">Onboard gym</DialogTitle>
              <DialogDescription>
                Add the gym's details, then invite the one head coach who runs it. They set their own password when they accept. Fields marked * are required.
              </DialogDescription>
            </DialogHeader>
            <Failure>{failure}</Failure>
            <SectionTitle n={1}>Gym details</SectionTitle>
            <GymFields register={register as UseFormRegister<never>} errors={errors.gym} prefix="gym." nameWarning={nameWarning} onNameBlur={(n) => void checkName(n)} />
            <SectionTitle n={2}>Head coach invite</SectionTitle>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="First name *" aria-required="true" autoComplete="off" error={errors.headCoach?.firstName?.message} {...register('headCoach.firstName')} />
              <TextField label="Last name *" aria-required="true" autoComplete="off" error={errors.headCoach?.lastName?.message} {...register('headCoach.lastName')} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Email *"
                aria-required="true"
                type="email"
                autoComplete="off"
                hint="The invite works only for this email."
                error={errors.headCoach?.email?.message}
                {...register('headCoach.email')}
              />
              <TextField
                label="Mobile (optional)"
                type="tel"
                autoComplete="off"
                hint="Only for the admin to reach them. Not shown to clients."
                error={errors.headCoach?.phone?.message}
                {...register('headCoach.phone')}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              A person can belong to one gym only. Emails already in a gym are refused. You can also save the gym now and invite the head coach later.
            </p>
            <DialogFooter className="border-t border-border pt-3.5">
              <Button type="button" variant="ghost" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="button" variant="outline" disabled={isSubmitting || onboard.isPending} onClick={() => void saveGymOnly()}>
                Save gym only
              </Button>
              <Button type="submit" variant="action" disabled={isSubmitting || onboard.isPending}>
                {onboard.isPending ? 'Saving…' : 'Save and invite'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Edit gym details. Head coach details are not edited here: use Replace head coach. */
export function EditGymDialog({ gym, onClose }: { gym: AdminGymDetail['gym'] | null; onClose: () => void }) {
  return (
    <Dialog open={gym !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-[48.75rem]">
        {gym ? <EditGymForm key={gym.id} gym={gym} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function EditGymForm({ gym, onClose }: { gym: AdminGymDetail['gym']; onClose: () => void }) {
  const update = useUpdateGym(gym.id)
  const nameTaken = useGymNameTaken()
  const [failure, setFailure] = useState<string | null>(null)
  const [nameWarning, setNameWarning] = useState<string | null>(null)
  const initial: GymDetailsValues = {
    name: gym.name,
    phone: gym.phone ?? '',
    email: gym.email ?? '',
    addressLine: gym.addressLine ?? '',
    area: gym.area ?? '',
    city: gym.city ?? '',
    state: gym.state ?? '',
    pinCode: gym.pinCode ?? '',
    gstin: gym.gstin ?? '',
  }
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<GymDetailsValues>({ resolver: zodResolver(gymDetailsSchema), defaultValues: initial })

  async function checkName(name: string) {
    if (!name.trim() || name.trim() === gym.name) return setNameWarning(null)
    try {
      setNameWarning((await nameTaken(name.trim(), gym.id)).taken ? 'Another gym is already called this. You can still save.' : null)
    } catch {
      setNameWarning(null)
    }
  }

  async function save(values: GymDetailsValues) {
    setFailure(null)
    const changed = (Object.keys(dirtyFields) as Array<keyof GymDetailsValues>).filter((k) => dirtyFields[k])
    if (changed.length === 0) return onClose()
    const patch = Object.fromEntries(changed.map((k) => [k, k === 'gstin' ? values[k].toUpperCase() : values[k].trim()]))
    try {
      await update.mutateAsync(patch)
      toast.success('Gym details saved')
      onClose()
    } catch (error) {
      setFailure(messageFor(error, 'We could not save the gym details. Try again.'))
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(save)(e)} noValidate className="space-y-3">
      <DialogHeader>
        <DialogTitle>Edit gym details</DialogTitle>
        <DialogDescription>Head coach details are not edited here: use Replace head coach.</DialogDescription>
      </DialogHeader>
      <Failure>{failure}</Failure>
      <GymFields register={register as UseFormRegister<never>} errors={errors} prefix="" nameWarning={nameWarning} onNameBlur={(n) => void checkName(n)} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export type InviteMode = { gymId: string; gymName: string; role: 'head_coach' | 'coach'; replacing?: string | null }

/** Invite a coach (any gym, even one with no head coach), a head coach, or a replacement head coach. */
export function InviteDialog({ mode, onClose, onLink }: { mode: InviteMode | null; onClose: () => void; onLink: (result: LinkResult) => void }) {
  return (
    <Dialog open={mode !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[35rem]">{mode ? <InviteForm key={`${mode.gymId}-${mode.role}`} mode={mode} onClose={onClose} onLink={onLink} /> : null}</DialogContent>
    </Dialog>
  )
}

function InviteForm({ mode, onClose, onLink }: { mode: InviteMode; onClose: () => void; onLink: (result: LinkResult) => void }) {
  const invite = useAdminInvite(mode.gymId)
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PersonValues>({ resolver: zodResolver(personSchema), defaultValues: EMPTY_PERSON })
  const head = mode.role === 'head_coach'

  async function send(values: PersonValues) {
    setFailure(null)
    try {
      const result = await invite.mutateAsync({ role: mode.role, ...personInput(values) })
      const name = `${values.firstName.trim()} ${values.lastName.trim()}`
      onClose()
      if (result.inviteLink) {
        onLink({
          title: `Share this link with ${name}`,
          name,
          email: result.invitation.email,
          link: result.inviteLink,
          note: mode.replacing
            ? `When ${values.firstName.trim()} accepts, they become head coach and ${mode.replacing} becomes a coach with their clients.`
            : head
              ? `${mode.gymName} becomes Active when ${values.firstName.trim()} accepts.`
              : `${values.firstName.trim()} joins ${mode.gymName} as a coach and sees only their own clients.`,
        })
      }
    } catch (error) {
      setFailure(messageFor(error, 'We could not create the invitation. Try again.'))
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(send)(e)} noValidate className="space-y-4">
      <DialogHeader>
        <DialogTitle>
          {mode.replacing ? `Replace ${mode.replacing} at ${mode.gymName}` : head ? `Invite a head coach to ${mode.gymName}` : `Invite a coach to ${mode.gymName}`}
        </DialogTitle>
        <DialogDescription>
          {mode.replacing
            ? `Invite the new head coach. ${mode.replacing} stays head coach until the invite is accepted.`
            : head
              ? 'They run the gym and invite its coaches. They set their own password when they accept.'
              : 'They join as a coach and see only their own clients. The head coach sees this invite on their Coaches page.'}
        </DialogDescription>
      </DialogHeader>
      <Failure>{failure}</Failure>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="First name *" aria-required="true" autoComplete="off" error={errors.firstName?.message} {...register('firstName')} />
        <TextField label="Last name *" aria-required="true" autoComplete="off" error={errors.lastName?.message} {...register('lastName')} />
      </div>
      <TextField label="Email *" aria-required="true" type="email" autoComplete="off" error={errors.email?.message} {...register('email')} />
      {head ? <TextField label="Mobile (optional)" type="tel" autoComplete="off" hint="Only for the admin to reach them." error={errors.phone?.message} {...register('phone')} /> : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create invite link'}
        </Button>
      </DialogFooter>
    </form>
  )
}

type Coach = AdminGymDetail['coaches'][number]
const nameOf = (c: { name: string | null; email: string }) => c.name ?? c.email

/** Promote one of the gym's coaches. The current head coach becomes a coach and keeps their clients. */
export function PromoteCoachDialog({
  gym,
  coaches,
  open,
  onClose,
}: {
  gym: { id: string; name: string }
  coaches: Coach[]
  open: boolean
  onClose: () => void
}) {
  const promote = usePromoteCoach(gym.id)
  const groupId = useId()
  const candidates = coaches.filter((c) => c.role === 'coach')
  const head = coaches.find((c) => c.role === 'head_coach')
  const [picked, setPicked] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const choice = candidates.find((c) => c.userId === picked)

  function close() {
    setPicked(null)
    setFailure(null)
    onClose()
  }

  async function confirm() {
    if (!choice) return
    setFailure(null)
    try {
      await promote.mutateAsync(choice.userId)
      toast.success(`${nameOf(choice)} is now head coach of ${gym.name}`)
      close()
    } catch (error) {
      setFailure(messageFor(error, 'We could not change the head coach. Try again.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-[35rem]">
        <DialogHeader>
          <DialogTitle>New head coach for {gym.name}</DialogTitle>
          <DialogDescription>Pick one of the gym's coaches. Only names and client counts are shown.</DialogDescription>
        </DialogHeader>
        <Failure>{failure}</Failure>
        {candidates.length === 0 ? (
          <p className="rounded-xl bg-field p-4 text-sm">This gym has no coaches to promote yet. Invite a head coach instead.</p>
        ) : (
          <div role="radiogroup" aria-labelledby={`${groupId}-label`} className="space-y-2">
            <span id={`${groupId}-label`} className="sr-only">
              Coaches
            </span>
            {candidates.map((c) => (
              <label key={c.userId} className={cn('flex cursor-pointer items-center gap-3 rounded-[0.875rem] border border-border px-3 py-2.5 text-sm font-bold', picked === c.userId && 'border-primary bg-accent')}>
                <input type="radio" name={`${groupId}-coach`} className="size-[1.125rem] accent-primary" checked={picked === c.userId} onChange={() => setPicked(c.userId)} />
                <span className="min-w-0 flex-1 truncate">{nameOf(c)}</span>
                <small className="text-xs font-bold text-muted-foreground">
                  {c.clients} {c.clients === 1 ? 'client' : 'clients'}
                </small>
              </label>
            ))}
          </div>
        )}
        {head && choice ? (
          <p className="rounded-xl bg-accent p-3 text-sm font-bold text-accent-text">
            {nameOf(head)} (head coach now) becomes a coach and keeps their {head.clients} {head.clients === 1 ? 'client' : 'clients'}.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="action" disabled={!choice || promote.isPending} onClick={() => void confirm()}>
            {choice ? `Make ${nameOf(choice).split(/\s+/)[0] ?? ''} head coach` : 'Choose a coach'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Remove a coach from the gym, which frees them to join another. Only coaches with no active clients. */
export function RemoveCoachDialog({
  gym,
  coaches,
  open,
  onClose,
}: {
  gym: { id: string; name: string }
  coaches: Coach[]
  open: boolean
  onClose: () => void
}) {
  const remove = useRemoveCoach(gym.id)
  const groupId = useId()
  const candidates = coaches.filter((c) => c.role === 'coach')
  const [picked, setPicked] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const choice = candidates.find((c) => c.userId === picked)

  function close() {
    setPicked(null)
    setFailure(null)
    onClose()
  }

  async function confirm() {
    if (!choice) return
    setFailure(null)
    try {
      await remove.mutateAsync(choice.userId)
      toast.success(`${nameOf(choice)} was removed from ${gym.name}`)
      close()
    } catch (error) {
      setFailure(messageFor(error, 'We could not remove the coach. Try again.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-[35rem]">
        <DialogHeader>
          <DialogTitle>Remove a coach from {gym.name}</DialogTitle>
          <DialogDescription>Only coaches with no active clients can be removed. They're then free to join another gym.</DialogDescription>
        </DialogHeader>
        <Failure>{failure}</Failure>
        {candidates.length === 0 ? (
          <p className="rounded-xl bg-field p-4 text-sm">This gym has no coaches to remove.</p>
        ) : (
          <div role="radiogroup" aria-labelledby={`${groupId}-label`} className="space-y-2">
            <span id={`${groupId}-label`} className="sr-only">
              Coaches
            </span>
            {candidates.map((c) => {
              const busy = c.clients > 0
              return (
                <label
                  key={c.userId}
                  className={cn(
                    'flex items-center gap-3 rounded-[0.875rem] border border-border px-3 py-2.5 text-sm font-bold',
                    busy ? 'cursor-not-allowed opacity-55' : 'cursor-pointer',
                    picked === c.userId && 'border-primary bg-accent',
                  )}
                >
                  <input type="radio" name={`${groupId}-coach`} className="size-[1.125rem] accent-primary" disabled={busy} checked={picked === c.userId} onChange={() => setPicked(c.userId)} />
                  <span className="min-w-0 flex-1 truncate">{nameOf(c)}</span>
                  <small className="text-xs font-bold text-muted-foreground">
                    {c.clients} {c.clients === 1 ? 'client' : 'clients'}
                    {busy ? ' · move them first' : ''}
                  </small>
                </label>
              )
            })}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!choice || remove.isPending} onClick={() => void confirm()}>
            {choice ? `Remove ${nameOf(choice)}` : 'Choose a coach'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Cancel an invitation: the link stops working at once. */
export function CancelInviteDialog({
  gym,
  invitation,
  onClose,
}: {
  gym: { id: string; name: string }
  invitation: Pick<Invitation, 'id' | 'email' | 'invitedName' | 'role'> | null
  onClose: () => void
}) {
  const cancel = useAdminCancelInvite(gym.id)
  const who = invitation?.invitedName ?? invitation?.email ?? ''
  async function confirm() {
    if (!invitation) return
    try {
      await cancel.mutateAsync(invitation.id)
      toast.success('Invitation cancelled')
    } catch (error) {
      toast.error(messageFor(error, 'We could not cancel the invitation. Try again.'))
    }
    onClose()
  }
  return (
    <Dialog open={invitation !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>Cancel {who.split(/\s+/)[0]}'s invite?</DialogTitle>
          <DialogDescription>
            Their link stops working right away.
            {invitation?.role === 'head_coach' ? ` ${gym.name} shows "No head coach" until you invite someone, unless it already has one.` : ''}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep invite
          </Button>
          <Button variant="destructive" disabled={cancel.isPending} onClick={() => void confirm()}>
            Cancel invite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
