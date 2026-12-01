import { useState } from 'react'
import { ChevronLeft, Copy, Pencil, Settings2, Users } from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { ApiRequestError, type ProgramDetail } from '@/lib/api'
import { LEVEL_LABEL, summaryLabel } from './program-labels'
import { ArchiveProgramDialog, ProgramFormDialog, ProgramSettingsDialog } from './program-dialogs'
import { programFailureText } from './program-errors'
import { useCopyProgram, useProgram } from './program-queries'

// The program page: the header of board "04a · Program builder" (type, level, length, rhythm, active clients,
// name, description, Settings, Clients and Assign program). The week tabs and Day 1 to 7 columns are the next slice
// (P3); Clients and Assign program arrive with assigning (P4) and are shown disabled until then. A program the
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
  const [more, setMore] = useState(false)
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
                disabled
                title="Coming next: assigning programs"
              >
                <Users aria-hidden="true" className="size-4" />
                Clients · {p.activeClients}
              </Button>
              <Button
                variant="action"
                className="h-11 rounded-[0.875rem] font-extrabold"
                disabled
                title="Coming next: assigning programs"
              >
                Assign program
              </Button>
            </>
          )}
        </div>
      </header>

      {p.type === 'standard' ? (
        <nav aria-label="Weeks" className="flex flex-wrap gap-1.5">
          {p.weekList.map((w) => (
            <span
              key={w.weekNo}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-[0.8125rem] font-extrabold"
            >
              Week {w.weekNo}
              {w.name ? <span className="font-bold text-muted-foreground">{w.name}</span> : null}
            </span>
          ))}
        </nav>
      ) : null}

      <EmptyState title={p.type === 'live' ? 'The Live calendar comes next' : 'The week builder comes next'}>
        {p.type === 'live'
          ? 'Here you will plan workouts by calendar date; everyone on the program does the same workout on the same day.'
          : 'Here you will build Day 1 to 7 of each week: workouts, rest days, copy a week, and more.'}
      </EmptyState>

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
      <ProgramSettingsDialog programId={settingsOpen ? p.id : null} onClose={() => setSettingsOpen(false)} />
      <ArchiveProgramDialog
        program={archiving ? { id: p.id, name: p.name, activeClients: p.activeClients } : null}
        onClose={() => setArchiving(false)}
        onDone={onBack}
      />
    </div>
  )
}
