import { useId, useState } from 'react'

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

// "Move to…", "Copy to…", "Copy day to…" and "Copy week to…" all ask the same thing: which day. A date field is
// the way to do it without dragging (WCAG 2.2). The dialog stays open when the server refuses, so the person can
// pick another day.

export function PickDayDialog({
  title,
  description,
  label = 'Day',
  initialDay,
  confirm,
  busyLabel,
  allowInitial = true,
  onSubmit,
  onClose,
}: {
  title: string
  description: string
  label?: string
  initialDay: string
  confirm: string
  busyLabel: string
  /** False for a move: choosing the day it is already on does nothing. */
  allowInitial?: boolean
  onSubmit: (day: string) => Promise<boolean>
  onClose: () => void
}) {
  const [day, setDay] = useState(initialDay)
  const [busy, setBusy] = useState(false)
  const id = useId()

  async function submit(event: React.SyntheticEvent) {
    event.preventDefault()
    if (!day) return
    setBusy(true)
    const ok = await onSubmit(day)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <label htmlFor={id} className="text-sm font-medium">
              {label}
            </label>
            <Input id={id} type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !day || (!allowInitial && day === initialDay)}>
              {busy ? busyLabel : confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
