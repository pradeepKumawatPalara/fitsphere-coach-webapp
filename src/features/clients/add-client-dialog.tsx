import { useId, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAddClient } from '@/features/app/queries'
import { coachName } from '@/features/coaches/coach-utils'
import { ApiRequestError, type CoachMember } from '@/lib/api'
import {
  DEFAULT_SERVICES,
  EMPTY_DETAILS,
  GOALS,
  SEXES,
  TIME_ZONES,
  addClientSchema,
  latestBirthDate,
  toInviteDetails,
  type AddClientValues,
} from './add-client-schema'
import { ServiceSwitches } from './service-switches'

// "Add client" (board "02b · A · Add client"). The client is active at once (CW-ADR-033): no invitation,
// link or email (CLAUDE.md rule 10). They see what the coach filled in when they log in to the FitSphere
// app with the same email, so the note differs from the board's "She gets an email".

const MESSAGES: Record<string, string> = {
  ALREADY_INVITED:
    'An invitation to that email is already pending. Open the Invited list to resend or cancel it.',
  ALREADY_CLIENT: 'That person is already an active client of your team.',
  INVALID_COACH: 'That coach cannot take clients. Choose another coach.',
  FORBIDDEN: 'You can only add clients for yourself.',
  ADD_CLIENT_UNAVAILABLE: 'Adding clients is not switched on yet. Ask whoever runs the system.',
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Head coach: the active coaches to choose from. A coach gets no choice and invites for themselves. */
  coaches: CoachMember[]
  isHead: boolean
  meId: string | undefined
}

const selectClass = 'h-9 w-full rounded-lg border border-input bg-background px-3 text-sm'

/** A drop-down with an empty first choice, for the optional details. */
function SelectField({
  label,
  options,
  empty,
  ...props
}: {
  label: string
  options: ReadonlyArray<{ value: string; label: string }>
  empty: string
} & React.ComponentPropsWithoutRef<'select'>) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm leading-none font-medium">
        {label}
      </label>
      <select id={id} className={selectClass} {...props}>
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 space-y-2 border-0 p-0">
      <legend className="p-0 text-sm font-bold">{title}</legend>
      {children}
    </fieldset>
  )
}

/** The dialog shell. Its form is mounted fresh each time it opens, so every opening starts clean. */
export function AddClientDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-[90rem] gap-4 overflow-y-auto p-5 sm:max-w-[90rem]">
        <AddClientBody onClose={() => onOpenChange(false)} {...rest} />
      </DialogContent>
    </Dialog>
  )
}

