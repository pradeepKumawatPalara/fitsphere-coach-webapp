import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useApi } from '@/features/auth/auth-context'
import { useClient } from '@/features/clients/client-queries'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { programFailureText } from '@/features/programs/program-errors'
import { DEFAULT_PROGRAM_FILTERS, usePrograms, type AssignInput } from '@/features/programs/program-queries'
import type { ProgramCard } from '@/lib/api'
import { cn } from '@/lib/utils'

// "Program" in a day's add menu (task D06.3, boards "02d · Adding to an empty day" step "Program: starts a program from
// this day. Later workouts: replace or keep both" and "02b · G · Assign a program from the calendar"): pick one
// program and it starts on that day for this client. It uses the Programs assign API as it is (D09.1, CW-ADR-038,
// POST /v1/coach/programs/:id/assign) for one client: a standard program starts at its Day 1, a live one from that
// date on. The board's "Keep in sync" box is not shown: the API always keeps unedited future workouts in sync.

const longDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })

/** "6 weeks · Standard", "1 week · Standard", "Ongoing · Live". */
function programLine(p: Pick<ProgramCard, 'type' | 'weeks'>): string {
  if (p.type === 'live') return 'Ongoing · Live'
  if (p.weeks === null) return 'Standard'
  return `${p.weeks} ${p.weeks === 1 ? 'week' : 'weeks'} · Standard`
}

function Body({ clientId, day, onClose }: { clientId: string; day: string; onClose: () => void }) {
  const api = useApi()
  const qc = useQueryClient()
  const client = useClient(clientId)
  const ids = { search: useId(), list: useId() }
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search)
  const programs = usePrograms({ ...DEFAULT_PROGRAM_FILTERS, search: debounced })
  const [picked, setPicked] = useState<ProgramCard | null>(null)
  const [onConflict, setOnConflict] = useState<'replace' | 'keep'>('replace')
  const [failure, setFailure] = useState<string | null>(null)

  const assign = useMutation({
    mutationFn: ({ program, input }: { program: ProgramCard; input: AssignInput }) =>
      api.post<{ assigned: number }>(`/v1/coach/programs/${program.id}/assign`, input),
    onSuccess: (_, { program }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['calendar', clientId] }),
        qc.invalidateQueries({ queryKey: ['programs'] }),
        qc.invalidateQueries({ queryKey: ['program', program.id] }),
        qc.invalidateQueries({ queryKey: ['program-clients', program.id] }),
        qc.invalidateQueries({ queryKey: ['program-assignable', program.id] }),
      ]),
  })

  const name = client.data?.client.name ?? 'the client'
  const list = (programs.data?.pages ?? []).flatMap((p) => p.programs).filter((p) => !p.archived)

  async function submit() {
    if (!picked) return
    setFailure(null)
    try {
      await assign.mutateAsync({
        program: picked,
        input: {
          clientIds: [clientId],
          startDate: day,
          ...(picked.type === 'standard' ? { startFromDay: 1 } : {}),
          onConflict,
        },
      })
      toast.success(`${picked.name} starts ${longDay(day)}`)
      onClose()
    } catch (error) {
      setFailure(programFailureText(error, 'We could not start the program. Try again.'))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Assign program</DialogTitle>
        <DialogDescription>
          Starts {longDay(day)} on {name}&apos;s calendar. The workouts show in the FitSphere app straight
          away.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-1.5">
        <Label htmlFor={ids.search}>Program</Label>
        <Input
          id={ids.search}
          placeholder="Search programs"
          value={search}
          maxLength={80}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <fieldset className="m-0 flex max-h-[18rem] min-w-0 flex-col gap-1.5 overflow-y-auto border-0 p-0">
        <legend className="sr-only">Programs</legend>
        {programs.isPending ? (
          <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
            <span className="sr-only">Loading programs</span>
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : null}
        {programs.isError ? (
          <div role="alert" className="flex items-center gap-2 text-sm font-semibold text-destructive">
            We could not load the programs.
            <Button variant="outline" size="sm" onClick={() => void programs.refetch()}>
              Retry
            </Button>
          </div>
        ) : null}
        {programs.data && list.length === 0 ? (
          <p className="m-0 py-2 text-sm text-muted-foreground">
            {debounced
              ? `No programs match “${debounced}”.`
              : 'No programs yet. Build one on the Programs page.'}
          </p>
        ) : null}
        {list.map((p) => (
          <label
            key={p.id}
            className={cn(
              'flex cursor-pointer items-center gap-2.5 rounded-xl border p-2.5',
              picked?.id === p.id ? 'border-primary bg-accent' : 'border-border',
            )}
          >
            <input
              type="radio"
              name={ids.list}
              checked={picked?.id === p.id}
              onChange={() => setPicked(p)}
              className="size-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-sm">{p.name}</b>
              <span className="text-xs text-muted-foreground">{programLine(p)}</span>
            </span>
          </label>
        ))}
        {programs.hasNextPage ? (
          <Button
            variant="outline"
            size="sm"
            className="self-center"
            disabled={programs.isFetchingNextPage}
            onClick={() => void programs.fetchNextPage()}
          >
            {programs.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </Button>
        ) : null}
      </fieldset>

      <fieldset className="m-0 space-y-1.5 border-0 p-0">
        <legend className="mb-1 text-sm font-semibold">Workouts already planned after {longDay(day)}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="program-on-conflict"
            checked={onConflict === 'replace'}
            onChange={() => setOnConflict('replace')}
            className="accent-primary"
          />
          Replace them (done workouts stay)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name="program-on-conflict"
            checked={onConflict === 'keep'}
            onChange={() => setOnConflict('keep')}
            className="accent-primary"
          />
          Keep both
        </label>
      </fieldset>

      {failure ? (
        <p
          role="alert"
          className="m-0 rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
        >
          {failure}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="action" disabled={!picked || assign.isPending} onClick={() => void submit()}>
          {assign.isPending ? 'Assigning…' : 'Assign'}
        </Button>
      </DialogFooter>
    </>
  )
}

export function ProgramStartDialog({
  clientId,
  day,
  onClose,
}: {
  clientId: string
  day: string
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-[32rem]">
        <Body clientId={clientId} day={day} onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}
