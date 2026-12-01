import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { coachName } from '@/features/coaches/coach-utils'
import { ApiRequestError, type CoachMember } from '@/lib/api'
import { useArchiveClient, useRestoreClient } from './client-queries'

// Archive and restore (CW-ADR-034). Archiving keeps everything and takes the client off the active list;
// restoring puts them back with the same coach. If that coach has left, the head coach picks another.

export type ArchiveTarget = { id: string; name: string }

const selectClass =
  'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

export function ArchiveClientDialog({ client, onClose, onDone }: { client: ArchiveTarget | null; onClose: () => void; onDone?: () => void }) {
  const archive = useArchiveClient()
  const [failure, setFailure] = useState<string | null>(null)

  async function confirm() {
    if (!client) return
    setFailure(null)
    try {
      await archive.mutateAsync(client.id)
      toast.success(`${client.name} archived`)
      onClose()
      onDone?.()
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && error.code === 'CLIENT_ARCHIVED'
          ? 'This client is already archived.'
          : error instanceof ApiRequestError && error.status === 404
            ? 'This client is no longer yours to change.'
            : 'We could not archive the client. Try again.',
      )
    }
  }

  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {client?.name}?</DialogTitle>
          <DialogDescription>
            {client?.name} moves to Archived and leaves your active list. Their calendar, notes and history are kept, and you can restore them any time. Nothing is deleted.
          </DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep active
          </Button>
          <Button variant="destructive" disabled={archive.isPending} onClick={() => void confirm()}>
            {archive.isPending ? 'Archiving…' : 'Archive client'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function RestoreClientDialog({
  client,
  coaches,
  isHead,
  onClose,
}: {
  client: ArchiveTarget | null
  /** Active coaches, for the head coach to choose from when the previous coach has left. */
  coaches: CoachMember[]
  isHead: boolean
  onClose: () => void
}) {
  const restore = useRestoreClient()
  const [needCoach, setNeedCoach] = useState(false)
  const [coachId, setCoachId] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const active = coaches.filter((c) => c.status === 'active')

  function close() {
    setNeedCoach(false)
    setCoachId('')
    setFailure(null)
    onClose()
  }

  async function confirm() {
    if (!client) return
    setFailure(null)
    try {
      await restore.mutateAsync({ clientUserId: client.id, ...(needCoach && coachId ? { coachUserId: coachId } : {}) })
      toast.success(`${client.name} restored`)
      close()
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'COACH_REQUIRED') {
        setNeedCoach(true)
        setFailure(isHead ? null : 'Their coach has left. Ask the head coach to restore them.')
        return
      }
      setFailure(
        error instanceof ApiRequestError && error.code === 'CLIENT_NOT_ARCHIVED'
          ? 'This client is not archived.'
          : error instanceof ApiRequestError && error.code === 'INVALID_COACH'
            ? 'That person cannot take clients.'
            : 'We could not restore the client. Try again.',
      )
    }
  }

  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restore {client?.name}?</DialogTitle>
          <DialogDescription>
            {needCoach
              ? 'Their previous coach has left. Choose who will coach them now.'
              : `${client?.name} returns to your active list with the coach they had before.`}
          </DialogDescription>
        </DialogHeader>
        {needCoach && isHead ? (
          <div className="space-y-1.5">
            <Label htmlFor="restore-coach">Coach</Label>
            <select id="restore-coach" value={coachId} onChange={(event) => setCoachId(event.target.value)} className={selectClass}>
              <option value="">Choose a coach</option>
              {active.map((coach) => (
                <option key={coach.userId} value={coach.userId}>
                  {coachName(coach)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {failure ? (
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
            {failure}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="action" disabled={restore.isPending || (needCoach && (!isHead || coachId === ''))} onClick={() => void confirm()}>
            {restore.isPending ? 'Restoring…' : 'Restore client'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
