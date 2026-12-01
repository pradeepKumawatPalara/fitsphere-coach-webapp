import { CalendarArrowUp, CopyPlus, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { CalendarActivity } from '@/lib/api'
import { useCalendarActions } from './calendar-actions-context'
import { addDays } from './calendar-weeks'
import { PickDayDialog } from './pick-day-dialog'

// What can be done with the ticked entries (task D06.3): copy or move them to one day, or delete them. A workout
// the client already finished can be copied but not moved or deleted, so those two switch off while one is ticked.

export function SelectionBar({ activities, today }: { activities: CalendarActivity[]; today: string }) {
  const { selected, clearSelection, bulkCopy, bulkMove, bulkRemove, bulkPublish } = useCalendarActions()
  const [dialog, setDialog] = useState<'copy' | 'move' | null>(null)
  const chosen = activities.filter((a) => selected.has(a.id))
  const locked = chosen.some((a) => a.status === 'done')
  const none = chosen.length === 0
  const why = locked ? 'A finished workout can only be copied' : undefined

  return (
    <div role="toolbar" aria-label="Selected entries" className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-bold" aria-live="polite">
        {none ? 'Tick the entries you want' : `${chosen.length} selected`}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={!chosen.some((a) => a.state !== 'published')}
        title="Show the ticked drafts to the client"
        onClick={() => void bulkPublish(chosen)}
      >
        <Send aria-hidden="true" /> Publish
      </Button>
      <Button variant="outline" size="sm" disabled={none} onClick={() => setDialog('copy')}>
        <CopyPlus aria-hidden="true" /> Copy to…
      </Button>
      <Button
        variant="outline"
        size="sm"
        disabled={none || locked}
        title={why}
        onClick={() => setDialog('move')}
      >
        <CalendarArrowUp aria-hidden="true" /> Move to…
      </Button>
      <Button
        variant="destructive"
        size="sm"
        disabled={none || locked}
        title={why}
        onClick={() => bulkRemove(chosen)}
      >
        <Trash2 aria-hidden="true" /> Delete
      </Button>
      <Button variant="ghost" size="sm" disabled={none} onClick={clearSelection}>
        Clear
      </Button>
      {dialog ? (
        <PickDayDialog
          title={dialog === 'copy' ? 'Copy to…' : 'Move to…'}
          description={`${dialog === 'copy' ? 'Copy' : 'Move'} the ${chosen.length} selected ${chosen.length === 1 ? 'entry' : 'entries'} to one day. They go after what is already there.`}
          initialDay={addDays(today, 1)}
          confirm={dialog === 'copy' ? 'Copy' : 'Move'}
          busyLabel={dialog === 'copy' ? 'Copying…' : 'Moving…'}
          onSubmit={(day) => (dialog === 'copy' ? bulkCopy(chosen, day) : bulkMove(chosen, day))}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  )
}
