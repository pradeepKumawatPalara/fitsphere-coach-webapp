import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Habit } from '@/lib/api'
import { dayName } from './calendar-weeks'
import { useHabits } from './habits-context'
import { PickDayDialog } from './pick-day-dialog'

// The three questions a habit can ask before it acts, shared by the card menu and the results drawer (D08.2, CW-D-42):
// which day to copy it to, which day to move it to, and "are you sure" before a delete (its logged values go with it).

export type HabitDialogMode = 'move' | 'copy' | 'delete'

function DeleteHabitDialog({ habit, onClose }: { habit: Habit; onClose: () => void }) {
  const { removeHabit } = useHabits()
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {habit.name}?</DialogTitle>
          <DialogDescription>
            This deletes the habit from every day it is on, together with the values the client has logged for
            it. It cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void removeHabit(habit).then((ok) => {
                setBusy(false)
                if (ok) onClose()
              })
            }}
          >
            {busy ? 'Deleting…' : 'Delete habit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HabitDialog({
  habit,
  day,
  mode,
  onClose,
}: {
  habit: Habit
  /** The day the habit was opened from (the day a copy is offered on). */
  day: string
  mode: HabitDialogMode
  onClose: () => void
}) {
  const { copyHabit, moveHabit } = useHabits()
  if (mode === 'delete') return <DeleteHabitDialog habit={habit} onClose={onClose} />
  return (
    <PickDayDialog
      title={mode === 'move' ? 'Move habit to…' : 'Copy habit to…'}
      description={
        mode === 'move'
          ? `${habit.name} moves as a whole: it starts on the day you choose and keeps its length.`
          : `${habit.name} is copied from ${dayName(day)} so that the copy starts on the day you choose. The values logged are not copied.`
      }
      label="Starts on"
      initialDay={mode === 'move' ? habit.startDate : day}
      allowInitial={mode === 'copy'}
      confirm={mode === 'move' ? 'Move' : 'Copy'}
      busyLabel={mode === 'move' ? 'Moving…' : 'Copying…'}
      onSubmit={(to) => (mode === 'move' ? moveHabit(habit, to) : copyHabit(habit, to))}
      onClose={onClose}
    />
  )
}
