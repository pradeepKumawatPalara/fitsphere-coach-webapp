import { useQueryClient } from '@tanstack/react-query'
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
import { useApi } from '@/features/auth/auth-context'
import { downloadText } from '@/features/clients/export-csv'
import type { CalendarActivity, HabitsRange } from '@/lib/api'
import { fetchCalendarRange } from './calendar-data'
import { addDays, dayDiff, type Day } from './calendar-weeks'
import { blocksFor, type HabitCell } from './habit-blocks'
import { calendarCsv, rangeProblem } from './export-calendar'

// The toolbar's Export (board "02a · Client calendar | 2"): pick the days, get a CSV with fixed columns. The calendar
// API answers for at most 120 days, so a long range is read in pieces; each piece is the same query the calendar
// uses (['calendar', clientId, from, to]), so what is already loaded is not fetched again.

const CHUNK_DAYS = 120

export function ExportCalendarDialog({
  clientId,
  clientName,
  today,
  initialFrom,
  initialTo,
  onClose,
}: {
  clientId: string
  clientName: string
  today: Day
  initialFrom: Day
  initialTo: Day
  onClose: () => void
}) {
  const api = useApi()
  const qc = useQueryClient()
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [busy, setBusy] = useState(false)
  const id = useId()
  const problem = rangeProblem(from, to)

  async function submit(event: React.SyntheticEvent) {
    event.preventDefault()
    if (problem) return
    setBusy(true)
    try {
      const pieces: { from: Day; to: Day }[] = []
      for (let start = from; start <= to; start = addDays(start, CHUNK_DAYS)) {
        const end = addDays(start, CHUNK_DAYS - 1)
        pieces.push({ from: start, to: end < to ? end : to })
      }
      const calendars = await Promise.all(
        pieces.map((p) =>
          qc.query({
            queryKey: ['calendar', clientId, p.from, p.to] as const,
            queryFn: () => fetchCalendarRange(api, clientId, p.from, p.to),
            staleTime: 30_000,
          }),
        ),
      )
      const blocks = blocksFor(from, Math.ceil((dayDiff(to, from) + 1) / 7))
      const ranges = await Promise.all(
        blocks.map((b) =>
          qc.query({
            queryKey: ['habits', clientId, b.from, b.to] as const,
            queryFn: () =>
              api.get<HabitsRange>(`/v1/coach/clients/${clientId}/habits?from=${b.from}&to=${b.to}`),
            staleTime: 30_000,
          }),
        ),
      )
      const seen = new Set<string>()
      const activities: CalendarActivity[] = []
      for (const c of calendars)
        for (const a of c.activities)
          if (!seen.has(a.id)) {
            seen.add(a.id)
            activities.push(a)
          }
      const habits: HabitCell[] = []
      for (const r of ranges)
        for (const entry of r.entries) {
          const habit = r.habits.find((h) => h.id === entry.habitId)
          if (habit) habits.push({ habit, entry })
        }
      const slug = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client'
      downloadText(`calendar-${slug}-${from}-to-${to}.csv`, calendarCsv({ activities, habits, from, to, today }))
      onClose()
    } catch {
      toast.error('We could not export the calendar. Nothing was downloaded. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Export calendar</DialogTitle>
            <DialogDescription>
              Download {clientName}&apos;s workouts, meals, targets, rest days and habits for the days you choose, as
              a CSV file.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-from`} className="text-sm font-medium">
                From
              </label>
              <Input
                id={`${id}-from`}
                type="date"
                required
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-to`} className="text-sm font-medium">
                To
              </label>
              <Input
                id={`${id}-to`}
                type="date"
                required
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          </div>
          {problem ? (
            <p role="alert" className="text-sm font-bold text-destructive">
              {problem}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || problem !== null}>
              {busy ? 'Exporting…' : 'Export CSV'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
