import { zodResolver } from '@hookform/resolvers/zod'
import { Trash2 } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useClient } from '@/features/clients/client-queries'
import type { Plan } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  daysText,
  endOf,
  lengthFor,
  longDate,
  MAX_PLAN_DAYS,
  MAX_PLAN_WEEKS,
  PLAN_WEEKDAYS,
  planRange,
  WEEKDAY_NAMES,
} from './plan-helpers'
import { emptyPlan, planSchema, toPlanInput, valuesOf, type PlanValues } from './plan-schema'
import { usePlans } from './plans-context'

// The plan drawer (board "02f · Add plan", D08.1, CW-D-47): "Add plan" in the sidebar's ACTIONS opens it over the
// client's calendar, and the plan pill of a week opens that plan in the same form. Plans are for coaches only: the
// client never sees them. Delete (only when changing a plan) asks first.

const labelClass = 'text-[0.6875rem] font-extrabold uppercase tracking-wider text-muted-foreground'
function DeletePlanDialog({ plan, onClose }: { plan: Plan; onClose: () => void }) {
  const { remove } = usePlans()
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete plan {planRange(plan)}?</DialogTitle>
          <DialogDescription>
            This takes the plan, its priorities and its daily notes off the calendar. The client is not
            affected: they never see plans.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void remove(plan).then((done) => {
                setBusy(false)
                if (done) onClose()
              })
            }}
          >
            {busy ? 'Deleting…' : 'Delete plan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PlanForm({ plan }: { plan: Plan | null }) {
  const { today, plans, save, close } = usePlans()
  const id = useId()
  const initial = useMemo(
    () => (plan ? valuesOf(plan) : emptyPlan(today ?? new Date().toISOString().slice(0, 10))),
    [plan, today],
  )
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [switched, setSwitched] = useState(false)
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<PlanValues>({ resolver: zodResolver(planSchema), defaultValues: initial })
  const v = useWatch({ control }) as PlanValues
  const weeks = v.lengthUnit === 'weeks'
  const count = /^[0-9]+$/.test(v.lengthValue) ? Number(v.lengthValue) : NaN
  const max = weeks ? MAX_PLAN_WEEKS : MAX_PLAN_DAYS
  const valid = Number.isInteger(count) && count >= 1 && count <= max && v.startDate !== ''
  const end = valid ? endOf(v.startDate, count, v.lengthUnit) : ''
  const totalDays = valid ? (weeks ? count * 7 : count) : 0

  const lengthHelp = `${switched && !weeks ? "That end date isn't a whole number of weeks, so length is shown in days. " : ''}${
    valid
      ? weeks
        ? `${count} ${count === 1 ? 'week' : 'weeks'} = ${totalDays} days, counting the start day. Ends ${longDate(end)}.`
        : `${daysText(count)}, counting the start day. Ends ${longDate(end)}.`
      : weeks
        ? 'Count in whole weeks: 1 week = 7 days, counting the start day.'
        : 'Counts the start day: a 28-day plan from 25 Nov ends on 22 Dec. Or pick an end date and the length fills in.'
  }`

  function changeEnd(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || v.startDate === '') return
    const length = lengthFor(v.startDate, value, v.lengthUnit)
    if (!length) {
      setError('lengthValue', {
        message:
          value < v.startDate
            ? 'End date must be on or after the start date.'
            : `A plan can run for up to ${MAX_PLAN_DAYS} days. Pick an earlier end date.`,
      })
      return
    }
    clearErrors('lengthValue')
    setSwitched(length.switched)
    setValue('lengthUnit', length.unit)
    setValue('lengthValue', String(length.value))
  }

  async function submit(values: PlanValues) {
    setFailure(null)
    const input = toPlanInput(values)
    // the board's own check, with the dates of the plan in the way; the API checks again
    const last = endOf(input.startDate, input.lengthValue, input.lengthUnit)
    const clash = plans.find((p) => p.id !== plan?.id && !(last < p.startDate || input.startDate > p.endDate))
    if (clash) {
      setFailure(
        `These dates overlap another plan (from ${clash.startDate.split('-').reverse().join('/')}). Change the start date or length.`,
      )
      return
    }
    setSaving(true)
    const result = await save(plan, input)
    setSaving(false)
    if (!result.ok) setFailure(result.message)
  }

  return (
    <form onSubmit={(e) => void handleSubmit(submit)(e)} className="mt-4 grid gap-4" noValidate>
      <div className="grid grid-cols-3 gap-2.5">
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-start`} className={labelClass}>
            Start date
          </label>
          <Input
            id={`${id}-start`}
            type="date"
            aria-invalid={!!errors.startDate}
            {...register('startDate', { onChange: () => setSwitched(false) })}
          />
          {errors.startDate ? (
            <p role="alert" className="text-xs font-bold text-destructive">
              {errors.startDate.message}
            </p>
          ) : null}
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-end`} className={labelClass}>
            End date
          </label>
          <Input
            id={`${id}-end`}
            type="date"
            min={v.startDate}
            value={end}
            aria-describedby={`${id}-len-help`}
            onChange={(e) => changeEnd(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <span className="flex items-center justify-between gap-2">
            <label htmlFor={`${id}-len`} className={labelClass}>
              Length *
            </label>
            <span
              role="group"
              aria-label="Count length in days or weeks"
              className="inline-flex rounded-md bg-field p-0.5"
            >
              {(['days', 'weeks'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  aria-pressed={v.lengthUnit === u}
                  onClick={() => {
                    setSwitched(false)
                    setValue('lengthUnit', u, { shouldValidate: v.lengthValue !== '' })
                  }}
                  className={cn(
                    'h-6 rounded px-2 text-xs font-extrabold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    v.lengthUnit === u ? 'bg-card shadow-xs' : 'text-muted-foreground',
                  )}
                >
                  {u === 'days' ? 'Days' : 'Weeks'}
                </button>
              ))}
            </span>
          </span>
          <Input
            id={`${id}-len`}
            type="number"
            min={1}
            max={max}
            inputMode="numeric"
            aria-label={`Length in ${v.lengthUnit}`}
            aria-describedby={`${id}-len-help`}
            aria-invalid={!!errors.lengthValue}
            placeholder={weeks ? 'e.g. 4' : 'e.g. 28'}
            {...register('lengthValue', { onChange: () => setSwitched(false) })}
          />
        </div>
      </div>
      <p id={`${id}-len-help`} className="m-0 text-xs text-muted-foreground">
        {lengthHelp}
      </p>
      {errors.lengthValue ? (
        <p role="alert" className="m-0 text-sm font-bold text-destructive">
          {errors.lengthValue.message}
        </p>
      ) : null}

      <div className="grid gap-1.5">
        <label htmlFor={`${id}-pri`} className={labelClass}>
          Plan priorities
        </label>
        <textarea
          id={`${id}-pri`}
          rows={4}
          placeholder="e.g. Single-arm push (horizontal to vertical), slow tempo on squats, more pulling than pushing"
          aria-invalid={!!errors.priorities}
          className="min-h-20 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
          {...register('priorities')}
        />
        <p className="m-0 text-xs text-muted-foreground">
          Separate priorities with commas. Each one shows as a tag on the calendar.
        </p>
        {errors.priorities ? (
          <p role="alert" className="text-xs font-bold text-destructive">
            {errors.priorities.message}
          </p>
        ) : null}
      </div>

      <section aria-labelledby={`${id}-daily`} className="grid gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${id}-daily`} className="m-0 flex items-center gap-2 text-[0.9375rem] font-extrabold">
            Daily plan
            <span className="rounded-full bg-field px-2 py-0.5 text-[0.6875rem] font-extrabold text-muted-foreground">
              Optional
            </span>
          </h3>
          <span className="text-xs font-bold text-muted-foreground">
            {PLAN_WEEKDAYS.filter((d) => (v[d] ?? '').trim() !== '').length} of 7 days filled
          </span>
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          What to focus on each day. It repeats every week of the plan and shows on the calendar for coaches
          only. Clients don&apos;t see it. Leave any day empty.
        </p>
        {PLAN_WEEKDAYS.map((d) => (
          <div key={d} className="grid gap-1.5">
            <label htmlFor={`${id}-${d}`} className="text-[0.8125rem] font-extrabold">
              {WEEKDAY_NAMES[d]}
            </label>
            <textarea
              id={`${id}-${d}`}
              rows={2}
              aria-invalid={!!errors[d]}
              placeholder={
                d === 'mon'
                  ? 'e.g. Tempo squats 3-1-1, mobility 10 min'
                  : d === 'tue'
                    ? 'e.g. Single-arm press, light pulls'
                    : d === 'wed'
                      ? 'e.g. Walk 8,000 steps, stretch hips'
                      : ''
              }
              className="min-h-14 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
              {...register(d)}
            />
            {errors[d] ? (
              <p role="alert" className="text-xs font-bold text-destructive">
                {errors[d]?.message}
              </p>
            ) : null}
          </div>
        ))}
      </section>

      {failure ? (
        <p
          role="alert"
          className="m-0 rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
        >
          {failure}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        {plan ? (
          <Button
            type="button"
            variant="outline"
            className="mr-auto text-destructive"
            onClick={() => setDeleting(true)}
          >
            <Trash2 aria-hidden="true" /> Delete plan
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={saving}>
          {saving ? 'Saving…' : plan ? 'Save changes' : 'Save plan'}
        </Button>
      </div>
      {deleting && plan ? <DeletePlanDialog plan={plan} onClose={() => setDeleting(false)} /> : null}
    </form>
  )
}

export function PlansDrawerView({ clientId }: { clientId: string }) {
  const { drawer, close } = usePlans()
  const client = useClient(clientId)
  const clientName = client.data?.client.name ?? 'The client'
  return (
    <Sheet open={drawer !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-5 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>{drawer?.plan ? 'Edit plan' : 'Add plan'}</SheetTitle>
          <SheetDescription>
            {clientName} · set the dates and what this stretch should focus on. Only coaches see plans.
          </SheetDescription>
        </SheetHeader>
        {drawer ? <PlanForm key={drawer.plan?.id ?? 'new'} plan={drawer.plan} /> : null}
      </SheetContent>
    </Sheet>
  )
}
