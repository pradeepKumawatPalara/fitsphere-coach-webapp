import { useId, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, ChevronRight, GripVertical, Link2, Link2Off, Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { WorkoutContent, WorkoutInput } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ExercisePicker } from './exercise-picker'
import { fieldsFor, type SetField } from './prescription'
import {
  EMPTY_SET,
  emptyExercise,
  letters,
  moveWithinBlock,
  problems,
  toDraft,
  toInput,
  type DraftExercise,
  type DraftSet,
  type WorkoutDraft,
} from './workout-draft'

// The workout editor of board "02d · Empty day … Workout": name; Coach's note, warm-up and cool-down open on click;
// exercise rows with the letter, the exercise (picked from the list only), the prescription for its type, each side,
// pattern and note; + Exercise and + Conditioning; Move up / down, drag, Link with next as superset / Unlink, Remove.
// Nothing is sent until Save; Cancel throws the working copy away. The program builder (P3) and the client calendar
// both mount it with their own save function (spec 5.5).

type Props = {
  /** The workout to edit; empty for a new one. */
  initial?: WorkoutContent | null | undefined
  /** The coach's weight unit (Settings). */
  weightUnit: 'kg' | 'lb'
  /** Shown on the gym's own exercises in the picker. */
  gymName: string
  /** Saves the whole workout. A thrown error keeps the editor open with a message. */
  onSave: (input: WorkoutInput) => Promise<void>
  onCancel: () => void
  /** A heading for screen readers, e.g. "Workout for Sun 29 Nov". */
  title?: string
  /** Drops the orange card (border, rounding, padding) so the editor sits flat in a panel that has its own frame, as in the calendar's workout drawer (board 02c). */
  flat?: boolean
}

const FIELD_LABEL: Record<SetField, (unit: 'kg' | 'lb') => string> = {
  reps: () => 'Reps',
  weight: (u) => `Weight (${u})`,
  rpe: () => 'RPE',
  tempo: () => 'Tempo',
  rest: () => 'Rest (s)',
  duration: () => 'Time (s)',
  distance: () => 'Distance (m)',
}
const FIELD_MODE: Record<SetField, 'numeric' | 'decimal' | 'text'> = {
  reps: 'numeric',
  weight: 'decimal',
  rpe: 'decimal',
  tempo: 'text',
  rest: 'numeric',
  duration: 'numeric',
  distance: 'numeric',
}