function AddClientBody({
  onClose,
  coaches,
  isHead,
  meId,
}: Omit<Props, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const create = useAddClient()
  const [failure, setFailure] = useState<string | null>(null)
  const [result, setResult] = useState<{ name: string; email: string } | null>(null)
  const coachId = useId()
  const moreId = useId()
  const active = coaches.filter((c) => c.status === 'active')
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AddClientValues>({
    resolver: zodResolver(addClientSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      coachUserId: meId ?? '',
      services: DEFAULT_SERVICES,
      ...EMPTY_DETAILS,
    },
  })

  async function onSubmit(values: AddClientValues) {
    setFailure(null)
    try {
      const details = toInviteDetails(values)
      await create.mutateAsync({
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email.toLowerCase(),
        ...(isHead && values.coachUserId ? { coachUserId: values.coachUserId } : {}),
        services: values.services,
        ...(details ? { details } : {}),
      })
      setResult({ name: `${values.firstName} ${values.lastName}`, email: values.email.toLowerCase() })
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && MESSAGES[error.code]
          ? (MESSAGES[error.code] ?? '')
          : 'We could not add the client. Try again.',
      )
    }
  }

  if (result) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Client added</DialogTitle>
          <DialogDescription>
            {result.name} is now your client. You can plan their calendar straight away. When they log in to
            the FitSphere app with {result.email}, they will see the details you filled in.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </>
    )
  }

  return (
    <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-2.5">
      <DialogHeader className="gap-1">
        <DialogTitle>Add client</DialogTitle>
        <DialogDescription>Choose what you coach them on. They can be changed later.</DialogDescription>
      </DialogHeader>
      {failure ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
        >
          {failure}
        </p>
      ) : null}
      {/* Coaching services on the left (2) and the client's details on the right (8), so the dialog needs no scrolling. */}
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,8fr)] items-start gap-4">
        <div className="rounded-xl border border-border px-3 py-2">
          <Controller
            control={control}
            name="services"
            render={({ field }) => (
              <ServiceSwitches layout="list" value={field.value} onChange={field.onChange} />
            )}
          />
        </div>
        <div className="min-w-0 space-y-2.5">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-3">
            <TextField
              label="First name"
              autoComplete="off"
              error={errors.firstName?.message}
              {...register('firstName')}
            />
            <TextField
              label="Last name"
              autoComplete="off"
              error={errors.lastName?.message}
              {...register('lastName')}
            />
            <TextField
              label="Email"
              type="email"
              autoComplete="off"
              error={errors.email?.message}
              {...register('email')}
            />
            {isHead ? (
              <div className="space-y-1.5">
                <label htmlFor={coachId} className="text-sm leading-none font-medium">
                  Coach
                </label>
                <select
                  id={coachId}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  {...register('coachUserId')}
                >
                  {active.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.userId === meId ? `${coachName(c)} (me)` : coachName(c)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <section aria-labelledby={moreId} className="rounded-xl border border-border">
            <h3 id={moreId} className="px-3.5 pt-2.5 text-sm font-bold">
              More details <span className="font-normal text-muted-foreground">(optional)</span>
            </h3>
            <div className="space-y-2 p-3.5 pt-1.5">
              <p className="text-xs text-muted-foreground">
                Everything here is optional. What you fill about the person goes into their FitSphere profile,
                and they see it when they log in with this email. It is not shown back in your lists.
              </p>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] items-start gap-x-6 gap-y-3">
                <Section title="Coaching">
                  <SelectField label="Goal" empty="Not set" options={GOALS} {...register('goal')} />
                  <TextField
                    label="Referred by"
                    autoComplete="off"
                    error={errors.referredBy?.message}
                    {...register('referredBy')}
                  />
                  <SelectField
                    label="Time zone"
                    empty="Same as the gym (India)"
                    options={TIME_ZONES}
                    {...register('timeZone')}
                  />
                </Section>

                <Section title="About them">
                  <TextField
                    label="Date of birth"
                    type="date"
                    min="1900-01-01"
                    max={latestBirthDate()}
                    autoComplete="off"
                    error={errors.dateOfBirth?.message}
                    {...register('dateOfBirth')}
                  />
                  <SelectField label="Sex" empty="Not set" options={SEXES} {...register('sex')} />
                  <TextField
                    label="Height (cm)"
                    inputMode="numeric"
                    autoComplete="off"
                    error={errors.heightCm?.message}
                    {...register('heightCm')}
                  />
                  <TextField
                    label="Phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    placeholder="98765 43210"
                    hint="Indian mobile, 10 digits."
                    error={errors.phone?.message}
                    {...register('phone')}
                  />
                </Section>

                <Section title="Address">
                  <TextField
                    label="Address line 1"
                    autoComplete="off"
                    error={errors.addressLine1?.message}
                    {...register('addressLine1')}
                  />
                  <TextField
                    label="Address line 2"
                    autoComplete="off"
                    error={errors.addressLine2?.message}
                    {...register('addressLine2')}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      label="City"
                      autoComplete="off"
                      error={errors.city?.message}
                      {...register('city')}
                    />
                    <TextField
                      label="State"
                      autoComplete="off"
                      error={errors.state?.message}
                      {...register('state')}
                    />
                  </div>
                  <TextField
                    label="PIN code"
                    inputMode="numeric"
                    autoComplete="off"
                    error={errors.pinCode?.message}
                    {...register('pinCode')}
                  />
                </Section>

                <Section title="Starting targets">
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      label="Calories (kcal)"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.calories?.message}
                      {...register('calories')}
                    />
                    <TextField
                      label="Protein (g)"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.protein?.message}
                      {...register('protein')}
                    />
                    <TextField
                      label="Carbs (g)"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.carbs?.message}
                      {...register('carbs')}
                    />
                    <TextField
                      label="Fat (g)"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.fat?.message}
                      {...register('fat')}
                    />
                    <TextField
                      label="Fibre (g)"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.fibre?.message}
                      {...register('fibre')}
                    />
                    <TextField
                      label="Steps"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.steps?.message}
                      {...register('steps')}
                    />
                    <TextField
                      label="Water (L)"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="2.5"
                      error={errors.water?.message}
                      {...register('water')}
                    />
                    <TextField
                      label="Workouts a week"
                      inputMode="numeric"
                      autoComplete="off"
                      error={errors.weeklyWorkouts?.message}
                      {...register('weeklyWorkouts')}
                    />
                    <TextField
                      label="Body weight (kg)"
                      inputMode="decimal"
                      autoComplete="off"
                      error={errors.bodyWeightKg?.message}
                      {...register('bodyWeightKg')}
                    />
                  </div>
                </Section>
              </div>
            </div>
          </section>
        </div>
      </div>

      <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background px-5 py-3">
        <p className="text-xs text-muted-foreground">
          They are added to your clients now. They see these details when they log in to the FitSphere app
          with this email. No email is sent.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="action" disabled={isSubmitting}>
            {isSubmitting ? 'Adding…' : 'Add client'}
          </Button>
        </DialogFooter>
      </div>
    </form>
  )
}
