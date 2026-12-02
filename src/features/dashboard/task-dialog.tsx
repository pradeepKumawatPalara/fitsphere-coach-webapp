import { useId, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { X } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useClients } from '@/features/app/queries'
import { useDebouncedValue } from '@/features/clients/use-debounced-value'
import { ApiRequestError, type DashboardTask } from '@/lib/api'
import { isActiveClient } from './needs'
import { useAddTask, useEditTask } from './use-tasks'

// Add task and Edit task (board "01b" D, spec section 5.1): the task, a due date and, optionally, one of the
// caller's active clients, found by typing their name.

export const TASK_MAX = 300

const schema = z.object({
  text: z.string().trim().min(1, 'Write the task.').max(TASK_MAX, `Keep it to ${TASK_MAX} characters.`),
  dueDate: z.union([z.literal(''), z.iso.date('Choose a date.')]),
})
type Values = z.infer<typeof schema>
type PickedClient = { userId: string; name: string }

const errorText = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 404
    ? 'That client is no longer one of yours. Choose another or leave it empty.'
    : error instanceof ApiRequestError && error.status === 429
      ? 'Too many tasks at once. Wait a minute, then try again.'
      : 'We could not save the task. Try again.'

type Props = {
  /** Open the dialog: null to add a task, a task to edit it. Undefined keeps it closed. */
  editing: DashboardTask | null | undefined
  /** Today in the gym's time zone, the due date a new task starts with. */
  today: string
  onClose: () => void
}

export function TaskDialog({ editing, today, onClose }: Props) {
  const open = editing !== undefined
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit task' : 'Add task'}</DialogTitle>
          <DialogDescription>Only you see your tasks.</DialogDescription>
        </DialogHeader>
        {/* a new form each time the dialog opens, filled from the task being edited */}
        {open ? (
          <TaskForm key={editing?.id ?? 'new'} editing={editing} today={today} onClose={onClose} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function TaskForm({
  editing,
  today,
  onClose,
}: {
  editing: DashboardTask | null
  today: string
  onClose: () => void
}) {
  const add = useAddTask()
  const edit = useEditTask()
  const [client, setClient] = useState<PickedClient | null>(
    editing?.client ? { userId: editing.client.userId, name: editing.client.name ?? 'Unnamed client' } : null,
  )
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { text: editing?.text ?? '', dueDate: editing ? (editing.dueDate ?? '') : today },
  })
  const textId = useId()

  async function save(values: Values) {
    const input = {
      text: values.text,
      dueDate: values.dueDate === '' ? null : values.dueDate,
      clientId: client?.userId ?? null,
    }
    try {
      if (editing) {
        // a former client stays on the task unless the coach picks another one or removes it
        const keepFormer = editing.formerClient && client === null
        await edit.mutateAsync(
          keepFormer
            ? { id: editing.id, text: input.text, dueDate: input.dueDate }
            : { id: editing.id, ...input },
        )
        toast.success('Task saved')
      } else {
        await add.mutateAsync(input)
        toast.success('Task added')
      }
      onClose()
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  return (
    <form noValidate className="space-y-4" onSubmit={(e) => void handleSubmit(save)(e)}>
      <div className="space-y-1.5">
        <Label htmlFor={textId}>Task</Label>
        <Textarea
          id={textId}
          rows={3}
          maxLength={TASK_MAX}
          aria-invalid={errors.text ? true : undefined}
          aria-describedby={errors.text ? `${textId}-error` : undefined}
          {...register('text')}
        />
        {errors.text ? (
          <p id={`${textId}-error`} className="text-sm font-semibold text-destructive">
            {errors.text.message}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-3">
        <TextField label="Due date" type="date" error={errors.dueDate?.message} {...register('dueDate')} />
        <ClientPicker client={client} former={editing?.formerClient === true} onChange={setClient} />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          {editing ? 'Save' : 'Add task'}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** "Client (optional)": type a name, pick one of your active clients, or remove the one picked. */
function ClientPicker({
  client,
  former,
  onChange,
}: {
  client: PickedClient | null
  former: boolean
  onChange: (c: PickedClient | null) => void
}) {
  const [search, setSearch] = useState('')
  const q = useDebouncedValue(search).trim()
  const results = useClients({ search: q, status: 'active', coaches: [], tags: [], enabled: q.length > 0 }, 6)
  const matches = (results.data?.pages ?? []).flatMap((p) => p.clients).filter(isActiveClient)
  const inputId = useId()

  if (client) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm leading-none font-medium">Client (optional)</p>
        <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-field px-3 text-sm font-bold">
          <span className="min-w-0 flex-1 truncate">{client.name}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${client.name} from the task`}
            onClick={() => onChange(null)}
          >
            <X aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>Client (optional)</Label>
      <input
        id={inputId}
        type="search"
        autoComplete="off"
        placeholder={former ? 'Former client (type to change)' : 'Type a name…'}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      {q.length > 0 ? (
        <ul
          aria-label="Matching clients"
          className="max-h-48 overflow-auto rounded-md border border-border bg-popover p-1"
        >
          {results.isPending ? (
            <li className="px-2 py-1.5 text-sm text-muted-foreground">Searching…</li>
          ) : matches.length === 0 ? (
            <li className="px-2 py-1.5 text-sm text-muted-foreground">No client matches “{q}”.</li>
          ) : (
            matches.map((m) => {
              const name = m.name ?? 'Unnamed client'
              return (
                <li key={m.userId}>
                  <button
                    type="button"
                    className="w-full rounded-sm px-2 py-1.5 text-left text-sm font-semibold hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                    onClick={() => {
                      onChange({ userId: m.userId, name })
                      setSearch('')
                    }}
                  >
                    {name}
                  </button>
                </li>
              )
            })
          )}
        </ul>
      ) : null}
    </div>
  )
}
