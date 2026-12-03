import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronLeft, Eye, Plus, Trash2 } from 'lucide-react'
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
import { ErrorState, LoadingState } from '@/components/page-states'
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
  notesFilled,
  PLAN_WEEKDAYS,
  planProgress,
  planRange,
  prioritiesText,
  STATUS_LABEL,
  WEEKDAY_NAMES,
} from './plan-helpers'
import { emptyPlan, planSchema, toPlanInput, valuesOf, type PlanValues } from './plan-schema'
import { usePlans } from './plans-context'

// The plan drawer (boards "02e · Plans" and "02f · Add plan", D08.1, CW-D-47): "Add plan" in the sidebar's ACTIONS
// opens it over the client's calendar: the list of the client's plans when they have any (02e), else the Add plan
// form (02f) (Dashboard owner, 3 Dec 2026). The plan pill of a week opens that plan in the same form. Plans are for
// coaches only: the client never sees them. Delete, from the list or from a plan's form, asks first.

const labelClass = 'text-[0.6875rem] font-extrabold uppercase tracking-wider text-muted-foreground'
function DeletePlanDialog({ plan, onClose, onDeleted }: { plan: Plan; onClose: () => void; onDeleted: () => void }) {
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
                if (done) {
                  onClose()
                  onDeleted()
                }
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
      {deleting && plan ? <DeletePlanDialog plan={plan} onClose={() => setDeleting(false)} onDeleted={close} /> : null}
    </form>
  )
}

const STATUS_PILL: Record<Plan['status'], string> = {
  current: 'bg-success-soft text-success',
  upcoming: 'bg-accent text-accent-text',
  completed: 'bg-field text-muted-foreground',
}

/** One plan in the list (board 02e): dates, status, length and progress, priorities, daily plan; open and delete. */
function PlanCard({ plan, today, onDelete }: { plan: Plan; today: string; onDelete: () => void }) {
  const { openForm } = usePlans()
  const range = planRange(plan)
  const filled = notesFilled(plan)
  return (
    <li
      className={cn(
        'flex flex-col gap-2 rounded-2xl bg-background p-3.5',
        plan.status === 'current' ? 'border-[1.5px] border-primary' : 'border border-border',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[0.9375rem]">{range}</b>
        <span className={cn('inline-flex h-6 items-center rounded-full px-2.5 text-xs font-bold', STATUS_PILL[plan.status])}>
          {STATUS_LABEL[plan.status]}
        </span>
        <span className="ml-auto flex gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="rounded-xl text-muted-foreground"
            aria-label={`Open plan ${range}`}
            onClick={() => openForm(plan)}
          >
            <Eye aria-hidden="true" className="size-[1.125rem]" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-xl text-muted-foreground"
            aria-label={`Delete plan ${range}`}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" className="size-[1.0625rem]" />
          </Button>
        </span>
      </div>
      <span className="text-xs font-bold text-muted-foreground">
        {daysText(plan.days)} · {planProgress(plan, today)}
      </span>
      <div>
        <p className={labelClass}>Priorities</p>
        <p className={cn('mt-0.5 text-[0.8125rem] leading-[1.1875rem]', plan.priorities.length === 0 && 'text-muted-foreground')}>
          {plan.priorities.length > 0 ? prioritiesText(plan.priorities) : 'No priorities added'}
        </p>
      </div>
      <div>
        <p className={labelClass}>Daily plan</p>
        <p className={cn('mt-0.5 text-[0.8125rem] leading-[1.1875rem]', filled === 0 && 'text-muted-foreground')}>
          {filled > 0 ? `${filled} of 7 days filled` : 'Not added'}
        </p>
      </div>
    </li>
  )
}

/** The client's plans (board 02e): Add plan, then a card for each plan, the latest start first. */
function PlansList() {
  const { plans, today, loaded, loadFailed, retry, openForm } = usePlans()
  const [deleting, setDeleting] = useState<Plan | null>(null)
  const sorted = useMemo(() => [...plans].sort((a, b) => b.startDate.localeCompare(a.startDate)), [plans])
  return (
    <div className="mt-4 flex flex-col gap-3.5">
      <Button
        className="h-11 self-start rounded-[0.875rem] px-[1.125rem] text-sm font-extrabold"
        onClick={() => openForm(null)}
      >
        <Plus aria-hidden="true" className="size-4" strokeWidth={2.4} /> Add plan
      </Button>
      {loadFailed ? (
        <div className="space-y-3">
          <ErrorState title="We could not load the plans">Check your connection, then try again.</ErrorState>
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : !loaded || today === null ? (
        <LoadingState label="Loading plans" />
      ) : sorted.length === 0 ? (
        <div className="flex flex-col gap-1 rounded-2xl border border-dashed border-border bg-background p-3.5">
          <b className="text-sm">No plans yet</b>
          <p className="text-[0.8125rem] text-muted-foreground">
            Add a plan to set priorities for the next few weeks. It shows on the calendar as an orange line under each
            day it covers.
          </p>
        </div>
      ) : (
        <ul aria-label="Plans" className="flex flex-col gap-3.5">
          {sorted.map((p) => (
            <PlanCard key={p.id} plan={p} today={today} onDelete={() => setDeleting(p)} />
          ))}
        </ul>
      )}
      {/* deleting from the list keeps the list open; the last one leaves "No plans yet" */}
      {deleting ? (
        <DeletePlanDialog plan={deleting} onClose={() => setDeleting(null)} onDeleted={() => undefined} />
      ) : null}
    </div>
  )
}

export function PlansDrawerView({ clientId }: { clientId: string }) {
  const { drawer, plans, close, openList } = usePlans()
  const client = useClient(clientId)
  const clientName = client.data?.client.name ?? 'The client'
  const isList = drawer?.view === 'list'
  const formPlan = drawer?.view === 'form' ? drawer.plan : null
  // the form goes back to the list when the client has plans (board 02e's "‹ Back to plans")
  const canGoBack = drawer?.view === 'form' && plans.length > 0
  return (
    <Sheet open={drawer !== null} onOpenChange={(open) => !open && close()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-5 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <SheetHeader className="flex-row items-start gap-2.5 p-0 pr-8">
          {canGoBack ? (
            <Button variant="outline" size="icon" className="shrink-0 rounded-xl" aria-label="Back to plans" onClick={openList}>
              <ChevronLeft aria-hidden="true" className="size-[1.125rem]" />
            </Button>
          ) : null}
          <div className="grid flex-1 gap-1.5">
            <SheetTitle>{isList ? 'Plans' : formPlan ? 'Edit plan' : 'Add plan'}</SheetTitle>
            <SheetDescription>
              {isList
                ? `${clientName} · priorities for a stretch of days`
                : `${clientName} · set the dates and what this stretch should focus on. Only coaches see plans.`}
            </SheetDescription>
          </div>
        </SheetHeader>
        {drawer?.view === 'list' ? <PlansList /> : null}
        {drawer?.view === 'form' ? <PlanForm key={drawer.plan?.id ?? 'new'} plan={drawer.plan} /> : null}
      </SheetContent>
    </Sheet>
  )
}