export function WorkoutEditor({ initial, weightUnit, gymName, onSave, onCancel, title, flat = false }: Props) {
  const [draft, setDraft] = useState<WorkoutDraft>(() => toDraft(initial, weightUnit))
  const [open, setOpen] = useState({
    note: Boolean(initial?.coachNote),
    warmup: Boolean(initial?.warmup),
    cooldown: Boolean(initial?.cooldown),
  })
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const headingId = useId()

  const labels = letters(draft.exercises)
  const issues = problems(draft)
  const rowIssue = (key: string) => (tried ? issues.find((p) => p.key === key)?.message : undefined)
  const generalIssues = tried ? issues.filter((p) => p.key === null) : []

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const patch = (key: string, change: Partial<DraftExercise>) =>
    setDraft((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? { ...e, ...change } : e)) }))

  function add(block: 'main' | 'conditioning') {
    const row = emptyExercise(block)
    setDraft((d) => ({ ...d, exercises: [...d.exercises, row] }))
    setFocusKey(row.key)
  }

  function move(key: string, step: -1 | 1) {
    setDraft((d) => {
      const next = moveWithinBlock(d.exercises, key, step)
      const name = d.exercises.find((e) => e.key === key)?.exercise?.name ?? 'Exercise'
      const at = letters(next)[next.findIndex((e) => e.key === key)]
      if (next !== d.exercises) setAnnounce(`${name} moved, now ${at ?? ''}`)
      return { ...d, exercises: next }
    })
  }

  function onDragEnd(block: 'main' | 'conditioning') {
    return (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id) return
      setDraft((d) => {
        const inBlock = d.exercises.filter((e) => e.block === block)
        const from = inBlock.findIndex((e) => e.key === active.id)
        const to = inBlock.findIndex((e) => e.key === over.id)
        if (from < 0 || to < 0) return d
        const moved = arrayMove(inBlock, from, to)
        // keep the other block's rows where they are, in order
        let n = 0
        return {
          ...d,
          exercises: d.exercises.map((e) => (e.block === block ? (moved[n++] as DraftExercise) : e)),
        }
      })
    }
  }

  async function save() {
    setTried(true)
    if (issues.length > 0) return
    setSaving(true)
    setFailure(null)
    try {
      await onSave(toInput(draft, weightUnit))
    } catch {
      setFailure('We could not save the workout. Your changes are still here; try again.')
    } finally {
      setSaving(false)
    }
  }

  const block = (b: 'main' | 'conditioning') =>
    draft.exercises.map((e, i) => ({ e, label: labels[i] ?? '' })).filter((x) => x.e.block === b)
  const main = block('main')
  const conditioning = block('conditioning')

  const rows = (list: typeof main, b: 'main' | 'conditioning') => (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd(b)}>
      <SortableContext items={list.map((x) => x.e.key)} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-2" aria-label={b === 'main' ? 'Exercises' : 'Conditioning'}>
          {list.map((x, i) => (
            <ExerciseRow
              key={x.e.key}
              row={x.e}
              label={x.label}
              first={i === 0}
              last={i === list.length - 1}
              unit={weightUnit}
              flat={flat}
              gymName={gymName}
              autoFocus={focusKey === x.e.key}
              issue={rowIssue(x.e.key)}
              onChange={(change) => patch(x.e.key, change)}
              onMove={(step) => move(x.e.key, step)}
              onRemove={() =>
                setDraft((d) => ({ ...d, exercises: d.exercises.filter((e) => e.key !== x.e.key) }))
              }
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )

  const toggle = (k: keyof typeof open, label: string) =>
    open[k] ? null : (
      <button
        type="button"
        onClick={() => setOpen((o) => ({ ...o, [k]: true }))}
        className="inline-flex items-center gap-1 self-start rounded-md text-[0.8125rem] font-extrabold text-accent-text hover:underline"
      >
        {label}
        <ChevronRight aria-hidden="true" className="size-3.5" />
      </button>
    )

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'flex flex-col gap-3',
        !flat && 'rounded-[1.375rem] border-[1.5px] border-primary bg-card p-4',
      )}
    >
      <h2 id={headingId} className="sr-only">
        {title ?? 'Edit workout'}
      </h2>
      <Input
        aria-label="Workout name"
        placeholder="Workout name, e.g. Upper A"
        value={draft.name}
        maxLength={80}
        onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
        className={cn('h-11 text-base font-extrabold', flat && 'border-0 bg-field')}
      />

      {open.note ? (
        <TextBlock
          flat={flat}
          accent
          label="Coach's note"
          value={draft.coachNote}
          onChange={(v) => setDraft((d) => ({ ...d, coachNote: v }))}
        />
      ) : null}
      {open.warmup ? (
        <TextBlock
          flat={flat}
          label="Warm-up"
          value={draft.warmup}
          onChange={(v) => setDraft((d) => ({ ...d, warmup: v }))}
        />
      ) : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {toggle('note', "Coach's note")}
        {toggle('warmup', 'Add warm-up')}
      </div>

      {main.length > 0 ? (
        rows(main, 'main')
      ) : (
        <p className="text-sm text-muted-foreground">
          No exercises yet. Add one from FitSphere's list or your gym's.
        </p>
      )}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => add('main')}>
          <Plus aria-hidden="true" className="size-4" />
          Exercise
        </Button>
      </div>

      {conditioning.length > 0 ? (
        <>
          <p className="text-[0.6875rem] font-extrabold tracking-wider text-muted-foreground uppercase">
            Conditioning
          </p>
          {rows(conditioning, 'conditioning')}
        </>
      ) : null}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => add('conditioning')}>
          <Plus aria-hidden="true" className="size-4" />
          Conditioning
        </Button>
      </div>

      {open.cooldown ? (
        <TextBlock
          flat={flat}
          label="Cool-down"
          value={draft.cooldown}
          onChange={(v) => setDraft((d) => ({ ...d, cooldown: v }))}
        />
      ) : null}
      {toggle('cooldown', 'Add cool-down')}

      <p aria-live="polite" className="sr-only">
        {announce}
      </p>
      {generalIssues.length > 0 || failure || (tried && issues.length > 0) ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive"
        >
          {failure ?? generalIssues[0]?.message ?? 'Fix the rows marked below before saving.'}
        </div>
      ) : null}
      <div
        className={cn(
          'flex justify-end gap-2 border-t border-border pt-3',
          // in the drawer the buttons stay in view while a long workout scrolls
          flat && 'sticky bottom-0 z-10 bg-popover pb-1',
        )}
      >
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button type="button" variant="action" onClick={() => void save()} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </section>
  )
}

