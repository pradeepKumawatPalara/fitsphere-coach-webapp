import { CalendarArrowUp, Copy, CopyPlus, MoreHorizontal, Pencil, Send, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { CalendarActivity } from '@/lib/api'
import { useCalendarActions } from './calendar-actions-context'
import { dayName } from './calendar-weeks'
import { PickDayDialog } from './pick-day-dialog'

// The toolbar of one entry (task D06.3): Edit, Publish, Discard changes, Copy (for Paste), Copy to…, Move to…, Delete. It shows on hover
// and on keyboard focus, and always on a touch screen. "Move to…" and "Copy to…" ask for a day, so moving never
// needs a drag (WCAG 2.2: a non-drag alternative). A workout the client finished can be edited, published and
// copied, but not moved or deleted.

export function EntryDayDialog({
  activity,
  mode,
  onClose,
}: {
  activity: CalendarActivity
  mode: 'move' | 'copy'
  onClose: () => void
}) {
  const { move, copyTo } = useCalendarActions()
  const verb = mode === 'move' ? 'Move' : 'Copy'
  return (
    <PickDayDialog
      title={`${verb} to…`}
      description={`${verb} ${activity.title ?? (activity.type === 'rest' ? 'the rest day' : 'the workout')} from ${dayName(activity.day)} to another day.`}
      initialDay={activity.day}
      allowInitial={mode === 'copy'}
      confirm={verb}
      busyLabel={mode === 'move' ? 'Moving…' : 'Copying…'}
      onSubmit={(day) => (mode === 'move' ? move(activity, day) : copyTo(activity, day))}
      onClose={onClose}
    />
  )
}

export function EntryMenu({
  activity,
  label,
  onEdit,
}: {
  activity: CalendarActivity
  label: string
  onEdit: () => void
}) {
  const { copy, remove, publish, discard } = useCalendarActions()
  const [dialog, setDialog] = useState<'move' | 'copy' | null>(null)
  // A finished workout can be edited and published again, but not moved or deleted (CW-ADR-037, point 8).
  const locked = activity.status === 'done'
  const editable = activity.type === 'workout' || activity.type === 'rest'
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={`Actions for ${label}`}
            className="absolute top-1.5 right-1.5 z-[1] size-7 opacity-0 transition-opacity group-focus-within/entry:opacity-100 group-hover/entry:opacity-100 pointer-coarse:opacity-100 data-[state=open]:opacity-100"
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {editable ? (
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil aria-hidden="true" /> Edit
            </DropdownMenuItem>
          ) : null}
          {editable && activity.state !== 'published' ? (
            <DropdownMenuItem onSelect={() => void publish(activity)}>
              <Send aria-hidden="true" /> {activity.state === 'draft' ? 'Publish' : 'Publish changes'}
            </DropdownMenuItem>
          ) : null}
          {editable && activity.state === 'changed' ? (
            <DropdownMenuItem onSelect={() => void discard(activity)}>
              <Undo2 aria-hidden="true" /> Discard changes
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => copy(activity)}>
            <Copy aria-hidden="true" /> Copy
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('copy')}>
            <CopyPlus aria-hidden="true" /> Copy to…
          </DropdownMenuItem>
          {locked ? null : (
            <>
              <DropdownMenuItem onSelect={() => setDialog('move')}>
                <CalendarArrowUp aria-hidden="true" /> Move to…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => remove(activity)}>
                <Trash2 aria-hidden="true" /> Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog ? <EntryDayDialog activity={activity} mode={dialog} onClose={() => setDialog(null)} /> : null}
    </>
  )
}
