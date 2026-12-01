import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCancelClientInvitation } from '@/features/app/queries'
import { InviteLinkNotice } from '@/features/coaches/invite-link-notice'
import type { ClientInviteResult } from '@/lib/api'
import type { ClientCardData } from './client-types'

/** After "Resend invite" with a link: the new link to copy. (Without a link the page only shows a message.) */
export function ResentDialog({ result, onClose }: { result: ClientInviteResult | null; onClose: () => void }) {
  return (
    <Dialog open={result !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invitation renewed</DialogTitle>
          <DialogDescription>A new link is ready, valid for 7 days. The old one no longer works.</DialogDescription>
        </DialogHeader>
        {result ? <InviteLinkNotice result={result} /> : null}
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CancelInviteDialog({ client, onClose }: { client: ClientCardData | null; onClose: () => void }) {
  const cancel = useCancelClientInvitation()

  async function confirm() {
    if (!client) return
    try {
      await cancel.mutateAsync(client.id)
      toast.success('Invitation cancelled')
    } catch {
      toast.error('We could not cancel the invitation. Try again.')
    }
    onClose()
  }

  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel this invitation?</DialogTitle>
          <DialogDescription>
            {client?.name} will no longer be able to join with the link they were given. You can invite the same email address again afterwards.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="destructive" disabled={cancel.isPending} onClick={() => void confirm()}>
            Cancel invite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
