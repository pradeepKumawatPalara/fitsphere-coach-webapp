import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { useClientCounts, useClientOverview, useClients, useClientTags, useCoaches, useResendClientInvitation, useSimulateAcceptClient } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { coachName } from '@/features/coaches/coach-utils'
import { MoveClientDialog } from '@/features/coaches/coach-dialogs'
import { ApiRequestError, type ClientInviteResult, type CoachClient } from '@/lib/api'
import { loadEnv } from '@/lib/env'
import { toCardData } from './client-mapper'
import type { ClientActions, ClientCardData } from './client-types'
import { AddClientDialog } from './add-client-dialog'
import { ArchiveClientDialog, RestoreClientDialog } from './archive-dialogs'
import { ClientServicesDialog } from './client-services-dialog'
import { ClientTagsDialog } from './client-tags-dialog'
import { ExportDialog } from './export-dialog'
import { ManageTagsDialog } from './manage-tags-dialog'
import { ClientsPage } from './clients-page'
import { CancelInviteDialog, ResentDialog } from './invitation-dialogs'
import { useClientsControls } from './use-clients-controls'
import { useDebouncedValue } from './use-debounced-value'

// Connects the Clients page to the API (D04.4, D04.3, D04.1): pages of 9 from GET /v1/coach/clients, the counts,
// the coach and tag options for the filter panel, the "Move to another coach" dialog for the head coach,
// and Resend / Cancel for invited clients.
const resendErrorText = (error: unknown) =>
  error instanceof ApiRequestError && error.code === 'INVITE_LIMIT' ? 'You have reached the limit of 20 invitations a day.' : 'We could not resend the invitation. Try again.'

const simulateErrorText = (error: unknown) => {
  if (error instanceof ApiRequestError) {
    if (error.status === 404) return 'Simulated accept is turned off on this server. Set ALLOW_SIMULATED_ACCEPT=true in api/.env.'
    if (error.code === 'SERVICE_UNAVAILABLE') return 'Simulated accept is not set up. Run "npm run dev:install" in the api folder.'
    if (error.code === 'INVITE_EXPIRED') return 'This invitation has expired. Resend it first.'
    if (error.code === 'INVALID_COACH') return 'The invited coach is no longer on the team.'
  }
  return 'We could not accept the invitation. Try again.'
}

