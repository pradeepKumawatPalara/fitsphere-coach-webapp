import { BarChart3, CalendarArrowUp, CopyPlus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Habit } from '@/lib/api'
import { cn } from '@/lib/utils'
import { habitLine, loggedText, type HabitCell } from './habit-blocks'
import { HabitDialog, type HabitDialogMode } from './habit-dialogs'
import { look, STATUS } from './habit-look'
import { useHabits } from './habits-context'

// A habit on a day of the client calendar (board "02g · Habit · 3"): a card in the same language as a workout card, so
// it reads the same way: a status pill in words (colour is never the only signal), the name, and one line. Clicking
// the name opens the results drawer. Its menu follows the workout's: Edit, Copy to…, Move to…, Delete, with "View
// results" first. "Move to…" moves the whole habit (it starts on the day chosen); "Delete" deletes it with the
// values logged for it, so it asks first.

function HabitMenu({ habit, day }: { habit: Habit; day: string }) {
  const { openHabit, openResults } = useHabits()
  const [dialog, setDialog] = useState<HabitDialogMode | null>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={`Actions for ${habit.name}`}
            className="absolute top-1.5 right-1.5 z-[1] size-7 opacity-0 transition-opacity group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 pointer-coarse:opacity-100 data-[state=open]:opacity-100"
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => openResults({ habit, day })}>
            <BarChart3 aria-hidden="true" /> View results
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openHabit({ kind: 'edit', habit })}>
            <Pencil aria-hidden="true" /> Edit habit
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('copy')}>
            <CopyPlus aria-hidden="true" /> Copy to…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('move')}>
            <CalendarArrowUp aria-hidden="true" /> Move to…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            <Trash2 aria-hidden="true" /> Delete habit
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog ? <HabitDialog habit={habit} day={day} mode={dialog} onClose={() => setDialog(null)} /> : null}
    </>
  )
}

export function HabitCard({ cell }: { cell: HabitCell }) {
  const { habit, entry } = cell
  const { openResults } = useHabits()
  const status = STATUS[entry.status]
  const { Icon, tone } = look(habit)
  const StatusIcon = status.icon
  return (
    <article
      className={cn(
        'group/entry relative flex flex-col gap-1.5 rounded-2xl border bg-background p-2.5',
        status.card,
      )}
      aria-label={`${habit.name}, ${status.label}`}
    >
      <HabitMenu habit={habit} day={entry.day} />
      <div className="flex flex-wrap items-center gap-1.5 pr-7">
        <span
          className={cn(
            'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-extrabold',
            status.pill,
          )}
        >
          {StatusIcon ? <StatusIcon className="size-3.5" aria-hidden="true" /> : null}
          {status.label}
        </span>
      </div>
      <button
        type="button"
        onClick={() => openResults({ habit, day: entry.day })}
        className="flex min-w-0 flex-col gap-1.5 rounded-md text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        aria-label={`Results of ${habit.name}`}
      >
        <b className="flex min-w-0 items-center gap-1.5 text-[0.8125rem]">
          <span
            className={cn('flex size-[1.375rem] flex-none items-center justify-center rounded-lg', tone)}
            aria-hidden="true"
          >
            <Icon className="size-3.5" />
          </span>
          <span className="min-w-0 break-words">{habit.name}</span>
        </b>
        <span className="text-xs text-muted-foreground">
          {entry.value !== null ? loggedText(habit, entry.value) : habitLine(habit)}
        </span>
      </button>
    </article>
  )
}
