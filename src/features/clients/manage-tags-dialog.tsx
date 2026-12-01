import { useState } from 'react'
import { toast } from 'sonner'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useClientTags } from '@/features/app/queries'
import { ApiRequestError, type ClientTag } from '@/lib/api'
import { useCreateTag, useDeleteTag, useRenameTag } from './client-queries'

// "Manage tags" on the Clients page (CW-ADR-034). Everyone can add a tag; only the head coach renames or
// deletes one (the API enforces it, the buttons are just not shown to a coach). Deleting removes the tag from
// every client, so it asks first and says how many.

const problemText = (error: unknown) =>
  error instanceof ApiRequestError && error.code === 'TAG_EXISTS'
    ? 'A tag with that name already exists.'
    : error instanceof ApiRequestError && error.code === 'VALIDATION_FAILED'
      ? 'Use 1 to 40 characters.'
      : 'We could not save that. Try again.'

export function ManageTagsDialog({ open, onOpenChange, isHead }: { open: boolean; onOpenChange: (open: boolean) => void; isHead: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto">{open ? <Body isHead={isHead} onClose={() => onOpenChange(false)} /> : null}</DialogContent>
    </Dialog>
  )
}

function Body({ isHead, onClose }: { isHead: boolean; onClose: () => void }) {
  const tags = useClientTags()
  const create = useCreateTag()
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  async function add() {
    const trimmed = name.trim()
    if (!trimmed) return
    setProblem(null)
    try {
      await create.mutateAsync(trimmed)
      setName('')
      toast.success(`Tag "${trimmed}" added`)
    } catch (error) {
      setProblem(problemText(error))
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Manage tags</DialogTitle>
        <DialogDescription>
          Tags are shared by your whole gym.{' '}
          {isHead ? 'You can rename or delete them.' : 'Only the head coach can rename or delete a tag.'} To put a tag on a client, use Edit tags in their ⋯ menu.
        </DialogDescription>
      </DialogHeader>

      {tags.isPending ? (
        <LoadingState label="Loading tags" />
      ) : tags.isError ? (
        <ErrorState title="We could not load the tags">
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void tags.refetch()}>
            Retry
          </Button>
        </ErrorState>
      ) : tags.data.tags.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No tags yet. Add the first one below.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {tags.data.tags.map((tag) => (
            <TagRow key={tag.id} tag={tag} isHead={isHead} />
          ))}
        </ul>
      )}

      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="manage-new-tag">New tag</Label>
          <Input id="manage-new-tag" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="For example: Competition prep" />
        </div>
        <Button type="submit" variant="action" disabled={name.trim() === '' || create.isPending}>
          Add tag
        </Button>
      </form>
      {problem ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {problem}
        </p>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </>
  )
}

function TagRow({ tag, isHead }: { tag: ClientTag; isHead: boolean }) {
  const rename = useRenameTag()
  const remove = useDeleteTag()
  const [mode, setMode] = useState<'view' | 'rename' | 'delete'>('view')
  const [draft, setDraft] = useState(tag.name)
  const [problem, setProblem] = useState<string | null>(null)

  async function save() {
    const trimmed = draft.trim()
    if (!trimmed || trimmed === tag.name) return setMode('view')
    setProblem(null)
    try {
      await rename.mutateAsync({ id: tag.id, name: trimmed })
      toast.success('Tag renamed')
      setMode('view')
    } catch (error) {
      setProblem(problemText(error))
    }
  }

  async function confirmDelete() {
    setProblem(null)
    try {
      await remove.mutateAsync(tag.id)
      toast.success(`Tag "${tag.name}" deleted`)
    } catch {
      setProblem('We could not delete the tag. Try again.')
    }
  }

  if (mode === 'rename') {
    return (
      <li className="space-y-2 p-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor={`rename-${tag.id}`}>New name for {tag.name}</Label>
            <Input id={`rename-${tag.id}`} value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} autoFocus />
          </div>
          <Button type="submit" variant="action" size="sm" disabled={rename.isPending}>
            Save
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setMode('view')}>
            Cancel
          </Button>
        </form>
        {problem ? (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {problem}
          </p>
        ) : null}
      </li>
    )
  }

  if (mode === 'delete') {
    return (
      <li className="space-y-2 p-3">
        <p className="text-sm">
          Delete <b>{tag.name}</b>?{' '}
          {tag.clientCount > 0 ? `It will be removed from ${tag.clientCount} ${tag.clientCount === 1 ? 'client' : 'clients'}.` : 'No client has it.'} This cannot be undone.
        </p>
        <div className="flex gap-2">
          <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={() => void confirmDelete()}>
            {remove.isPending ? 'Deleting…' : `Delete ${tag.name}`}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setMode('view')}>
            Keep it
          </Button>
        </div>
        {problem ? (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {problem}
          </p>
        ) : null}
      </li>
    )
  }

  return (
    <li className="flex items-center gap-2 p-3">
      <span className="flex-1 text-sm font-bold">{tag.name}</span>
      <span className="text-xs font-bold text-muted-foreground">{tag.clientCount === 1 ? '1 client' : `${tag.clientCount} clients`}</span>
      {isHead ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Rename ${tag.name}`}
            onClick={() => {
              setDraft(tag.name)
              setMode('rename')
            }}
          >
            Rename
          </Button>
          <Button variant="ghost" size="sm" aria-label={`Delete ${tag.name}`} className="text-destructive" onClick={() => setMode('delete')}>
            Delete
          </Button>
        </>
      ) : null}
    </li>
  )
}