export function ClientsContainer({
  onOpenClient,
  onOpenProfile,
}: {
  onOpenClient: (client: ClientCardData) => void
  /** Opens the client page on its Profile and settings tab. */
  onOpenProfile?: ((client: ClientCardData) => void) | undefined
}) {
  const controls = useClientsControls()
  const { filters, search } = controls
  const me = useMe()
  const isHead = me.data?.team?.role === 'head_coach'

  const coaches = useCoaches({ enabled: isHead })
  const tags = useClientTags()
  const counts = useClientCounts()
  const overview = useClientOverview()
  const resend = useResendClientInvitation()
  const simulate = useSimulateAcceptClient()
  const [moving, setMoving] = useState<ClientCardData | null>(null)
  const [cancelling, setCancelling] = useState<ClientCardData | null>(null)
  const [renewed, setRenewed] = useState<ClientInviteResult | null>(null)
  const [adding, setAdding] = useState(false)
  const [editingServices, setEditingServices] = useState<ClientCardData | null>(null)
  const [editingTags, setEditingTags] = useState<ClientCardData | null>(null)
  const [archiving, setArchiving] = useState<ClientCardData | null>(null)
  const [restoring, setRestoring] = useState<ClientCardData | null>(null)
  const [exporting, setExporting] = useState(false)
  const [managingTags, setManagingTags] = useState(false)

  const debouncedSearch = useDebouncedValue(search)
  const query = useClients({
    search: debouncedSearch,
    status: filters.status,
    coaches: filters.coaches,
    tags: filters.tags,
    needs: filters.needs,
    sort: controls.sort,
  })

  const clients = useMemo(() => (query.data?.pages.flatMap((p) => p.clients) ?? []).map((row) => toCardData(row)), [query.data])
  const total = query.data?.pages.at(-1)?.total ?? 0

  const people = coaches.data?.coaches ?? []
  const coachOptions = people
    .filter((c) => c.status === 'active')
    .map((c) => ({ id: c.userId, label: c.userId === me.data?.user.id ? `${coachName(c)} (me)` : coachName(c), count: c.clientCount }))
  const tagOptions = (tags.data?.tags ?? []).map((t) => ({ id: t.id, label: t.name }))
  const from = moving ? people.find((c) => c.userId === moving.coachUserId) : undefined
  const asCoachClient = (c: ClientCardData): CoachClient => ({ userId: c.id, name: c.name, goal: c.goal, since: '', training30: null, nutrition30: null })

  async function doResend(client: ClientCardData) {
    try {
      const result = await resend.mutateAsync(client.id)
      if (result.delivery === 'link') setRenewed(result)
      else toast.success(`Invitation renewed for ${client.name}: valid for 7 more days`)
    } catch (error) {
      toast.error(resendErrorText(error))
    }
  }

  async function doSimulate(client: ClientCardData) {
    try {
      await simulate.mutateAsync(client.id)
      toast.success(`${client.name} accepted (simulated). They are now an active client.`)
    } catch (error) {
      toast.error(simulateErrorText(error))
    }
  }

  // "Export all" builds the file from the same filters the list uses.
  const exportQuery = new URLSearchParams({ status: filters.status })
  if (debouncedSearch.trim()) exportQuery.set('q', debouncedSearch.trim())
  if (filters.coaches.length > 0) exportQuery.set('coaches', filters.coaches.join(','))
  if (filters.tags.length > 0) exportQuery.set('tags', filters.tags.join(','))
  if (filters.needs.length > 0) exportQuery.set('needs', filters.needs.join(','))
  exportQuery.set('sort', controls.sort)

  const actions: ClientActions = {
    // The menu item exists only in a development build, and only for the head coach.
    simulateAccept: isHead && loadEnv().VITE_APP_ENV === 'development' ? (client) => void doSimulate(client) : undefined,
    move: isHead && people.length > 0 ? setMoving : undefined,
    services: setEditingServices,
    profile: onOpenProfile,
    tags: setEditingTags,
    archive: setArchiving,
    restore: setRestoring,
    resend: (client) => void doResend(client),
    cancel: setCancelling,
  }

  return (
    <>
      <ClientsPage
        controls={controls}
        clients={clients}
        total={total}
        hasMore={query.hasNextPage ?? false}
        loading={query.isPending}
        error={query.isError}
        loadingMore={query.isFetchingNextPage}
        counts={counts.data}
        overview={overview.data}
        coachOptions={coachOptions}
        tagOptions={tagOptions}
        showCoachFilter={isHead}
        onLoadMore={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage()
        }}
        onRetry={() => void query.refetch()}
        onOpenClient={onOpenClient}
        actions={actions}
        onAddClient={() => setAdding(true)}
        onExport={() => setExporting(true)}
        onManageTags={() => setManagingTags(true)}
      />
      <AddClientDialog open={adding} onOpenChange={setAdding} coaches={people} isHead={isHead} meId={me.data?.user.id} />
      {from ? <MoveClientDialog client={moving ? asCoachClient(moving) : null} from={from} coaches={people} onClose={() => setMoving(null)} /> : null}
      <ClientServicesDialog client={editingServices} onClose={() => setEditingServices(null)} />
      <ClientTagsDialog client={editingTags ? { id: editingTags.id, name: editingTags.name, tagNames: editingTags.tags } : null} onClose={() => setEditingTags(null)} />
      <ArchiveClientDialog client={archiving} onClose={() => setArchiving(null)} />
      <RestoreClientDialog client={restoring} coaches={people} isHead={isHead} onClose={() => setRestoring(null)} />
      <ExportDialog open={exporting} onOpenChange={setExporting} shown={clients} total={total} query={exportQuery.toString()} />
      <ManageTagsDialog open={managingTags} onOpenChange={setManagingTags} isHead={isHead} />
      <CancelInviteDialog client={cancelling} onClose={() => setCancelling(null)} />
      <ResentDialog result={renewed} onClose={() => setRenewed(null)} />
    </>
  )
}
