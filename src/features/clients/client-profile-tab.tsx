import { useState } from 'react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { useClientServices, useCoaches, useUpdateClientServices } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { ApiRequestError, type ClientServices } from '@/lib/api'
import { ArchiveClientDialog, RestoreClientDialog } from './archive-dialogs'
import { ClientDetailsDrawer } from './client-details-drawer'
import { DailyTargetsCard, PersonalDetailsCard, type DetailsSection } from './client-details-cards'
import { ClientTagsDialog } from './client-tags-dialog'
import { useClient } from './client-queries'
import { Card, EditButton, Facts } from './profile-card-parts'
import { dateText } from './profile-format'
import { ServiceSwitches } from './service-switches'

// "Profile and settings" tab of the client page (task D05.2, CW-ADR-035), laid out as the compact board "02i | 5":
// three columns that fit one screen. Column 1 is Personal details & address and Coaching, column 2 the Daily targets and
// the five coaching services, column 3 the tags and Archive or Restore. The first two cards read and change the client's
// own profile and targets through the API (CW-ADR-045, Proposed): the ✎ on each opens a side drawer.

const KEYS: Array<keyof ClientServices> = ['training', 'nutrition', 'checkins', 'touchpoints', 'autonomy']

export function ClientProfileTab({ clientId }: { clientId: string }) {
  const query = useClient(clientId)
  const me = useMe()
  const isHead = me.data?.team?.role === 'head_coach'
  const coaches = useCoaches({ enabled: isHead })
  const [editingTags, setEditingTags] = useState(false)
  const [editingDetails, setEditingDetails] = useState<DetailsSection | null>(null)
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
    <div className="space-y-3.5">
      <h2 className="m-0 text-xl font-extrabold tracking-tight">Profile and settings</h2>
      <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] items-start gap-3.5">
        <div className="space-y-3.5">
          {archived ? null : <PersonalDetailsCard clientId={clientId} name={target.name} onEdit={setEditingDetails} />}
          <Card title="Coaching">
            <Facts
              rows={[
                ['Coach', client.coach ? (client.coach.displayName ?? client.coach.email) : 'No coach yet'],
                ['Goal', client.goal ?? 'No goal set'],
                ['Referred by', client.referredBy ?? '—'],
                ['Time zone', client.timeZone ?? '—'],
                ['Client since', dateText(client.startedAt)],
                ['Status', archived ? 'Archived' : 'Active'],
              ]}
            />
          </Card>
        </div>

        <div className="space-y-3.5">
          {archived ? null : <DailyTargetsCard clientId={clientId} onEdit={setEditingDetails} />}
          <Card title="Coaching services">
            {archived ? <p className="text-sm text-muted-foreground">Restore this client to change their services.</p> : <ServicesForm clientId={clientId} />}
          </Card>
        </div>

        <div className="space-y-3.5">
          <Card
            title="Tags"
            action={<EditButton label="Edit tags" onClick={() => setEditingTags(true)} />}
          >
            {client.tags.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tags on this client.</p>
            ) : (
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {client.tags.map((tag) => (
                  <li key={tag.id} className="inline-flex min-h-6 items-center rounded-full border border-primary bg-secondary px-2.5 text-xs font-bold text-accent-text">
                    {tag.name}
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Shared by your whole gym. They show in the client list and its filter.</p>
          </Card>

          <Card title={archived ? 'Restore client' : 'Archive client'} tone={archived ? undefined : 'danger'}>
            <div className="flex items-center gap-3">
              <p className="m-0 flex-1 text-xs text-muted-foreground">
                {archived ? 'This client is archived.' : 'Takes this client off your active list. Nothing is deleted.'}
              </p>
              {archived ? (
                <Button variant="action" size="sm" onClick={() => setRestoring(true)}>
                  Restore client
                </Button>
              ) : (
                <Button variant="destructive" size="sm" onClick={() => setArchiving(true)}>
                  Archive client
                </Button>
              )}
            </div>
          </Card>
        </div>
      </div>

      <ClientDetailsDrawer clientId={clientId} clientName={target.name} section={editingDetails} onClose={() => setEditingDetails(null)} />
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
