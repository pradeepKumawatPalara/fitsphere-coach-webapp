import { useState } from 'react'
import { Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useClientTags } from '@/features/app/queries'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useCreateTag } from './client-queries'

// Choose which of the gym's tags a client has, or make a new one. Used by the "Edit tags" dialog.
// `value` is a list of tag ids; the caller saves it.

export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const tags = useClientTags()
  const create = useCreateTag()
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  async function add() {
    const trimmed = name.trim()
    if (!trimmed) return
    setProblem(null)
    try {
      const { tag } = await create.mutateAsync(trimmed)
      onChange([...value, tag.id])
      setName('')
    } catch (error) {
      setProblem(
        error instanceof ApiRequestError && error.code === 'TAG_EXISTS'
          ? 'A tag with that name already exists. Tick it in the list.'
          : error instanceof ApiRequestError && error.code === 'VALIDATION_FAILED'
            ? 'Use 1 to 40 characters.'
            : 'We could not add the tag. Try again.',
      )
    }
  }

  const list = tags.data?.tags ?? []
  return (
    <div className="space-y-3">
      {tags.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading tags
        </p>
      ) : tags.isError ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          We could not load the tags.{' '}
          <button type="button" className="underline" onClick={() => void tags.refetch()}>
            Retry
          </button>
        </p>
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tags yet. Add the first one below.</p>
      ) : (
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Tags</legend>
          {list.map((tag) => {
            const on = value.includes(tag.id)
            return (
              <label
                key={tag.id}
                className={cn(
                  'inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-[0.8125rem] font-bold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                  on ? 'border-primary bg-secondary text-accent-text' : 'border-border text-muted-foreground',
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => onChange(on ? value.filter((id) => id !== tag.id) : [...value, tag.id])}
                />
                {on ? '✓ ' : ''}
                {tag.name}
              </label>
            )
          })}
        </fieldset>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <div className="flex-1 space-y-1.5">
          <Label htmlFor="new-tag">New tag</Label>
          <Input id="new-tag" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="For example: Competition prep" aria-describedby={problem ? 'new-tag-problem' : undefined} />
        </div>
        <Button type="submit" variant="outline" disabled={name.trim() === '' || create.isPending}>
          <Plus aria-hidden="true" className="size-4" />
          Add tag
        </Button>
      </form>
      {problem ? (
        <p id="new-tag-problem" role="alert" className="text-sm font-semibold text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  )
}
