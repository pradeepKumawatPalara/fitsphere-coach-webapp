import { useState } from 'react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { useClientServices, useCoaches, useUpdateClientServices } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { ApiRequestError, type ClientServices } from '@/lib/api'
import { ArchiveClientDialog, RestoreClientDialog } from './archive-dialogs'
import { ClientTagsDialog } from './client-tags-dialog'
import { useClient } from './client-queries'
import { ServiceSwitches } from './service-switches'

// "Profile and settings" tab of the client page (task D05.2, CW-ADR-035): the coach, the goal, the five coaching
// services, the tags, and Archive or Restore. The client's own details (birth date, phone, health) stay in the
// FitSphere app and are not shown here.

const KEYS: Array<keyof ClientServices> = ['training', 'nutrition', 'checkins', 'touchpoints', 'autonomy']

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-[1.375rem] border border-border bg-card p-6">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight">{title}</h2>
        {description ? <p className="mt-1 text-[0.8125rem] text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function ClientProfileTab({ clientId }: { clientId: string }) {
  const query = useClient(clientId)
  const me = useMe()
  const isHead = me.data?.team?.role === 'head_coach'
  const coaches = useCoaches({ enabled: isHead })
  const [editingTags, setEditingTags] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [restoring, setRestoring] = useState(false)

  if (query.isPending) return <LoadingState label="Loading profile" />
  if (query.isError) {
    return (
      <ErrorState title="We could not load this profile">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )
  }

  const { client } = query.data
  const archived = client.status === 'archived'
  const target = { id: clientId, name: client.name ?? 'this client' }

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(22rem,1fr))] items-start gap-4">
      <Card title="Coaching" description="Who looks after this client.">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="font-bold text-muted-foreground">Coach</dt>
          <dd className="font-semibold">{client.coach ? (client.coach.displayName ?? client.coach.email) : 'No coach yet'}</dd>
          <dt className="font-bold text-muted-foreground">Goal</dt>
          <dd className="font-semibold">{client.goal ?? 'No goal set'}</dd>
          <dt className="font-bold text-muted-foreground">Status</dt>
          <dd className="font-semibold">{archived ? 'Archived' : 'Active'}</dd>
        </dl>
        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
          Contact, birth date and health details belong to the client and stay in their FitSphere app.
        </p>
      </Card>

      <Card title="Tags" description="Shared by your whole gym. They show in the client list and its filter.">
        {client.tags.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tags on this client.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {client.tags.map((tag) => (
              <li key={tag.id} className="inline-flex min-h-7 items-center rounded-full border border-primary bg-secondary px-3 text-[0.8125rem] font-bold text-accent-text">
                {tag.name}
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" size="sm" onClick={() => setEditingTags(true)}>
          Edit tags
        </Button>
      </Card>

      <Card title="Coaching services" description="What you coach this client on. Changes reach their app straight away.">
        {archived ? <p className="text-sm text-muted-foreground">Restore this client to change their services.</p> : <ServicesForm clientId={clientId} />}
      </Card>

      <Card title={archived ? 'Restore client' : 'Archive client'} description={archived ? 'This client is archived.' : 'Take this client off your active list. Nothing is deleted.'}>
        {archived ? (
          <Button variant="action" onClick={() => setRestoring(true)}>
            Restore client
          </Button>
        ) : (
          <Button variant="destructive" onClick={() => setArchiving(true)}>
            Archive client
          </Button>
        )}
      </Card>

      <ClientTagsDialog client={editingTags ? { ...target, tagNames: client.tags.map((t) => t.name) } : null} onClose={() => setEditingTags(false)} />
      <ArchiveClientDialog client={archiving ? target : null} onClose={() => setArchiving(false)} />
      <RestoreClientDialog client={restoring ? target : null} coaches={coaches.data?.coaches ?? []} isHead={isHead} onClose={() => setRestoring(false)} />
    </div>
  )
}

function ServicesForm({ clientId }: { clientId: string }) {
  const services = useClientServices(clientId)
  const update = useUpdateClientServices()
  const [draft, setDraft] = useState<ClientServices | null>(null)

  if (services.isPending) return <LoadingState label="Loading services" />
  if (services.isError) {
    return (
      <EmptyState title="We could not load the services">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void services.refetch()}>
          Retry
        </Button>
      </EmptyState>
    )
  }

  const saved = services.data.services
  const value = draft ?? saved
  const changes = Object.fromEntries(KEYS.filter((k) => value[k] !== saved[k]).map((k) => [k, value[k]])) as Partial<ClientServices>
  const changed = Object.keys(changes).length > 0

  async function save() {
    try {
      await update.mutateAsync({ clientUserId: clientId, changes })
      setDraft(null)
      toast.success('Services updated')
    } catch (error) {
      toast.error(error instanceof ApiRequestError && error.status === 404 ? 'This client is no longer yours to change.' : 'We could not save the changes. Try again.')
    }
  }

  return (
    <>
      <ServiceSwitches value={value} onChange={setDraft} />
      <div className="flex gap-2">
        <Button variant="action" disabled={!changed || update.isPending} onClick={() => void save()}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="outline" disabled={!changed} onClick={() => setDraft(null)}>
          Discard
        </Button>
      </div>
    </>
  )
}
