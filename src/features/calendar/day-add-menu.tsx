import { BedDouble, ClipboardPaste, Droplet, Dumbbell, FileCheck2 } from 'lucide-react'
import { useState } from 'react'

import { cn } from '@/lib/utils'
import { useCalendarActions } from './calendar-actions-context'
import { useHabits } from './habits-context'
import { ProgramStartDialog } from './program-start-dialog'

// "Add to this day" (board "02d · Adding to an empty day", step 1, with "Habit" from board "02g · Habit · 1"):
// Workout, Rest day, Habit, Program, Paste. It shows
// when the pointer or the keyboard is on the day, and always on a touch screen where there is no hover. Program
// opens "Assign program" for this client starting that day (program-start-dialog.tsx); Paste is off until something
// has been copied.

const option =
  'flex flex-col items-center gap-1 rounded-xl border-0 bg-transparent px-1 py-2.5 text-[0.6875rem] font-extrabold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none enabled:hover:bg-field disabled:cursor-not-allowed disabled:text-muted-foreground disabled:opacity-60'

export function DayAddMenu({
  day,
  empty,
  onPick,
}: {
  day: string
  empty: boolean
  onPick: (kind: 'workout' | 'rest') => void
}) {
  const { clipboard, paste } = useCalendarActions()
  const { clientId, openHabit } = useHabits()
  const [startingProgram, setStartingProgram] = useState(false)
  return (
    <>
      <div
        role="menu"
        aria-label="Add to this day"
        className={cn(
          'grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-card p-2 opacity-0 shadow-lg transition-opacity group-focus-within/day:opacity-100 group-hover/day:opacity-100 pointer-coarse:opacity-100',
          empty ? '' : 'mt-auto',
        )}
      >
        <button
          type="button"
          role="menuitem"
          className={cn(option, 'bg-accent text-accent-foreground')}
          onClick={() => onPick('workout')}
        >
          <Dumbbell className="size-5" aria-hidden="true" />
          Workout
        </button>
        <button type="button" role="menuitem" className={option} onClick={() => onPick('rest')}>
          <BedDouble className="size-5" aria-hidden="true" />
          Rest day
        </button>
        <button
          type="button"
          role="menuitem"
          className={option}
          onClick={() => openHabit({ kind: 'new', day })}
        >
          <Droplet className="size-5" aria-hidden="true" />
          Habit
        </button>
        <button type="button" role="menuitem" className={option} onClick={() => setStartingProgram(true)}>
          <FileCheck2 className="size-5" aria-hidden="true" />
          Program
        </button>
        <button
          type="button"
          role="menuitem"
          className={cn(option, 'col-span-2 flex-row justify-center gap-2')}
          disabled={!clipboard}
          title={clipboard ? `Paste ${clipboard.title}` : 'Copy a workout first'}
          onClick={() => void paste(day)}
        >
          <ClipboardPaste className="size-5" aria-hidden="true" />
          Paste
        </button>
      </div>
      {startingProgram ? (
        <ProgramStartDialog clientId={clientId} day={day} onClose={() => setStartingProgram(false)} />
      ) : null}
    </>
  )
}
