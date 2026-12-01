import { useId, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Controller, useForm } from 'react-hook-form'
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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import type { ProgramDetail, ProgramLevel, ProgramSettings, ProgramType } from '@/lib/api'
import { cn } from '@/lib/utils'
import { programFailureText } from './program-errors'
import { LEVEL_LABEL, PAST_OPTIONS, UPCOMING_OPTIONS } from './program-labels'
import {
  useArchiveProgram,
  useCreateProgram,
  useProgram,
  useRestoreProgram,
  useUpdateProgram,
} from './program-queries'

// Dialogs of board "04b · Programs": A Add program (also used, without the type, as Edit details) and C Program
// settings. The archive confirmation and its Undo toast are not on a board.

const failureText = programFailureText

function Failure({ text }: { text: string | null }) {
  return text ? (
    <p
      role="alert"
      className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
    >
      {text}
    </p>
  ) : null
}

// ---- A · Add program / Edit details ----

const programSchema = z.object({
  name: z.string().trim().min(1, 'Give the program a name.').max(80, 'Use 80 characters or fewer.'),
  description: z.string().trim().max(1000, 'Use 1000 characters or fewer.'),
  type: z.enum(['standard', 'live']),
  level: z.enum(['beginner', 'intermediate', 'advanced', 'all']),
})
type ProgramValues = z.infer<typeof programSchema>

const TYPES: ReadonlyArray<{ value: ProgramType; label: string; text: string }> = [
  {
    value: 'standard',
    label: 'Standard',
    text: 'Days, not dates. Each client starts at Day 1 on their own start date and it ends after the last day.',
  },
  {
    value: 'live',
    label: 'Live',
    text: 'Calendar dates. Everyone does the same workout on the same day; new clients join today.',
  },
]
const LEVELS: ProgramLevel[] = ['beginner', 'intermediate', 'advanced', 'all']

type FormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Without a program: Add program. With one: Edit details (no type). */
  program?: ProgramDetail | undefined
  /** After Add program: open the new program. */
  onCreated?: (program: ProgramDetail) => void
}

