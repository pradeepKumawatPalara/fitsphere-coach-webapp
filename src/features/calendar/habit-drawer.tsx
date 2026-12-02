import { zodResolver } from '@hookform/resolvers/zod'
import { useId, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { dayName } from './calendar-weeks'
import { clockText, targetText, weekdayWord } from './habit-blocks'
import {
  emptyHabit,
  habitSchema,
  QUICK_PICKS,
  REPEATS,
  toHabitInput,
  UNITS,
  valuesOf,
  type HabitValues,
} from './habit-schema'
import { useHabits, type HabitTarget } from './habits-context'

// The "Assign habit" drawer (board "02g · Habit · 2", D08.2, CW-D-42): the shell of the workout drawer with the habit
// form inside. It opens from "Habit" in the add menu of an empty day, and from "Edit habit" on a habit card. The
// quick picks fill in a starting point. Reminder days are not here: the database has the repeat rule only (the board
// shows day toggles; open point in CW-ADR-042).

const selectClass =
  'h-9 w-full rounded-md border border-input bg-transparent px-2.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm'
const labelClass = 'text-[0.6875rem] font-extrabold uppercase tracking-wider text-muted-foreground'

function Field({
  label,
  error,
  children,
  htmlFor,
}: {
  label: string
  error?: string | undefined
  children: React.ReactNode
  htmlFor: string
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className={labelClass}>
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-bold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function HabitForm({ target }: { target: HabitTarget }) {
  const { save, closeHabit } = useHabits()
  const id = useId()
  const initial = useMemo(
    () => (target.kind === 'new' ? emptyHabit(target.day) : valuesOf(target.habit)),
    [target],
  )
  const [saving, setSaving] = useState(false)
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<HabitValues>({ resolver: zodResolver(habitSchema), defaultValues: initial })
  const values = useWatch({ control }) as HabitValues
  const repeats = values.repeatRule !== 'none'
  // a habit read from the server may use a unit this list does not know
  const units = (UNITS as readonly string[]).includes(values.unit) ? [...UNITS] : [values.unit, ...UNITS]

  async function submit(v: HabitValues) {
    setSaving(true)
    await save(target, toHabitInput(v))
    setSaving(false)
  }

  const valid = habitSchema.safeParse(values)
  const summary = (() => {
    if (!valid.success) return null
    const input = toHabitInput(valid.data)
    const when =
      input.repeatRule === 'none'
        ? `on ${dayName(input.startDate)}`
        : `${
            REPEATS.find((r) => r.value === input.repeatRule)
              ?.label.toLowerCase()
              .replace('the same day', weekdayWord(input.startDate)) ?? ''
          } from ${dayName(input.startDate)}${input.repeatWeeks ? ` for ${input.repeatWeeks} ${input.repeatWeeks === 1 ? 'week' : 'weeks'}` : ''}`
    return `${input.name}, ${targetText(input)}, ${when}.${input.reminderTime ? ` Reminder at ${clockText(input.reminderTime)}.` : ''}`
  })()

  return (
    <form onSubmit={(e) => void handleSubmit(submit)(e)} className="mt-4 grid gap-4" noValidate>
      {target.kind === 'new' ? (
        <div className="grid gap-1.5">
          <span className={labelClass}>Start from</span>
          <div className="flex flex-wrap gap-2">
            {QUICK_PICKS.map((p) => (
              <Button
                key={p.label}
                type="button"
                variant={values.name === p.values.name ? 'default' : 'outline'}
                size="sm"
                className="rounded-full"
                aria-pressed={values.name === p.values.name}
                onClick={() => {
                  for (const [k, v] of Object.entries(p.values))
                    setValue(k as keyof HabitValues, v, { shouldValidate: true })
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <Field label="Habit name" htmlFor={`${id}-name`} error={errors.name?.message}>
        <Input id={`${id}-name`} aria-invalid={!!errors.name} {...register('name')} />
      </Field>
      <Field label="Note for the client" htmlFor={`${id}-note`} error={errors.note?.message}>
        <Input
          id={`${id}-note`}
          placeholder="For example: sip through the day"
          aria-invalid={!!errors.note}
          {...register('note')}
        />
      </Field>

      <div className="grid grid-cols-3 gap-2.5">
        <Field label="Target" htmlFor={`${id}-target`} error={errors.targetValue?.message}>
          <Input
            id={`${id}-target`}
            inputMode="decimal"
            aria-invalid={!!errors.targetValue}
            {...register('targetValue')}
          />
        </Field>
        <Field label="Unit" htmlFor={`${id}-unit`} error={errors.unit?.message}>
          <select id={`${id}-unit`} className={selectClass} {...register('unit')}>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Range ±" htmlFor={`${id}-range`} error={errors.tolerance?.message}>
          <Input
            id={`${id}-range`}
            inputMode="decimal"
            aria-invalid={!!errors.tolerance}
            {...register('tolerance')}
          />
        </Field>
      </div>
      {valid.success ? (
        <p className="-mt-2 text-xs font-bold text-muted-foreground">
          Counts as met between{' '}
          {Math.max(0, Number(valid.data.targetValue) - Number(valid.data.tolerance || 0))} and{' '}
          {Number(valid.data.targetValue) + Number(valid.data.tolerance || 0)} {valid.data.unit}
        </p>
      ) : null}

      <Field label="First day" htmlFor={`${id}-start`} error={errors.startDate?.message}>
        <Input id={`${id}-start`} type="date" aria-invalid={!!errors.startDate} {...register('startDate')} />
      </Field>

      <fieldset className="grid gap-1.5">
        <legend className={cn(labelClass, 'mb-1.5')}>Repeat</legend>
        <div className="rounded-xl border border-border p-1" role="radiogroup" aria-label="Repeat">
          {REPEATS.map((r) => (
            <label
              key={r.value}
              className="flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm has-[:checked]:bg-field has-[:checked]:font-extrabold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
            >
              <input
                type="radio"
                value={r.value}
                className="size-4 accent-primary"
                {...register('repeatRule')}
              />
              {r.value === 'weekly'
                ? `Weekly on ${weekdayWord(values.startDate || initial.startDate)}`
                : r.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Weeks" htmlFor={`${id}-weeks`} error={errors.repeatWeeks?.message}>
          <Input
            id={`${id}-weeks`}
            inputMode="numeric"
            disabled={!repeats}
            placeholder={repeats ? 'No end' : ''}
            aria-invalid={!!errors.repeatWeeks}
            {...register('repeatWeeks')}
          />
        </Field>
        <Field
          label="Remind the client to log at"
          htmlFor={`${id}-time`}
          error={errors.reminderTime?.message}
        >
          <Input
            id={`${id}-time`}
            type="time"
            aria-invalid={!!errors.reminderTime}
            {...register('reminderTime')}
          />
        </Field>
      </div>

      {summary ? (
        <div className="rounded-2xl bg-accent px-3.5 py-3">
          <p className={cn(labelClass, 'text-accent-text')}>What the client gets</p>
          <p className="mt-1 text-sm font-semibold">{summary}</p>
        </div>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={closeHabit}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : target.kind === 'new' ? 'Assign habit' : 'Save habit'}
        </Button>
      </div>
    </form>
  )
}

export function HabitDrawer() {
  const { drawer: target, closeHabit } = useHabits()
  const day = target ? (target.kind === 'new' ? target.day : target.habit.startDate) : null
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && closeHabit()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-5 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>{target?.kind === 'edit' ? `Edit ${target.habit.name}` : 'Assign habit'}</SheetTitle>
          <SheetDescription>
            {day
              ? `${target?.kind === 'edit' ? 'Starts' : 'Starts on'} ${dayName(day)}. It shows on the calendar like a workout, and the client gets it in the FitSphere app with a reminder.`
              : ''}
          </SheetDescription>
        </SheetHeader>
        {target ? (
          <HabitForm key={target.kind === 'new' ? `new-${target.day}` : target.habit.id} target={target} />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
