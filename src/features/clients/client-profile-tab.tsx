import { Plus, X } from 'lucide-react'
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
import { useClient, useSetClientTags } from './client-queries'
import { Card, Facts } from './profile-card-parts'
import { dateText } from './profile-format'
import { ServiceSwitches } from './service-switches'

// "Profile and settings" tab of the client page (task D05.2, CW-ADR-035), laid out as board "02h": a heading line, then two
// columns of roomy cards. Left: Coaching, Personal details & address, Coaching services with its Save and Discard bar.
// Right: Tags (chips you can remove), Daily targets, Last changes, Archive or Restore. Personal details and Daily targets
// are not on the 02h board; they stay (CW-ADR-045, Proposed) so nothing already built is lost. Changing the coach or the
// goal in the card, and the Last changes list, need API calls that do not exist yet: the card shows what the API gives.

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
  const firstName = target.name.split(' ')[0] ?? target.name

  return (
    <div className="space-y-4">
      <div>
        <h2 className="m-0 text-[1.375rem] font-extrabold tracking-tight">Profile and settings</h2>
        <p className="m-0 mt-0.5 text-[0.8125rem] text-muted-foreground">
          Everything you can set for {firstName}. Changes reach their FitSphere app straight away.
        </p>
      </div>

      <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-start gap-4">
        <div className="min-w-0 space-y-4">
          <Card title="Coaching" description="Who looks after this client and what they are working towards.">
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
          {archived ? null : <PersonalDetailsCard clientId={clientId} name={target.name} onEdit={setEditingDetails} />}
          <Card title="Coaching services" description="What you coach them on. Switching one off hides it in their app.">
            {archived ? <p className="m-0 text-sm text-muted-foreground">Restore this client to change their services.</p> : <ServicesForm clientId={clientId} />}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <TagsCard tags={client.tags} clientId={clientId} onAdd={() => setEditingTags(true)} />
          {archived ? null : <DailyTargetsCard clientId={clientId} onEdit={setEditingDetails} />}
          <Card title="Last changes" description="Who changed their setup, newest first.">
            <p className="m-0 text-sm text-muted-foreground">No changes are listed yet.</p>
          </Card>
          <Card
            title={archived ? 'Restore client' : 'Archive client'}
            description={archived ? 'This client is archived.' : 'Takes them off your active list. Nothing is deleted and you can bring them back.'}
            tone={archived ? undefined : 'danger'}
          >
            {archived ? (
              <div>
                <Button variant="action" onClick={() => setRestoring(true)}>
                  Restore client
                </Button>
              </div>
            ) : (
              <div>
                <Button variant="outline" className="border-destructive text-destructive hover:text-destructive" onClick={() => setArchiving(true)}>
                  Archive client
                </Button>
              </div>
            )}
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

function TagsCard({ tags, clientId, onAdd }: { tags: Array<{ id: string; name: string }>; clientId: string; onAdd: () => void }) {
  const save = useSetClientTags()

  async function remove(id: string, name: string) {
    try {
      await save.mutateAsync({ clientUserId: clientId, tagIds: tags.filter((t) => t.id !== id).map((t) => t.id) })
      toast.success(`Removed the tag ${name}`)
    } catch (error) {
      toast.error(error instanceof ApiRequestError && error.status === 404 ? 'This client is no longer yours to change.' : 'We could not remove the tag. Try again.')
    }
  }

  return (
    <Card title="Tags" description="Shared by your whole gym. They show in the client list and its filter.">
      {/* its own gap: the card's space-y margin is cancelled by the list's m-0, which left the button on the tags */}
      <div className="flex flex-col gap-4">
      {tags.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">No tags on this client.</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {tags.map((tag) => (
            <li key={tag.id} className="inline-flex min-h-7 items-center gap-1 rounded-full border border-primary bg-secondary py-1 pr-1.5 pl-2.5 text-xs font-bold text-accent-text">
              {tag.name}
              <button
                type="button"
                aria-label={`Remove tag ${tag.name}`}
                disabled={save.isPending}
                onClick={() => void remove(tag.id, tag.name)}
                className="inline-flex size-[1.125rem] items-center justify-center rounded-full border-0 bg-transparent p-0 text-accent-text hover:bg-accent-text/10 disabled:opacity-50"
              >
                <X aria-hidden="true" className="size-3" strokeWidth={3} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button variant="outline" aria-label="Edit tags" onClick={onAdd}>
          <Plus aria-hidden="true" />
          Add or edit tags
        </Button>
      </div>
      </div>
    </Card>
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
  const count = Object.keys(changes).length
  const changed = count > 0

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
      <ServiceSwitches value={value} onChange={setDraft} hideLegend />
      <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-3.5">
        <span aria-hidden="true" className={changed ? 'size-2 rounded-full bg-action' : 'size-2 rounded-full bg-border'} />
        <span role="status" className="min-w-0 flex-1 text-[0.8125rem] font-extrabold">
          {changed ? `${count} unsaved ${count === 1 ? 'change' : 'changes'}` : 'No unsaved changes'}
        </span>
        <Button variant="ghost" disabled={!changed} onClick={() => setDraft(null)}>
          Discard
        </Button>
        <Button variant="action" disabled={!changed || update.isPending} onClick={() => void save()}>
          {update.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </>
  )
}
