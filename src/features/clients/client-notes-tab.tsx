import { useState } from 'react'
import { Pin, PinOff } from 'lucide-react'
import { toast } from 'sonner'

import { EmptyState, ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useMe } from '@/features/auth/use-me'
import { ApiRequestError, type ClientNote } from '@/lib/api'
import { useAddNote, useClient, useClientNotes, useDeleteNote, useUpdateNote } from './client-queries'

// "Check-ins and notes" tab (task D05.2, CW-ADR-035). Check-ins are not built yet; private notes are. A note is
// about the person and is read only by the coaches who can see this client: the client never sees it. Pinned
// notes come first. The author edits a note; the author or the head coach deletes it; anyone can pin.

const MAX = 2000
const when = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

const failureText = (error: unknown) =>
  error instanceof ApiRequestError && error.code === 'CLIENT_ARCHIVED'
    ? 'This client is archived. Restore them to change notes.'
    : error instanceof ApiRequestError && error.code === 'FORBIDDEN'
      ? 'Only the person who wrote a note can change its text.'
      : error instanceof ApiRequestError && error.status === 404
        ? 'That note or client is no longer there.'
        : 'We could not save that. Try again.'

export function ClientNotesTab({ clientId }: { clientId: string }) {
  const client = useClient(clientId)
  const notes = useClientNotes(clientId)
  const me = useMe()
  const isHead = me.data?.team?.role === 'head_coach'
  const archived = client.data?.client.status === 'archived'

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(22rem,1fr))] items-start gap-4">
      <section aria-label="Private notes" className="space-y-4 rounded-[1.375rem] border border-border bg-card p-6">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">Private notes</h2>
          <p className="mt-1 text-[0.8125rem] text-muted-foreground">Only you and the other coaches who can see this client read these. The client never sees them.</p>
        </div>

        {archived ? <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">This client is archived. Restore them to add or change notes.</p> : <Composer clientId={clientId} />}

        {notes.isPending ? (
          <LoadingState label="Loading notes" />
        ) : notes.isError ? (
          <ErrorState title="We could not load the notes">
            <Button variant="outline" size="sm" className="mt-2" onClick={() => void notes.refetch()}>
              Retry
            </Button>
          </ErrorState>
        ) : notes.data.notes.length === 0 ? (
          <EmptyState title="No notes yet">Write down what you want to remember about this client: injuries, preferences, how a session went.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {notes.data.notes.map((note) => (
              <NoteItem key={note.id} clientId={clientId} note={note} canDelete={note.mine || isHead} locked={archived === true} />
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Check-ins" className="space-y-2 rounded-[1.375rem] border border-border bg-card p-6">
        <h2 className="text-lg font-extrabold tracking-tight">Check-ins</h2>
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          <b className="text-foreground">Coming soon.</b> Check-in answers and photos from this client will show here.
        </p>
      </section>
    </div>
  )
}

function Composer({ clientId }: { clientId: string }) {
  const add = useAddNote(clientId)
  const [body, setBody] = useState('')
  const [pinned, setPinned] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const text = body.trim()

  async function submit() {
    setFailure(null)
    try {
      await add.mutateAsync({ body: text, pinned })
      setBody('')
      setPinned(false)
      toast.success('Note added')
    } catch (error) {
      setFailure(failureText(error))
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Label htmlFor="new-note">Add a private note</Label>
      <Textarea id="new-note" value={body} maxLength={MAX} rows={3} onChange={(e) => setBody(e.target.value)} placeholder="For example: Knee is sore on squats, keep the load light." />
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          Pin this note
        </label>
        <span className="text-xs text-muted-foreground">
          {body.length} / {MAX}
        </span>
        <Button type="submit" variant="action" className="ml-auto" disabled={text === '' || add.isPending}>
          {add.isPending ? 'Adding…' : 'Add note'}
        </Button>
      </div>
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
    </form>
  )
}

function NoteItem({ clientId, note, canDelete, locked }: { clientId: string; note: ClientNote; canDelete: boolean; locked: boolean }) {
  const update = useUpdateNote(clientId)
  const remove = useDeleteNote(clientId)
  const [mode, setMode] = useState<'view' | 'edit' | 'delete'>('view')
  const [draft, setDraft] = useState(note.body)
  const [failure, setFailure] = useState<string | null>(null)

  async function run(work: () => Promise<unknown>, done?: string) {
    setFailure(null)
    try {
      await work()
      if (done) toast.success(done)
      setMode('view')
    } catch (error) {
      setFailure(failureText(error))
    }
  }

  const author = note.author ? (note.mine ? 'You' : (note.author.name ?? 'A coach')) : 'A former coach'

  return (
    <li className={note.pinned ? 'space-y-2 rounded-2xl border border-primary bg-secondary p-4' : 'space-y-2 rounded-2xl border border-border p-4'}>
      {mode === 'edit' ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            void run(() => update.mutateAsync({ id: note.id, body: draft.trim() }), 'Note updated')
          }}
        >
          <Label htmlFor={`edit-${note.id}`}>Edit note</Label>
          <Textarea id={`edit-${note.id}`} value={draft} maxLength={MAX} rows={3} onChange={(e) => setDraft(e.target.value)} autoFocus />
          <div className="flex gap-2">
            <Button type="submit" variant="action" size="sm" disabled={draft.trim() === '' || update.isPending}>
              Save
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          {note.pinned ? (
            <p className="inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide text-accent-text uppercase">
              <Pin aria-hidden="true" className="size-3.5" />
              Pinned
            </p>
          ) : null}
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{note.body}</p>
          <p className="text-xs text-muted-foreground">
            {author} · {when(note.createdAt)}
            {note.editedAt ? ` · edited ${when(note.editedAt)}` : ''}
          </p>
        </>
      )}

      {mode === 'delete' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Delete this note? It cannot be undone.</span>
          <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={() => void run(() => remove.mutateAsync(note.id), 'Note deleted')}>
            Delete note
          </Button>
          <Button variant="outline" size="sm" onClick={() => setMode('view')}>
            Keep it
          </Button>
        </div>
      ) : mode === 'view' ? (
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" aria-pressed={note.pinned} disabled={locked || update.isPending} onClick={() => void run(() => update.mutateAsync({ id: note.id, pinned: !note.pinned }))}>
            {note.pinned ? <PinOff aria-hidden="true" className="size-4" /> : <Pin aria-hidden="true" className="size-4" />}
            {note.pinned ? 'Unpin' : 'Pin'}
          </Button>
          {note.mine ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={locked}
              onClick={() => {
                setDraft(note.body)
                setMode('edit')
              }}
            >
              Edit
            </Button>
          ) : null}
          {canDelete ? (
            <Button variant="ghost" size="sm" className="text-destructive" disabled={locked} onClick={() => setMode('delete')}>
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}

      {failure ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
    </li>
  )
}
