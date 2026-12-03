import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

// The small form that opens inside a day (board "02d · Adding to an empty day", steps 2 and 3): a workout's name
// and coach's note, or a rest day's note. The exercises of a workout are added in the workout editor.

export type EntryFormValues = { title: string; note: string }

export function EntryForm({
  kind,
  initial,
  clientName,
  onSave,
  onCancel,
}: {
  kind: 'workout' | 'rest'
  initial?: Partial<EntryFormValues>
  clientName?: string
  onSave: (values: EntryFormValues) => Promise<boolean>
  onCancel: () => void
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [note, setNote] = useState(initial?.note ?? '')
  const [busy, setBusy] = useState(false)
  const titleId = useId()
  const noteId = useId()
  const editing = initial !== undefined

  async function submit(event: React.SyntheticEvent) {
    event.preventDefault()
    setBusy(true)
    const ok = await onSave({ title: title.trim(), note: note.trim() })
    setBusy(false)
    if (ok) onCancel()
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      aria-label={kind === 'rest' ? 'Rest day' : 'Workout'}
      className="flex flex-col gap-2 rounded-2xl border-2 border-primary bg-card p-2.5"
    >
      {kind === 'workout' ? (
        <>
          <label htmlFor={titleId} className="sr-only">
            Workout name
          </label>
          <Input
            id={titleId}
            autoFocus
            value={title}
            maxLength={80}
            placeholder="Workout name"
            onChange={(e) => setTitle(e.target.value)}
            className="h-[2.125rem] text-[0.8125rem] font-extrabold"
          />
        </>
      ) : (
        <b className="text-[0.8125rem]">Rest day</b>
      )}
      <label
        htmlFor={noteId}
        className="text-[0.625rem] font-extrabold tracking-wider text-muted-foreground uppercase"
      >
        {kind === 'rest' ? `Note for ${clientName ?? 'the client'} (optional)` : "Coach's note (optional)"}
      </label>
      <Textarea
        id={noteId}
        autoFocus={kind === 'rest'}
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        className="h-16 resize-none bg-field text-xs"
      />
      {!editing ? (
        <span className="text-xs text-muted-foreground">
          {kind === 'workout'
            ? 'Saved as a draft the client cannot see. Add the exercises in the workout editor, then publish it.'
            : 'Saved as a draft the client cannot see until you publish it.'}
        </span>
      ) : null}
      {/* a day cell can be narrow: the buttons share the row and wrap rather than run out of the card */}
      <div className="flex flex-wrap gap-1.5">
        <Button type="submit" size="sm" className="flex-auto" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-auto"
          onClick={onCancel}
          disabled={busy}
        >
          Cancel
        </Button>
      </div>
    </form>
  )
}
