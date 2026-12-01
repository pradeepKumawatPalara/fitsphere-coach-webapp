import { useState } from 'react'
import { toast } from 'sonner'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useClientServices, useUpdateClientServices } from '@/features/app/queries'
import { ApiRequestError, type ClientServices } from '@/lib/api'
import type { ClientCardData } from './client-types'
import { ServiceSwitches } from './service-switches'

// "Coaching services" from the client's "⋯" menu: the same five switches as Add client, for a client who
// has already joined. Saving sends only what changed.

const KEYS: Array<keyof ClientServices> = ['training', 'nutrition', 'checkins', 'touchpoints', 'autonomy']

export function ClientServicesDialog({ client, onClose }: { client: ClientCardData | null; onClose: () => void }) {
  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto">{client ? <Body client={client} onClose={onClose} /> : null}</DialogContent>
    </Dialog>
  )
}

function Body({ client, onClose }: { client: ClientCardData; onClose: () => void }) {
  const query = useClientServices(client.id)
  return (
    <>
      <DialogHeader>
        <DialogTitle>Coaching services</DialogTitle>
        <DialogDescription>Choose what you coach {client.name} on. Changes reach their app straight away.</DialogDescription>
      </DialogHeader>
      {query.isPending ? (
        <LoadingState label="Loading services" />
      ) : query.isError ? (
        <>
          <ErrorState title="We could not load their services">
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </ErrorState>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        </>
      ) : (
        <Form client={client} initial={query.data.services} onClose={onClose} />
      )}
    </>
  )
}

function Form({ client, initial, onClose }: { client: ClientCardData; initial: ClientServices; onClose: () => void }) {
  const update = useUpdateClientServices()
  const [draft, setDraft] = useState(initial)
  const [failure, setFailure] = useState<string | null>(null)
  const changes = Object.fromEntries(KEYS.filter((k) => draft[k] !== initial[k]).map((k) => [k, draft[k]])) as Partial<ClientServices>
  const changed = Object.keys(changes).length > 0

  async function save() {
    setFailure(null)
    try {
      await update.mutateAsync({ clientUserId: client.id, changes })
      toast.success(`Services updated for ${client.name}`)
      onClose()
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && error.status === 404 ? 'This client is no longer yours to change.' : 'We could not save the changes. Try again.',
      )
    }
  }

  return (
    <>
      {failure ? (
        <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
      <ServiceSwitches value={draft} onChange={setDraft} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="action" disabled={!changed || update.isPending} onClick={() => void save()}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  )
}
