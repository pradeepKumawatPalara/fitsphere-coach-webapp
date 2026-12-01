import { useState } from 'react'
import { ChevronLeft, Copy, Pencil, Settings2, Users } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { ApiRequestError, type ProgramDetail } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import { useMe } from '@/features/auth/use-me'
import { AssignDialog, ProgramClientsDialog } from './assign-dialogs'
import { ProgramBuilder } from './program-builder'
import { LEVEL_LABEL, summaryLabel } from './program-labels'
import { ArchiveProgramDialog, ProgramFormDialog, ProgramSettingsDialog } from './program-dialogs'
import { programFailureText } from './program-errors'
import { useCopyProgram, useProgram, usePublishChanges, useUpdateProgram } from './program-queries'

// The program page: the header of board "04a · Program builder" (type, level, length, rhythm, active clients,
// name, description, Settings, Clients and Assign program). The week tabs and Day 1 to 7 columns are the next slice
// (now built: ProgramBuilder); Clients and Assign program arrive with assigning (P4) and are shown disabled until then. A program the
// caller cannot edit (a head coach's, seen by a coach, or a FitSphere template) opens read-only.

const pill = 'inline-flex h-6 items-center rounded-lg px-2 text-xs font-extrabold'

export function ProgramPage({
  programId,
  onBack,
  onOpen,
}: {
  programId: string
  onBack: () => void
  onOpen: (id: string) => void
}) {
  const query = useProgram(programId)

  if (query.isPending) return <LoadingState label="Loading program" />
  if (query.isError) {
    const missing = query.error instanceof ApiRequestError && query.error.status === 404
    return (
      <div className="flex flex-col gap-4">
        <BackLink onBack={onBack} />
        <ErrorState title={missing ? 'This program is not available' : 'We could not load the program'}>
          {missing ? 'It may have been removed, or it belongs to another coach.' : null}
          {missing ? null : (
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
              Retry
            </Button>
          )}
        </ErrorState>
      </div>
    )
  }
  return <ProgramView program={query.data.program} onBack={onBack} onOpen={onOpen} />
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex items-center gap-1 self-start rounded-md text-sm font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <ChevronLeft aria-hidden="true" className="size-4" strokeWidth={2.4} />
      Programs
    </button>
  )
}

