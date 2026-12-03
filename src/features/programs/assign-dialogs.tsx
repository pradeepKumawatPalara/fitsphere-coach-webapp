import { useId, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'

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
import { Label } from '@/components/ui/label'
import { useCoaches } from '@/features/app/queries'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { coachName } from '@/features/coaches/coach-utils'
import { initials } from '@/lib/initials'
import type { ProgramAssignableClient, ProgramDetail } from '@/lib/api'
import { cn } from '@/lib/utils'
import { programFailureText } from './program-errors'
import { useAssignable, useAssignProgram, useProgramClients, useRemoveFromProgram } from './program-queries'

// Board "04b · B Assign program" and "D Clients on this program" (Programs slice P4, spec section 7, CW-ADR-038).
// Assigning publishes the workouts at once; Replace (default) or Keep both decides what happens to workouts already
// planned in that period; done workouts are never touched.

const selectClass =
  'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
const todayIso = () => new Date().toISOString().slice(0, 10)
const prettyDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })

function Avatar({ name }: { name: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 flex-none items-center justify-center rounded-full bg-field text-[0.6875rem] font-extrabold"
    >
      {initials(name)}
    </span>
  )
}

export function AssignDialog({
  program,
  isHead,
  open,
  onOpenChange,
}: {
  program: ProgramDetail
  isHead: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* one column that may shrink (minmax(0,1fr)): long text wraps or truncates instead of widening the dialog */}
      <DialogContent className="max-h-[calc(100vh-2rem)] grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto sm:max-w-[52rem]">
        {open ? <AssignBody program={program} isHead={isHead} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function AssignBody({
  program,
  isHead,
  onClose,
}: {
  program: ProgramDetail
  isHead: boolean
  onClose: () => void
}) {
  const standard = program.type === 'standard'
  const [startDate, setStartDate] = useState(todayIso)
  const [week, setWeek] = useState(1)
  const [day, setDay] = useState(1)
  const [coach, setCoach] = useState('')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Map<string, ProgramAssignableClient>>(new Map())
  const [onConflict, setOnConflict] = useState<'replace' | 'keep'>('replace')
  const [failure, setFailure] = useState<string | null>(null)
  const debounced = useDebouncedValue(search)
  const coaches = useCoaches({ enabled: isHead })
  const list = useAssignable(program.id, { q: debounced, coach: coach || null, from: startDate }, true)
  const assign = useAssignProgram(program.id)
  const ids = { start: useId(), week: useId(), day: useId(), coach: useId(), search: useId() }

  const selected = useMemo(() => [...picked.values()], [picked])
  const conflicts = selected.filter((c) => c.plannedAfter > 0)
  const toggle = (c: ProgramAssignableClient, on: boolean) =>
    setPicked((m) => {
      const next = new Map(m)
      if (on) next.set(c.userId, c)
      else next.delete(c.userId)
      return next
    })
  const note = (c: ProgramAssignableClient) =>
    c.currentProgram ? `On ${c.currentProgram}` : c.plannedAfter > 0 ? 'Has workouts' : 'No program'

  async function submit() {
    setFailure(null)
    try {
      const r = await assign.mutateAsync({
        clientIds: selected.map((c) => c.userId),
        startDate,
        ...(standard ? { startFromDay: (week - 1) * 7 + day } : {}),
        onConflict,
      })
      toast.success(
        r.assigned === 1
          ? `${program.name} assigned to 1 client`
          : `${program.name} assigned to ${r.assigned} clients`,
      )
      onClose()
    } catch (error) {
      setFailure(programFailureText(error, 'We could not assign the program. Try again.'))
    }
  }

  return (
    <>
      <DialogHeader className="min-w-0 pr-8">
        <DialogTitle className="break-words">Assign {program.name}</DialogTitle>
        <DialogDescription>
          {standard
            ? "Each client's Day 1 lands on the start date."
            : 'Clients get every program date from the start date on.'}{' '}
          Their workouts show in the FitSphere app straight away.
        </DialogDescription>
      </DialogHeader>
      <div
        className={cn(
          'grid min-w-0 gap-3',
          standard ? 'grid-cols-[repeat(3,minmax(0,1fr))]' : 'grid-cols-[minmax(0,1fr)]',
        )}
      >
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={ids.start}>Start date</Label>
          <Input
            id={ids.start}
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        {standard ? (
          <>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={ids.week}>Start from week</Label>
              <select
                id={ids.week}
                className={selectClass}
                value={week}
                onChange={(e) => setWeek(Number(e.target.value))}
              >
                {program.weekList.map((w) => (
                  <option key={w.weekNo} value={w.weekNo}>
                    Week {w.weekNo}
                    {w.name ? ` · ${w.name}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={ids.day}>Start from day</Label>
              <select
                id={ids.day}
                className={selectClass}
                value={day}
                onChange={(e) => setDay(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    Day {d}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : null}
      </div>

      {/* Two panels of the same height: the clients to pick from and the ones picked. Each list scrolls inside its
          panel, every name and note truncates, so a long name or program can never run into the other panel. */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4">
        <section aria-label="Clients" className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border p-3.5">
          {isHead ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={ids.coach}>Coach</Label>
              <select
                id={ids.coach}
                className={selectClass}
                value={coach}
                onChange={(e) => setCoach(e.target.value)}
              >
                <option value="">All coaches</option>
                {(coaches.data?.coaches ?? [])
                  .filter((c) => c.status === 'active')
                  .map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {coachName(c)}
                    </option>
                  ))}
              </select>
            </div>
          ) : null}
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={ids.search}>Find clients</Label>
            <Input
              id={ids.search}
              placeholder="Search by name or tag"
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {/* a div group, not a fieldset: a fieldset never shrinks below its content, which pushed long rows
              under the Selected panel */}
          <div role="group" aria-label="Clients to assign" className="-mx-1 h-[16rem] min-w-0 overflow-y-auto px-1">
            {list.isPending ? <p className="py-2 text-sm text-muted-foreground">Loading clients…</p> : null}
            {list.isError ? (
              <p role="alert" className="py-2 text-sm font-semibold text-destructive">
                We could not load your clients.
              </p>
            ) : null}
            {list.data && list.data.clients.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">No clients match.</p>
            ) : null}
            {(list.data?.clients ?? []).map((c) => (
              <label
                key={c.userId}
                className="flex min-w-0 cursor-pointer items-center gap-2.5 border-t border-border py-2 text-sm first:border-t-0"
              >
                <input
                  type="checkbox"
                  checked={picked.has(c.userId)}
                  onChange={(e) => toggle(c, e.target.checked)}
                  className="size-[1.125rem] flex-none accent-primary"
                />
                <Avatar name={c.name} />
                <span className="min-w-0 flex-1">
                  <b className="block truncate" title={c.name ?? undefined}>
                    {c.name ?? 'Unnamed client'}
                  </b>
                  <span
                    className={cn(
                      'block truncate text-xs',
                      c.currentProgram || c.plannedAfter > 0 ? 'font-semibold text-accent-text' : 'text-muted-foreground',
                    )}
                    title={note(c)}
                  >
                    {note(c)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section aria-label="Selected clients" className="flex min-w-0 flex-col gap-2.5 rounded-2xl bg-field/60 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.6875rem] font-extrabold tracking-wider text-muted-foreground uppercase">
              Selected · {selected.length}
            </p>
            {selected.length > 0 ? (
              <button
                type="button"
                className="rounded-md text-xs font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => setPicked(new Map())}
              >
                Clear all
              </button>
            ) : null}
          </div>
          {/* fills the panel's height without setting it: the list scrolls inside, the clients panel sets the row */}
          <div className="relative min-h-[10rem] flex-1">
            <div className="absolute inset-0 overflow-y-auto">
              {selected.length === 0 ? (
                <p className="text-sm text-muted-foreground">Tick the clients to give this program to.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {selected.map((c) => (
                    <li key={c.userId} className="flex min-w-0 items-center gap-2 rounded-xl bg-card p-2">
                      <Avatar name={c.name} />
                      <b className="min-w-0 flex-1 truncate text-sm" title={c.name ?? undefined}>
                        {c.name ?? 'Unnamed client'}
                      </b>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="flex-none"
                        aria-label={`Remove ${c.name ?? 'client'} from the selection`}
                        onClick={() => toggle(c, false)}
                      >
                        <X aria-hidden="true" className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Workouts already planned: a full-width choice under the panels, so its words have room to wrap. */}
      {conflicts.length > 0 ? (
        <fieldset className="m-0 min-w-0 rounded-2xl border border-primary/40 bg-accent/60 p-3.5">
          <legend className="sr-only">Workouts already planned after {prettyDate(startDate)}</legend>
          <p className="text-sm font-bold break-words">
            {conflicts.length === 1
              ? `${conflicts[0]?.name ?? 'A client'} has`
              : `${conflicts.length} clients have`}{' '}
            workouts after {prettyDate(startDate)}.
          </p>
          {conflicts.length > 1 ? (
            <p className="mt-0.5 text-xs break-words text-muted-foreground">
              {conflicts.map((c) => c.name ?? 'Unnamed client').join(', ')}
            </p>
          ) : null}
          <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="radio"
                name="on-conflict"
                checked={onConflict === 'replace'}
                onChange={() => setOnConflict('replace')}
                className="size-4 flex-none accent-primary"
              />
              Replace them (done workouts stay)
            </label>
            <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="radio"
                name="on-conflict"
                checked={onConflict === 'keep'}
                onChange={() => setOnConflict('keep')}
                className="size-4 flex-none accent-primary"
              />
              Keep both
            </label>
          </div>
        </fieldset>
      ) : null}

      {failure ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold break-words text-destructive"
        >
          {failure}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="action"
          disabled={selected.length === 0 || selected.length > 50 || startDate === '' || assign.isPending}
          onClick={() => void submit()}
        >
          {assign.isPending
            ? 'Assigning…'
            : selected.length === 1
              ? 'Assign to 1 client'
              : `Assign to ${selected.length} clients`}
        </Button>
      </DialogFooter>
    </>
  )
}

export function ProgramClientsDialog({
  program,
  open,
  onOpenChange,
}: {
  program: ProgramDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const clients = useProgramClients(program.id, open)
  const remove = useRemoveFromProgram(program.id)
  const [confirming, setConfirming] = useState<string | null>(null)
  const rows = clients.data?.clients ?? []

  async function doRemove(trainingId: string, name: string) {
    try {
      await remove.mutateAsync(trainingId)
      toast.success(`${name} removed from ${program.name}`)
      setConfirming(null)
    } catch (error) {
      toast.error(programFailureText(error, 'We could not remove the client. Try again.'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-[40rem]">
        <DialogHeader>
          <DialogTitle>Clients on this program · {clients.data ? rows.length : '…'}</DialogTitle>
          <DialogDescription>
            Removing keeps past workouts and deletes the ones still to come.
          </DialogDescription>
        </DialogHeader>
        {clients.isPending ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
        {clients.isError ? (
          <p role="alert" className="text-sm font-semibold text-destructive">
            We could not load the clients.
          </p>
        ) : null}
        {clients.data && rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No one is on this program yet.</p>
        ) : null}
        <ul className="flex flex-col">
          {rows.map((c) => {
            const name = c.name ?? 'Unnamed client'
            return (
              <li
                key={c.trainingId}
                className="flex flex-wrap items-center gap-2.5 border-t border-border py-2.5 first:border-t-0"
              >
                <Avatar name={c.name} />
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-sm">{name}</b>
                  <p className="text-xs text-muted-foreground">
                    Started {prettyDate(c.startDate)}
                    {c.week && c.ofWeeks ? ` · week ${c.week} of ${c.ofWeeks}` : ''}
                  </p>
                </div>
                {c.progress !== null ? (
                  <div className="flex items-center gap-2">
                    <div aria-hidden="true" className="h-2 w-28 rounded-full bg-track">
                      <div className="h-2 rounded-full bg-primary" style={{ width: `${c.progress}%` }} />
                    </div>
                    <span className="w-10 text-right text-xs font-extrabold">
                      {c.progress}% <span className="sr-only">through</span>
                    </span>
                  </div>
                ) : null}
                {confirming === c.trainingId ? (
                  <span className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() => void doRemove(c.trainingId, name)}
                    >
                      Remove {name}?
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Remove ${name}`}
                    onClick={() => setConfirming(c.trainingId)}
                  >
                    Remove
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button variant="action" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
