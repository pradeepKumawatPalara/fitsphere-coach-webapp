import { Copy } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCalendarActions } from './calendar-actions-context'
import { CalendarDay } from './calendar-day'
import { addDays, type Week } from './calendar-weeks'
import { PickDayDialog } from './pick-day-dialog'
import { usePlans } from './plans-context'

// One week of the calendar: the sticky week header (range, plan tag, progress) and its seven days.

const toneClass = {
  ok: 'bg-metric-touchpoints',
  warn: 'bg-primary',
  bad: 'bg-danger-text',
  now: 'bg-primary',
} as const

export function WeekSection({ week }: { week: Week }) {
  const { selecting, copyDays } = useCalendarActions()
  const { plans, openForm } = usePlans()
  const [copying, setCopying] = useState(false)
  const hasEntries = week.days.some((d) => d.activities.length > 0)
  return (
    <section data-week={week.monday} aria-label={`Week of ${week.range}`}>
      <div className="sticky top-10 z-[4] flex flex-wrap items-center gap-2.5 bg-card pt-3.5 pr-0.5 pb-2.5 pl-0.5">
        <b className="text-[0.9375rem] font-extrabold tracking-tight">{week.range}</b>
        {week.isCurrent ? (
          <span className="inline-flex h-[1.625rem] items-center rounded-full bg-accent px-2.5 text-xs font-bold text-accent-foreground">
            This week
          </span>
        ) : null}
        {week.planTag ? (
          <button
            type="button"
            title="Open this plan"
            onClick={() => openForm(plans.find((p) => p.id === week.planId) ?? null)}
            className="inline-flex h-6 items-center rounded-full border border-primary px-2.5 text-xs font-bold text-accent-text focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {week.planTag}
            <span className="sr-only">, open the plan</span>
          </button>
        ) : null}
        <span className="text-xs font-bold text-muted-foreground">
          {week.program ?? 'No program assigned'}
        </span>
        <span className="ml-auto flex items-center gap-2.5">
          {hasEntries && !selecting ? (
            <Button variant="outline" size="xs" onClick={() => setCopying(true)}>
              <Copy aria-hidden="true" />
              Copy week to…
              <span className="sr-only">, {week.range}</span>
            </Button>
          ) : null}
          {week.progress ? (
            <span
              role="progressbar"
              aria-label={`Workouts done, week of ${week.range}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={week.progress.percent}
              className="block h-2 w-[5.625rem] overflow-hidden rounded bg-track"
            >
              <i
                className={cn('block h-2 rounded', toneClass[week.progress.tone])}
                style={{ width: `${week.progress.percent}%` }}
              />
            </span>
          ) : null}
          <span className="text-xs font-extrabold text-muted-foreground">{week.summary}</span>
        </span>
      </div>
      <div className="grid grid-cols-7 items-stretch gap-2.5 pb-2">
        {week.days.map((d) => (
          <CalendarDay key={d.day} day={d} />
        ))}
      </div>
      {copying ? (
        <PickDayDialog
          title="Copy week to…"
          description={`Copy the week of ${week.range} so that Monday lands on the day you choose. Entries keep their weekday when you pick a Monday; they go after what is already there.`}
          label="Week starting"
          initialDay={addDays(week.monday, 7)}
          confirm="Copy week"
          busyLabel="Copying…"
          onSubmit={(to) => copyDays(week.monday, 7, to)}
          onClose={() => setCopying(false)}
        />
      ) : null}
    </section>
  )
}