export function ProgramFormDialog({ open, onOpenChange, ...rest }: FormProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-[36rem]">
        {open ? <ProgramFormBody onClose={() => onOpenChange(false)} {...rest} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function ProgramFormBody({
  program,
  onCreated,
  onClose,
}: Omit<FormProps, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const create = useCreateProgram()
  const update = useUpdateProgram()
  const [failure, setFailure] = useState<string | null>(null)
  const descriptionId = useId()
  const editing = program !== undefined
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProgramValues>({
    resolver: zodResolver(programSchema),
    defaultValues: {
      name: program?.name ?? '',
      description: program?.description ?? '',
      type: program?.type ?? 'standard',
      level: program?.level ?? 'all',
    },
  })

  async function onSubmit(values: ProgramValues) {
    setFailure(null)
    try {
      if (program) {
        await update.mutateAsync({
          id: program.id,
          change: { name: values.name, description: values.description || null, level: values.level },
        })
        toast.success('Program saved')
        onClose()
      } else {
        const created = await create.mutateAsync({
          name: values.name,
          ...(values.description ? { description: values.description } : {}),
          type: values.type,
          level: values.level,
        })
        onClose()
        onCreated?.(created.program)
      }
    } catch (error) {
      setFailure(
        failureText(
          error,
          editing
            ? 'We could not save the program. Try again.'
            : 'We could not create the program. Try again.',
        ),
      )
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{editing ? 'Edit details' : 'Add program'}</DialogTitle>
        <DialogDescription>
          {editing
            ? 'Name, description and level. The type stays as it was created.'
            : 'Build once, give to many clients.'}
        </DialogDescription>
      </DialogHeader>
      <TextField
        label="Name"
        maxLength={80}
        autoComplete="off"
        error={errors.name?.message}
        {...register('name')}
      />
      <div className="space-y-1.5">
        <Label htmlFor={descriptionId}>Description</Label>
        <Textarea
          id={descriptionId}
          rows={3}
          maxLength={1000}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={errors.description ? `${descriptionId}-error` : undefined}
          {...register('description')}
        />
        {errors.description ? (
          <p id={`${descriptionId}-error`} className="text-sm font-semibold text-destructive">
            {errors.description.message}
          </p>
        ) : null}
      </div>
      {editing ? null : (
        <Controller
          control={control}
          name="type"
          render={({ field }) => (
            <fieldset className="m-0 space-y-2 border-0 p-0">
              <legend className="mb-2 p-0 text-sm font-medium">Type</legend>
              <div className="grid grid-cols-2 gap-2.5">
                {TYPES.map((t) => (
                  <label
                    key={t.value}
                    className={cn(
                      'flex cursor-pointer flex-col gap-1 rounded-2xl p-3.5 text-[0.8125rem] leading-[1.125rem]',
                      field.value === t.value
                        ? 'border-2 border-primary bg-accent/60'
                        : 'border border-border',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={field.name}
                        value={t.value}
                        checked={field.value === t.value}
                        onChange={() => field.onChange(t.value)}
                        className="size-[1.125rem] accent-primary"
                      />
                      <b className="text-[0.9375rem]">{t.label}</b>
                    </span>
                    <span className="text-muted-foreground">{t.text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        />
      )}
      <Controller
        control={control}
        name="level"
        render={({ field }) => (
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 text-sm font-medium">Level</legend>
            <div className="flex flex-wrap gap-2">
              {LEVELS.map((l) => (
                <label
                  key={l}
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center rounded-full border px-3.5 text-[0.8125rem] font-bold has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
                    field.value === l
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card',
                  )}
                >
                  <input
                    type="radio"
                    name={field.name}
                    value={l}
                    checked={field.value === l}
                    onChange={() => field.onChange(l)}
                    className="sr-only"
                  />
                  {l === 'all' ? 'All' : LEVEL_LABEL[l]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      />
      <Failure text={failure} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          {isSubmitting ? (editing ? 'Saving…' : 'Creating…') : editing ? 'Save' : 'Create and add workouts'}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ---- C · Program settings ----

const selectClass =
  'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'
const encode = (v: number | null) => (v === null ? 'all' : String(v))
const decode = (v: string) => (v === 'all' ? null : Number(v))

/** Opens for one program id; loads the program so it works from a card too. */
export function ProgramSettingsDialog({
  programId,
  onClose,
}: {
  programId: string | null
  onClose: () => void
}) {
  return (
    <Dialog open={programId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[32rem]">
        {programId ? <SettingsLoader programId={programId} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function SettingsLoader({ programId, onClose }: { programId: string; onClose: () => void }) {
  const query = useProgram(programId)
  if (query.data) return <SettingsBody program={query.data.program} onClose={onClose} />
  return (
    <>
      <DialogHeader>
        <DialogTitle>Program settings</DialogTitle>
        <DialogDescription>
          {query.isError ? 'We could not load the settings.' : 'Loading the settings…'}
        </DialogDescription>
      </DialogHeader>
      {query.isError ? (
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button variant="action" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </DialogFooter>
      ) : null}
    </>
  )
}

function SettingsBody({ program, onClose }: { program: ProgramDetail; onClose: () => void }) {
  const update = useUpdateProgram()
  const [values, setValues] = useState<ProgramSettings>(program.settings)
  const [failure, setFailure] = useState<string | null>(null)
  const pastId = useId()
  const upcomingId = useId()
  const set = <K extends keyof ProgramSettings>(key: K, value: ProgramSettings[K]) =>
    setValues((v) => ({ ...v, [key]: value }))

  async function save() {
    setFailure(null)
    try {
      await update.mutateAsync({ id: program.id, change: values })
      toast.success('Settings saved')
      onClose()
    } catch (error) {
      setFailure(failureText(error, 'We could not save the settings. Try again.'))
    }
  }

  const toggles: ReadonlyArray<{
    key: 'clientsCanComment' | 'clientsCanMessageCoach' | 'clientsCanUploadVideos'
    title: string
    text: string
  }> = [
    { key: 'clientsCanComment', title: 'Clients can comment', text: 'On workouts and results' },
    {
      key: 'clientsCanMessageCoach',
      title: 'Clients can message the coach',
      text: 'Turn off for hands-off programs',
    },
    { key: 'clientsCanUploadVideos', title: 'Clients can upload videos', text: 'Form checks on sets' },
  ]

  return (
    <>
      <DialogHeader>
        <DialogTitle>Program settings</DialogTitle>
        <DialogDescription>Apply to every client on this program.</DialogDescription>
      </DialogHeader>
      <div>
        {toggles.map((t) => (
          <div key={t.key} className="flex items-center gap-3 border-t border-border py-2.5">
            <label htmlFor={`${program.id}-${t.key}`} className="flex-1 cursor-pointer">
              <b className="block text-sm">{t.title}</b>
              <span className="text-xs text-muted-foreground">{t.text}</span>
            </label>
            <Switch
              id={`${program.id}-${t.key}`}
              checked={values[t.key]}
              onCheckedChange={(on) => set(t.key, on)}
            />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1.5">
          <Label htmlFor={pastId}>Show past workouts</Label>
          <select
            id={pastId}
            className={selectClass}
            value={encode(values.showPastDays)}
            onChange={(e) => set('showPastDays', decode(e.target.value))}
          >
            {PAST_OPTIONS.map((o) => (
              <option key={encode(o.value)} value={encode(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={upcomingId}>Show upcoming</Label>
          <select
            id={upcomingId}
            className={selectClass}
            value={encode(values.showUpcomingDays)}
            onChange={(e) => set('showUpcomingDays', decode(e.target.value))}
          >
            {UPCOMING_OPTIONS.map((o) => (
              <option key={encode(o.value)} value={encode(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        These reach clients' apps once the program is assigned (coming next).
      </p>
      <Failure text={failure} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="action" disabled={update.isPending} onClick={() => void save()}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  )
}

// ---- Archive, with Undo ----

export type ProgramTarget = { id: string; name: string; activeClients: number }

export function ArchiveProgramDialog({
  program,
  onClose,
  onDone,
}: {
  program: ProgramTarget | null
  onClose: () => void
  onDone?: () => void
}) {
  const archive = useArchiveProgram()
  const restore = useRestoreProgram()
  const [failure, setFailure] = useState<string | null>(null)

  function close() {
    setFailure(null)
    onClose()
  }

  async function confirm() {
    if (!program) return
    setFailure(null)
    try {
      await archive.mutateAsync(program.id)
      const { id, name } = program
      toast.success(`${name} archived`, {
        action: {
          label: 'Undo',
          onClick: () => {
            restore.mutate(id, {
              onSuccess: () => toast.success(`${name} restored`),
              onError: () => toast.error('We could not restore the program. Try again.'),
            })
          },
        },
      })
      close()
      onDone?.()
    } catch (error) {
      setFailure(failureText(error, 'We could not archive the program. Try again.'))
    }
  }

  return (
    <Dialog open={program !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {program?.name}?</DialogTitle>
          <DialogDescription>
            It leaves the Programs list. Its weeks and workouts are kept
            {program && program.activeClients > 0
              ? `, and the ${program.activeClients} clients on it keep their calendars`
              : ''}
            . Nothing is deleted.
          </DialogDescription>
        </DialogHeader>
        <Failure text={failure} />
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Keep it
          </Button>
          <Button variant="destructive" disabled={archive.isPending} onClick={() => void confirm()}>
            {archive.isPending ? 'Archiving…' : 'Archive program'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