function TextBlock({
  label,
  value,
  onChange,
  flat,
  accent,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  flat?: boolean
  /** The coach's note: an orange callout on board 02c; the warm-up and cool-down are grey bars. */
  accent?: boolean
}) {
  const id = useId()
  return (
    <div className={cn('space-y-1', flat && (accent ? 'rounded-2xl bg-accent p-3' : 'rounded-xl bg-field p-3'))}>
      <label
        htmlFor={id}
        className={cn(
          'text-xs font-extrabold tracking-wide text-muted-foreground uppercase',
          flat && accent && 'text-accent-text',
        )}
      >
        {label}
      </label>
      <Textarea
        id={id}
        rows={2}
        maxLength={1000}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(flat && 'border-0 bg-transparent px-0 shadow-none focus-visible:ring-0')}
      />
    </div>
  )
}

type RowProps = {
  row: DraftExercise
  label: string
  first: boolean
  last: boolean
  unit: 'kg' | 'lb'
  flat: boolean
  gymName: string
  autoFocus: boolean
  issue: string | undefined
  onChange: (change: Partial<DraftExercise>) => void
  onMove: (step: -1 | 1) => void
  onRemove: () => void
}

function ExerciseRow({
  row,
  label,
  first,
  last,
  unit,
  flat,
  gymName,
  autoFocus,
  issue,
  onChange,
  onMove,
  onRemove,
}: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: row.key })
  const issueId = useId()
  const name = row.exercise?.name ?? `row ${label}`
  const fields = fieldsFor(row.exercise?.logType)
  const iconBtn = 'size-8 text-muted-foreground'

  const setField = (index: number, field: SetField, value: string) => {
    const sets = row.sets.map((s, i) => (i === index ? { ...s, [field]: value } : s))
    onChange({ sets })
  }
  function setVary(vary: boolean) {
    if (vary) {
      const base = row.sets[0] ?? { ...EMPTY_SET }
      onChange({ vary, sets: Array.from({ length: row.count }, () => ({ ...base })) })
    } else {
      onChange({ vary, count: Math.max(1, row.sets.length), sets: [row.sets[0] ?? { ...EMPTY_SET }] })
    }
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'flex flex-col gap-2',
        // board 02c: a flat row under a line; the framed card is the editor's own look elsewhere
        flat ? 'border-t py-3.5' : 'rounded-2xl border bg-card p-3',
        issue ? 'border-destructive' : 'border-border',
        isDragging && 'z-10 bg-card shadow-lg',
      )}
      aria-describedby={issue ? issueId : undefined}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag ${name} to reorder`}
          className="flex size-8 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-field active:cursor-grabbing"
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
        <span
          aria-hidden="true"
          className={cn(
            'flex items-center justify-center px-1.5 text-xs font-extrabold',
            flat
              ? cn(
                  'h-[1.375rem] min-w-[1.625rem] rounded-md text-[0.6875rem]',
                  label.startsWith('B')
                    ? 'bg-av-cyan text-av-cyan-ink'
                    : label.startsWith('C')
                      ? 'bg-av-purple text-av-purple-ink'
                      : 'bg-av-pink text-av-pink-ink',
                )
              : 'h-6 min-w-7 rounded-lg bg-metric-training/15',
          )}
        >
          {label}
        </span>
        {row.exercise ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <b className={cn('truncate', flat ? 'text-[0.9375rem]' : 'text-sm')}>
              <span className="sr-only">{label} </span>
              {row.exercise.name}
            </b>
            <button
              type="button"
              onClick={() => onChange({ exercise: null })}
              className="text-xs font-bold text-accent-text hover:underline"
            >
              Change <span className="sr-only">{row.exercise.name}</span>
            </button>
          </div>
        ) : (
          <ExercisePicker
            label={`Exercise for row ${label}`}
            gymName={gymName}
            autoFocus={autoFocus}
            onPick={(ex) =>
              onChange({
                exercise: {
                  code: ex.code,
                  customId: ex.customId,
                  name: ex.name,
                  logType: ex.logType,
                  equipment: ex.equipment,
                },
                pattern: row.pattern || ex.pattern || '',
              })
            }
          />
        )}
        <div className="flex items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={iconBtn}
            disabled={first}
            onClick={() => onMove(-1)}
            aria-label={`Move ${name} up`}
          >
            <ArrowUp aria-hidden="true" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={iconBtn}
            disabled={last}
            onClick={() => onMove(1)}
            aria-label={`Move ${name} down`}
          >
            <ArrowDown aria-hidden="true" className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn(iconBtn, row.supersetWithNext && 'text-accent-text')}
            disabled={last}
            aria-pressed={row.supersetWithNext}
            onClick={() => onChange({ supersetWithNext: !row.supersetWithNext })}
            aria-label={
              row.supersetWithNext
                ? `Unlink ${name} from the next exercise`
                : `Link ${name} with the next exercise as a superset`
            }
          >
            {row.supersetWithNext ? (
              <Link2Off aria-hidden="true" className="size-4" />
            ) : (
              <Link2 aria-hidden="true" className="size-4" />
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn(iconBtn, 'hover:text-destructive')}
            onClick={onRemove}
            aria-label={`Remove ${name}`}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </div>

      {row.exercise ? (
        <>
          <fieldset className="m-0 border-0 p-0">
            <legend className="sr-only">Prescription for {name}</legend>
            {row.vary ? (
              <div className="flex flex-col gap-1.5">
                {row.sets.map((s, i) => (
                  <SetRow
                    key={i}
                    index={i}
                    set={s}
                    fields={fields}
                    unit={unit}
                    name={name}
                    flat={flat}
                    onField={(f, v) => setField(i, f, v)}
                  />
                ))}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={row.sets.length >= 20}
                    onClick={() => onChange({ sets: [...row.sets, { ...(row.sets.at(-1) ?? EMPTY_SET) }] })}
                  >
                    Add a set
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={row.sets.length <= 1}
                    onClick={() => onChange({ sets: row.sets.slice(0, -1) })}
                  >
                    Remove last set
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <SetsField name={name} flat={flat} count={row.count} onChange={(count) => onChange({ count })} />
                <SetRow
                  index={0}
                  set={row.sets[0] ?? EMPTY_SET}
                  fields={fields}
                  unit={unit}
                  name={name}
                  flat={flat}
                  bare
                  onField={(f, v) => setField(0, f, v)}
                />
              </div>
            )}
          </fieldset>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[0.8125rem]">
            <label className="flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={row.vary}
                onChange={(e) => setVary(e.target.checked)}
                className="size-4 accent-primary"
              />
              Vary by set <span className="sr-only">for {name}</span>
            </label>
            <label className="flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={row.perSide}
                onChange={(e) => onChange({ perSide: e.target.checked })}
                className="size-4 accent-primary"
              />
              Each side <span className="sr-only">for {name}</span>
            </label>
            <label className="flex min-w-[10rem] flex-1 items-center gap-1.5">
              <span className="font-semibold text-muted-foreground">Pattern</span>
              <Input
                value={row.pattern}
                maxLength={40}
                placeholder="e.g. Squat"
                onChange={(e) => onChange({ pattern: e.target.value })}
                className={cn('h-8', flat && 'border-0 bg-field')}
                aria-label={`Movement pattern for ${name}`}
              />
            </label>
            <label className="flex min-w-[12rem] flex-[2] items-center gap-1.5">
              <span className="font-semibold text-muted-foreground">Note</span>
              <Input
                value={row.note}
                maxLength={500}
                placeholder="Optional"
                onChange={(e) => onChange({ note: e.target.value })}
                className={cn('h-8', flat && 'border-0 bg-field')}
                aria-label={`Note for ${name}`}
              />
            </label>
          </div>
        </>
      ) : null}
      {issue ? (
        <p id={issueId} className="text-sm font-semibold text-destructive">
          {issue}
        </p>
      ) : null}
    </li>
  )
}

/** The number of sets: can be emptied while typing; keeps the last valid number (1 to 20). */
function SetsField({
  name,
  count,
  onChange,
  flat,
}: {
  name: string
  count: number
  onChange: (count: number) => void
  flat: boolean
}) {
  const [text, setText] = useState(String(count))
  return (
    <NumberField
      label="Sets"
      name={name}
      flat={flat}
      value={text}
      onChange={(v) => {
        setText(v)
        const n = Number.parseInt(v, 10)
        if (Number.isInteger(n) && n >= 1 && n <= 20) onChange(n)
      }}
    />
  )
}

function NumberField({
  label,
  name,
  value,
  onChange,
  flat,
  mode = 'numeric',
}: {
  label: string
  name: string
  value: string
  onChange: (v: string) => void
  flat: boolean
  mode?: 'numeric' | 'decimal' | 'text'
}) {
  const id = useId()
  return (
    <div className="flex w-[5.5rem] flex-col gap-1">
      <label
        htmlFor={id}
        className="text-[0.6875rem] font-extrabold tracking-wide text-muted-foreground uppercase"
      >
        {label} <span className="sr-only">for {name}</span>
      </label>
      <Input
        id={id}
        inputMode={mode}
        value={value}
        maxLength={mode === 'text' ? 10 : 7}
        onChange={(e) => onChange(e.target.value)}
        // board 02c: the set cells are grey boxes without a line
        className={cn('h-9', flat && 'border-0 bg-field')}
      />
    </div>
  )
}

function SetRow({
  index,
  set,
  fields,
  unit,
  name,
  bare,
  flat,
  onField,
}: {
  index: number
  set: DraftSet
  fields: SetField[]
  unit: 'kg' | 'lb'
  name: string
  bare?: boolean
  flat: boolean
  onField: (f: SetField, v: string) => void
}) {
  const items = fields.map((f) => (
    <NumberField
      key={f}
      label={FIELD_LABEL[f](unit)}
      name={bare ? name : `${name}, set ${index + 1}`}
      flat={flat}
      mode={FIELD_MODE[f]}
      value={set[f]}
      onChange={(v) => onField(f, v)}
    />
  ))
  if (bare) return <>{items}</>
  return (
    <div className="flex flex-wrap items-end gap-2">
      <span className="w-12 pb-2 text-xs font-extrabold text-muted-foreground">Set {index + 1}</span>
      {items}
    </div>
  )
}