function ProgramView({
  program: p,
  onBack,
  onOpen,
}: {
  program: ProgramDetail
  onBack: () => void
  onOpen: (id: string) => void
}) {
  const copy = useCopyProgram()
  const [editing, setEditing] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [clientsOpen, setClientsOpen] = useState(false)
  const [more, setMore] = useState(false)
  const me = useMe()
  const longText = (p.description?.length ?? 0) > 180

  async function doCopy() {
    try {
      const made = await copy.mutateAsync(p.id)
      toast.success(
        p.isTemplate ? `A copy of ${p.name} is ready to edit` : `Duplicated as ${made.program.name}`,
      )
      onOpen(made.program.id)
    } catch (error) {
      toast.error(programFailureText(error, 'We could not copy the program. Try again.'))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <BackLink onBack={onBack} />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-[48rem] flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-muted-foreground">
            <span className={`${pill} bg-field tracking-wide text-foreground`}>
              {p.type === 'live' ? 'LIVE' : 'STANDARD'}
            </span>
            <span className={`${pill} bg-field text-foreground`}>{LEVEL_LABEL[p.level]}</span>
            <span>{summaryLabel(p)}</span>
            <span aria-hidden="true">·</span>
            <span>{p.activeClients === 1 ? '1 active client' : `${p.activeClients} active clients`}</span>
            {p.isTemplate ? (
              <span className={`${pill} bg-accent text-accent-text`}>FitSphere template</span>
            ) : null}
            {!p.isTemplate && !p.canEdit ? (
              <span className={`${pill} bg-accent text-accent-text`}>View only</span>
            ) : null}
          </div>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight break-words">{p.name}</h1>
          {p.description ? (
            <p className="mt-1.5 text-[0.9375rem] leading-[1.375rem] text-muted-foreground">
              {longText && !more ? `${p.description.slice(0, 180).trimEnd()}… ` : `${p.description} `}
              {longText ? (
                <button
                  type="button"
                  aria-expanded={more}
                  onClick={() => setMore((v) => !v)}
                  className="font-extrabold text-accent-text hover:underline"
                >
                  {more ? 'Show less' : 'Show more'}
                </button>
              ) : null}
            </p>
          ) : null}
          {p.owner && !p.isTemplate ? (
            <p className="mt-1 text-xs text-muted-foreground">Created by {p.owner.name ?? 'a coach'}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.canEdit ? (
            <>
              <Button
                variant="outline"
                className="h-11 rounded-[0.875rem] font-extrabold"
                onClick={() => setEditing(true)}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Edit details
              </Button>
              <Button
                variant="outline"
                className="h-11 rounded-[0.875rem] font-extrabold"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings2 aria-hidden="true" className="size-4" />
                Settings
              </Button>
            </>
          ) : null}
          <Button
            variant="outline"
            className="h-11 rounded-[0.875rem] font-extrabold"
            disabled={copy.isPending}
            onClick={() => void doCopy()}
          >
            <Copy aria-hidden="true" className="size-4" />
            {p.isTemplate ? 'Use a copy' : 'Duplicate'}
          </Button>
          {p.isTemplate ? null : (
            <>
              <Button
                variant="outline"
                className="h-11 rounded-[0.875rem] font-extrabold"
                onClick={() => setClientsOpen(true)}
              >
                <Users aria-hidden="true" className="size-4" />
                Clients · {p.activeClients}
              </Button>
              <Button
                variant="action"
                className="h-11 rounded-[0.875rem] font-extrabold"
                disabled={p.archived}
                title={p.archived ? 'Restore the program to assign it' : undefined}
                onClick={() => setAssigning(true)}
              >
                Assign program
              </Button>
            </>
          )}
        </div>
      </header>

      {!p.isTemplate && p.canEdit && !p.archived ? <SyncBar program={p} /> : null}
      <ProgramBuilder program={p} />

      {p.canEdit ? (
        <div>
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => setArchiving(true)}
          >
            Archive program
          </Button>
        </div>
      ) : null}

      <ProgramFormDialog open={editing} onOpenChange={setEditing} program={p} />
      {p.isTemplate ? null : (
        <>
          <AssignDialog
            program={p}
            isHead={me.data?.team?.role === 'head_coach'}
            open={assigning}
            onOpenChange={setAssigning}
          />
          <ProgramClientsDialog program={p} open={clientsOpen} onOpenChange={setClientsOpen} />
        </>
      )}
      <ProgramSettingsDialog programId={settingsOpen ? p.id : null} onClose={() => setSettingsOpen(false)} />
      <ArchiveProgramDialog
        program={archiving ? { id: p.id, name: p.name, activeClients: p.activeClients } : null}
        onClose={() => setArchiving(false)}
        onDone={onBack}
      />
    </div>
  )
}

/** "Send my changes to assigned clients" and, when changes are waiting, "Publish changes" (CW-ADR-038). */
function SyncBar({ program: p }: { program: ProgramDetail }) {
  const update = useUpdateProgram()
  const publish = usePublishChanges(p.id)
  const waiting = p.syncToClients && p.pendingClients > 0
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-2.5',
        waiting ? 'border-primary bg-accent/50' : 'border-border bg-card',
      )}
    >
      <label className="flex cursor-pointer items-center gap-2 text-sm font-bold">
        <Switch
          checked={p.syncToClients}
          disabled={update.isPending}
          onCheckedChange={(on) =>
            update.mutate(
              { id: p.id, change: { syncToClients: on } },
              {
                onError: (e) =>
                  toast.error(programFailureText(e, 'We could not change the setting. Try again.')),
              },
            )
          }
          aria-describedby={`${p.id}-sync-help`}
        />
        Send my changes to assigned clients
      </label>
      <span id={`${p.id}-sync-help`} className="text-xs text-muted-foreground">
        {p.syncToClients
          ? "Changes reach clients' future days when you publish them. Days a client has done, or that you changed on their calendar, stay as they are."
          : 'Off: clients keep the workouts they were given.'}
      </span>
      {waiting ? (
        <span className="ml-auto flex items-center gap-2.5">
          <span role="status" className="text-sm font-extrabold">
            Changes not sent to {p.pendingClients === 1 ? '1 client' : `${p.pendingClients} clients`}
          </span>
          <Button
            variant="action"
            size="sm"
            disabled={publish.isPending}
            onClick={() =>
              publish.mutate(undefined, {
                onSuccess: (r) =>
                  toast.success(
                    r.updated === 1 ? 'Changes sent to 1 client' : `Changes sent to ${r.updated} clients`,
                  ),
                onError: (e) =>
                  toast.error(programFailureText(e, 'We could not send the changes. Try again.')),
              })
            }
          >
            {publish.isPending ? 'Publishing…' : 'Publish changes'}
          </Button>
        </span>
      ) : null}
    </div>
  )
}
