import { zodResolver } from '@hookform/resolvers/zod'
import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { ApiRequestError, type ClientProfileDetails } from '@/lib/api'
import { SEXES, latestBirthDate } from './add-client-schema'
import {
  personalDefaults,
  personalPatch,
  personalSchema,
  targetsDefaults,
  targetsPatch,
  targetsSchema,
  type PersonalValues,
  type TargetsValues,
} from './client-details-schema'
import type { DetailsSection } from './client-details-cards'
import { useClientProfileDetails, useUpdateClientProfileDetails } from './client-queries'

// The side drawer that opens from the ✎ on the Personal details and Daily targets cards (board 02i | 5, CW-ADR-045
// Proposed). It has the shell of the other drawers (close, "Name · Profile", title) and one form. Only the boxes that
// changed are sent, and a box left empty keeps the saved value. The coach can set the client's first and last name
// (they show locked in the client's app, CW-ADR-048); the email is shown, not editable: it is the client's sign-in.

const MESSAGES: Record<string, string> = {
  DETAILS_UNAVAILABLE: 'Changing details is not switched on yet. Ask whoever runs the system.',
  NOT_FOUND: 'This client is no longer yours to change.',
  VALIDATION_FAILED: 'One of the values is not accepted. Check the boxes and try again.',
}

function SelectField({ label, ...props }: { label: string } & React.ComponentPropsWithoutRef<'select'>) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm leading-none font-medium">
        {label}
      </label>
      <select
        id={id}
        className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
        {...props}
      >
        <option value="">Not set</option>
        {SEXES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function FormFooter({ busy, changed, onClose }: { busy: boolean; changed: boolean; onClose: () => void }) {
  return (
    <div className="sticky bottom-0 -mx-[1.375rem] mt-auto flex items-center gap-2 border-t border-border bg-popover px-[1.375rem] py-3">
      <p className="m-0 flex-1 text-xs text-muted-foreground">
        The client sees the change in their app straight away.
      </p>
      <Button type="button" variant="outline" onClick={onClose}>
        Cancel
      </Button>
      <Button type="submit" variant="action" disabled={!changed || busy}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </div>
  )
}

function useSaver(clientId: string, onClose: () => void) {
  const update = useUpdateClientProfileDetails(clientId)
  const [failure, setFailure] = useState<string | null>(null)
  async function save(patch: Parameters<typeof update.mutateAsync>[0]) {
    setFailure(null)
    try {
      await update.mutateAsync(patch)
      toast.success('Details saved')
      onClose()
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && MESSAGES[error.code]
          ? (MESSAGES[error.code] ?? '')
          : 'We could not save the changes. Try again.',
      )
    }
  }
  return { failure, save }
}

const Failure = ({ text }: { text: string | null }) =>
  text ? (
    <p
      role="alert"
      className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
    >
      {text}
    </p>
  ) : null

function PersonalForm({
  clientId,
  name,
  details,
  onClose,
}: {
  clientId: string
  name: string
  details: ClientProfileDetails
  onClose: () => void
}) {
  const saved = personalDefaults(details, name)
  const { failure, save } = useSaver(clientId, onClose)
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<PersonalValues>({ resolver: zodResolver(personalSchema), defaultValues: saved })
  // useWatch types the values as partial; every box starts from `saved`, so fill any gap from it
  const patch = personalPatch({ ...saved, ...useWatch({ control }) }, saved)
  const changed = Object.keys(patch).length > 0
  return (
    <form
      onSubmit={(e) => void handleSubmit(() => save(patch))(e)}
      noValidate
      className="flex min-h-full flex-col gap-4"
    >
      <Failure text={failure} />
      <dl className="m-0 grid grid-cols-[6.25rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl bg-field px-3.5 py-2.5 text-[0.8125rem]">
        <dt className="font-bold text-muted-foreground">Email</dt>
        <dd className="m-0 font-bold break-words">{details.email}</dd>
        <dd className="col-span-2 m-0 text-xs text-muted-foreground">
          This is the client&apos;s sign-in. Only they can change it.
        </dd>
      </dl>
      <div className="grid grid-cols-2 gap-3">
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
          label="Date of birth"
          type="date"
          max={latestBirthDate()}
          autoComplete="off"
          error={errors.dateOfBirth?.message}
          {...register('dateOfBirth')}
        />
        <SelectField label="Sex" {...register('sex')} />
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
          hint="Indian mobile, 10 digits."
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>
      <fieldset className="m-0 space-y-3 border-0 p-0">
        <legend className="p-0 text-sm font-bold">Address</legend>
        <p className="-mt-1 text-xs text-muted-foreground">
          Fill line 1, city, state and PIN code together, or leave the address as it is.
        </p>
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
          <TextField label="City" autoComplete="off" error={errors.city?.message} {...register('city')} />
          <TextField label="State" autoComplete="off" error={errors.state?.message} {...register('state')} />
        </div>
        <TextField
          label="PIN code"
          inputMode="numeric"
          autoComplete="off"
          error={errors.pinCode?.message}
          {...register('pinCode')}
        />
      </fieldset>
      <FormFooter busy={isSubmitting} changed={changed} onClose={onClose} />
    </form>
  )
}

