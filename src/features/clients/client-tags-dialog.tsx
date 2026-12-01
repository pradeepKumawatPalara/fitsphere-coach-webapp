import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useClientTags } from '@/features/app/queries'
import { ApiRequestError } from '@/lib/api'
import { useSetClientTags } from './client-queries'
import { TagPicker } from './tag-picker'

// "Edit tags" for one client: tick the tags, or add a new one, then Save. Tags are shared by the whole gym.

export type TagTarget = { id: string; name: string; tagNames: string[] }

export function ClientTagsDialog({ client, onClose }: { client: TagTarget | null; onClose: () => void }) {
  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto">{client ? <Body client={client} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  )
}

function Body({ client, onClose }: { client: TagTarget; onClose: () => void }) {
  const tags = useClientTags()
  const save = useSetClientTags()
  // Start from the tags the client has now (matched by name: the list carries names).
  const start = (tags.data?.tags ?? []).filter((t) => client.tagNames.includes(t.name)).map((t) => t.id)
  const [picked, setPicked] = useState<string[] | null>(null)
  const value = picked ?? start
  const [failure, setFailure] = useState<string | null>(null)
  const changed = picked !== null && [...picked].sort().join() !== [...start].sort().join()

  async function submit() {
    setFailure(null)
    try {
      await save.mutateAsync({ clientUserId: client.id, tagIds: value })
      toast.success(`Tags updated for ${client.name}`)
      onClose()
    } catch (error) {
      setFailure(error instanceof ApiRequestError && error.status === 404 ? 'This client is no longer yours to change.' : 'We could not save the tags. Try again.')
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Tags for {client.name}</DialogTitle>
        <DialogDescription>Tags help you find and filter clients. Everyone in your gym sees the same tags.</DialogDescription>
      </DialogHeader>
      {failure ? (
        <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
      {tags.isPending ? null : <TagPicker value={value} onChange={setPicked} />}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="action" disabled={!changed || save.isPending} onClick={() => void submit()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  )
}