function TargetsForm({
  clientId,
  details,
  onClose,
}: {
  clientId: string
  details: ClientProfileDetails
  onClose: () => void
}) {
  const saved = targetsDefaults(details)
  const { failure, save } = useSaver(clientId, onClose)
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TargetsValues>({ resolver: zodResolver(targetsSchema), defaultValues: saved })
  const patch = targetsPatch({ ...saved, ...useWatch({ control }) }, saved)
  const changed = Object.keys(patch).length > 0
  const field = (key: keyof TargetsValues, label: string, mode: 'numeric' | 'decimal' = 'numeric') => (
    <TextField
      label={label}
      inputMode={mode}
      autoComplete="off"
      error={errors[key]?.message}
      {...register(key)}
    />
  )
  return (
    <form
      onSubmit={(e) => void handleSubmit(() => save(patch))(e)}
      noValidate
      className="flex min-h-full flex-col gap-4"
    >
      <Failure text={failure} />
      <p className="m-0 text-xs text-muted-foreground">
        Daily unless it says otherwise. A new value counts from today. Their current weight,{' '}
        {details.currentWeightKg === null ? 'not logged yet' : `${details.currentWeightKg} kg`}, comes from
        their own weigh-ins.
      </p>
      <div className="grid grid-cols-2 gap-3">
        {field('calories', 'Calories (kcal)')}
        {field('protein', 'Protein (g)')}
        {field('carbs', 'Carbs (g)')}
        {field('fat', 'Fat (g)')}
        {field('fibre', 'Fibre (g)')}
        {field('water', 'Water (ml)')}
        {field('steps', 'Steps')}
        {field('weeklyWorkouts', 'Workouts a week')}
        {field('bodyWeightKg', 'Goal weight (kg)', 'decimal')}
      </div>
      <FormFooter busy={isSubmitting} changed={changed} onClose={onClose} />
    </form>
  )
}

export function ClientDetailsDrawer({
  clientId,
  clientName,
  section,
  onClose,
}: {
  clientId: string
  clientName: string
  section: DetailsSection | null
  onClose: () => void
}) {
  const query = useClientProfileDetails(clientId)
  const title = section === 'targets' ? 'Edit daily targets' : 'Edit personal details'
  return (
    <Sheet open={section !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <div className="flex flex-col gap-2 border-b border-border px-[1.375rem] py-[1.125rem]">
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon" aria-label="Close" onClick={onClose}>
              <X aria-hidden="true" />
            </Button>
            <span className="flex-1 text-[0.8125rem] font-bold text-muted-foreground">
              {clientName} · Profile
            </span>
          </div>
          <SheetTitle className="m-0 text-[1.75rem] leading-8 font-extrabold tracking-tight">
            {title}
          </SheetTitle>
          <SheetDescription className="sr-only">Change the saved details and press Save.</SheetDescription>
        </div>
        <div className="flex flex-1 flex-col px-[1.375rem] py-4">
          {query.data && section === 'personal' ? (
            <PersonalForm
              clientId={clientId}
              name={clientName}
              details={query.data.details}
              onClose={onClose}
            />
          ) : null}
          {query.data && section === 'targets' ? (
            <TargetsForm clientId={clientId} details={query.data.details} onClose={onClose} />
          ) : null}
          {!query.data && section !== null ? (
            <p className="text-sm text-muted-foreground">Loading the saved details…</p>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
