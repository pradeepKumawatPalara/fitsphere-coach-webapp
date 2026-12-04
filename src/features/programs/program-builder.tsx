import { useMemo, useState } from 'react'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  GripVertical,
  MoveRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useSettings } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { prescriptionText } from '@/features/workouts/prescription'
import { contentToInput } from '@/features/workouts/workout-draft'
import { WorkoutEditor } from '@/features/workouts/workout-editor'
import type { ProgramDayItem, ProgramDetail, WorkoutInput } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useBuilderActions, useProgramDays, type DayPlace } from './builder-queries'
import { programFailureText } from './program-errors'

// The program builder of board "04a · Program builder" (Programs slice P3, spec section 6). Standard: week tabs and
// Day 1–7 columns. Live: the seven days of one calendar week with ‹ › and This week. Each day: workout cards and rest
// days; an add menu (Workout, Rest day, Paste); a toolbar on hover or keyboard focus (Edit, Move to another day, Copy,
// Delete with Undo, Select); drag to another day (Move to another day is the non-drag way, WCAG 2.5.7). The workout
// editor opens in a side panel: a day column is too narrow for it at 1280 px (a change from the board's inline
// editor). Read-only for anyone who cannot edit the program, and for FitSphere templates.

type Column = { key: string; label: string; sub: string | null; place: DayPlace }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (day: string, n: number) => iso(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000))
function mondayOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`)
  return addDays(day, -((d.getUTCDay() + 6) % 7))
}
const dayName = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts })
const placeKey = (p: DayPlace) => ('date' in p ? p.date : `w${p.weekNo}d${p.dayNo}`)
const itemPlace = (i: ProgramDayItem): DayPlace =>
  i.date ? { date: i.date } : { weekNo: i.weekNo ?? 1, dayNo: i.dayNo ?? 1 }

type Editing = { kind: 'new'; column: Column } | { kind: 'edit'; item: ProgramDayItem; column: Column }
type RestEditing = { kind: 'new'; column: Column } | { kind: 'edit'; item: ProgramDayItem }

export function ProgramBuilder({ program }: { program: ProgramDetail }) {
  const standard = program.type === 'standard'
  const readOnly = !program.canEdit || program.archived
  const weeks = program.weekList
  const [week, setWeek] = useState(1)
  const currentWeek = weeks.some((w) => w.weekNo === week) ? week : (weeks[0]?.weekNo ?? 1)
  const [weekStart, setWeekStart] = useState(() => mondayOf(iso(new Date())))
  const days = useProgramDays(
    program.id,
    standard ? { week: currentWeek } : { from: weekStart, to: addDays(weekStart, 6) },
  )
  const actions = useBuilderActions(program.id)
  const settings = useSettings()
  const me = useMe()
  const unit = settings.data?.weightUnit ?? 'kg'

  const [clipboard, setClipboard] = useState<string[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Editing | null>(null)
  const [resting, setResting] = useState<RestEditing | null>(null)
  const [moving, setMoving] = useState<ProgramDayItem | null>(null)
  const [weekDialog, setWeekDialog] = useState<'rename' | 'copy' | 'delete' | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const columns: Column[] = useMemo(
    () =>
      standard
        ? Array.from({ length: 7 }, (_, i) => ({
            key: placeKey({ weekNo: currentWeek, dayNo: i + 1 }),
            label: `Day ${i + 1}`,
            sub: null,
            place: { weekNo: currentWeek, dayNo: i + 1 },
          }))
        : Array.from({ length: 7 }, (_, i) => {
            const date = addDays(weekStart, i)
            return {
              key: date,
              label: dayName(date, { weekday: 'short' }),
              sub: dayName(date, { day: 'numeric', month: 'short' }),
              place: { date },
            }
          }),
    [standard, currentWeek, weekStart],
  )
  const items = useMemo(() => days.data?.items ?? [], [days.data])
  const byColumn = useMemo(() => {
    const m = new Map<string, ProgramDayItem[]>()
    for (const it of items) m.set(placeKey(itemPlace(it)), [...(m.get(placeKey(itemPlace(it))) ?? []), it])
    return m
  }, [items])

  const fail = (fallback: string) => (error: unknown) => toast.error(programFailureText(error, fallback))
  const nameOf = (i: ProgramDayItem) => (i.type === 'rest' ? 'Rest day' : (i.workout?.name ?? 'Workout'))

  /** Puts an item back as it was (Undo after a delete). */
  function restore(item: ProgramDayItem) {
    const place = itemPlace(item)
    const body =
      item.type === 'workout' && item.workout
        ? {
            ...place,
            position: item.position,
            type: 'workout' as const,
            content: contentToInput(item.workout),
          }
        : { ...place, position: item.position, type: 'rest' as const, restNote: item.restNote ?? '' }
    actions.add.mutate(body, { onError: fail('We could not undo. Add it again by hand.') })
  }

  async function remove(list: ProgramDayItem[]) {
    try {
      for (const item of list) await actions.remove.mutateAsync(item.id)
      setSelected(new Set())
      toast.success(
        list.length === 1 ? `${nameOf(list[0] as ProgramDayItem)} deleted` : `${list.length} items deleted`,
        {
          action: { label: 'Undo', onClick: () => list.forEach(restore) },
        },
      )
    } catch (error) {
      fail('We could not delete it. Try again.')(error)
    }
  }

  function copy(ids: string[]) {
    setClipboard(ids)
    setSelected(new Set())
    toast(
      ids.length === 1
        ? 'Copied. Choose Paste on any day.'
        : `${ids.length} items copied. Choose Paste on any day.`,
    )
  }

  function paste(column: Column) {
    if (!clipboard) return
    actions.copy.mutate(
      { ids: clipboard, to: column.place },
      { onSuccess: () => toast.success('Pasted'), onError: fail('We could not paste. Try again.') },
    )
  }

  function onDragEnd(event: DragEndEvent) {
    const id = String(event.active.id)
    const target = columns.find((c) => c.key === event.over?.id)
    const item = items.find((i) => i.id === id)
    if (!target || !item || placeKey(itemPlace(item)) === target.key) return
    actions.move.mutate(
      { dayId: id, to: target.place },
      { onError: fail('We could not move it. Try again.') },
    )
  }

  async function saveWorkout(content: WorkoutInput) {
    if (!editing) return
    if (editing.kind === 'new')
      await actions.add.mutateAsync({ ...editing.column.place, type: 'workout', content })
    else await actions.saveWorkout.mutateAsync({ dayId: editing.item.id, content })
    toast.success('Workout saved')
    setEditing(null)
  }

  const selectedItems = items.filter((i) => selected.has(i.id))
  const weekName = weeks.find((w) => w.weekNo === currentWeek)?.name

  return (
    <section aria-label="Program builder" className="flex flex-col gap-3">
      <h2 className="sr-only">Program builder</h2>
      {standard ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Weeks" className="flex flex-wrap gap-1.5">
            {weeks.map((w) => (
              <button
                key={w.weekNo}
                type="button"
                aria-pressed={w.weekNo === currentWeek}
                onClick={() => setWeek(w.weekNo)}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[0.8125rem] font-extrabold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  w.weekNo === currentWeek
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border bg-card',
                )}
              >
                Week {w.weekNo}{' '}
                {w.name ? (
                  <span
                    className={cn(
                      'font-bold',
                      w.weekNo === currentWeek ? 'text-background/80' : 'text-muted-foreground',
                    )}
                  >
                    {w.name}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          {readOnly ? null : (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={actions.addWeek.isPending || weeks.length >= 104}
                onClick={() =>
                  actions.addWeek.mutate(undefined, {
                    onSuccess: (r) => setWeek(r.weeks.at(-1)?.weekNo ?? currentWeek),
                    onError: fail('We could not add a week.'),
                  })
                }
              >
                <Plus aria-hidden="true" className="size-4" />
                Week
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm">
                    Week {currentWeek} options
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setWeekDialog('rename')}>
                    Rename week {currentWeek}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setWeekDialog('copy')}>
                    Copy week {currentWeek} to…
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={weeks.length <= 1}
                    onSelect={() => setWeekDialog('delete')}
                  >
                    Delete week {currentWeek}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous week"
            onClick={() => setWeekStart((d) => addDays(d, -7))}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setWeekStart(mondayOf(iso(new Date())))}>
            This week
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next week"
            onClick={() => setWeekStart((d) => addDays(d, 7))}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
          <p className="text-sm font-extrabold" aria-live="polite">
            {dayName(weekStart, { day: 'numeric', month: 'short' })} –{' '}
            {dayName(addDays(weekStart, 6), { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {standard
          ? `Week ${currentWeek}${weekName ? ` · ${weekName}` : ''}. Days 1–7, not dates. Each client's Day 1 is the start date picked when assigning.`
          : 'Calendar dates. Everyone on this program does the same workout on the same day.'}
        {readOnly ? ' View only.' : ''}
      </p>

      {selectedItems.length > 0 ? (
        <div
          role="region"
          aria-label="Selected items"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-primary bg-card px-3 py-2 text-sm font-bold"
        >
          {selectedItems.length} selected
          <Button size="sm" variant="outline" onClick={() => copy(selectedItems.map((i) => i.id))}>
            <Copy aria-hidden="true" className="size-4" />
            Copy
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={() => void remove(selectedItems)}
          >
            <Trash2 aria-hidden="true" className="size-4" />
            Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      ) : null}

      {days.isError ? (
        <ErrorState title="We could not load the days">
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void days.refetch()}>
            Retry
          </Button>
        </ErrorState>
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          {/* seven columns at every width; the board scrolls inside its box when the screen is narrow */}
          <div
            role="region"
            aria-label="Days"
            tabIndex={0}
            className="overflow-x-auto rounded-[1.375rem] focus-visible:outline-2 focus-visible:outline-primary"
          >
            <div className="grid min-w-[56rem] grid-cols-7 gap-2">
              {columns.map((column) => (
                <DayColumn
                  key={column.key}
                  column={column}
                  items={byColumn.get(column.key) ?? []}
                  loading={days.isPending}
                  readOnly={readOnly}
                  unit={unit}
                  canPaste={clipboard !== null}
                  selected={selected}
                  onSelect={(id, on) =>
                    setSelected((s) => {
                      const n = new Set(s)
                      if (on) n.add(id)
                      else n.delete(id)
                      return n
                    })
                  }
                  onAddWorkout={() => setEditing({ kind: 'new', column })}
                  onAddRest={() => setResting({ kind: 'new', column })}
                  onPaste={() => paste(column)}
                  onEdit={(item) =>
                    item.type === 'rest'
                      ? setResting({ kind: 'edit', item })
                      : setEditing({ kind: 'edit', item, column })
                  }
                  onMove={setMoving}
                  onCopy={(item) => copy([item.id])}
                  onDelete={(item) => void remove([item])}
                />
              ))}
            </div>
          </div>
        </DndContext>
      )}

      <Sheet open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-5 sm:max-w-[46rem] data-[side=right]:sm:max-w-[46rem]"
        >
          <SheetHeader className="p-0">
            <SheetTitle>
              {editing?.kind === 'edit' ? `Edit ${editing.item.workout?.name ?? 'workout'}` : 'New workout'}
            </SheetTitle>
            <SheetDescription>
              {editing
                ? `${standard ? `Week ${currentWeek} · ` : ''}${editing.column.label}${editing.column.sub ? ` ${editing.column.sub}` : ''}`
                : ''}
            </SheetDescription>
          </SheetHeader>
          {editing ? (
            <WorkoutEditor
              key={editing.kind === 'edit' ? editing.item.id : editing.column.key}
              initial={editing.kind === 'edit' ? editing.item.workout : null}
              weightUnit={unit}
              gymName={me.data?.team?.name ?? 'Your gym'}
              onSave={saveWorkout}
              onCancel={() => setEditing(null)}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      <RestDialog
        state={resting}
        onClose={() => setResting(null)}
        onSave={async (note) => {
          if (!resting) return
          if (resting.kind === 'new')
            await actions.add.mutateAsync({ ...resting.column.place, type: 'rest', restNote: note })
          else await actions.saveRest.mutateAsync({ dayId: resting.item.id, restNote: note })
          setResting(null)
        }}
      />
      <MoveDialog
        item={moving}
        standard={standard}
        weeks={weeks.map((w) => w.weekNo)}
        onClose={() => setMoving(null)}
        onMove={async (to) => {
          if (!moving) return
          await actions.move.mutateAsync({ dayId: moving.id, to })
          toast.success(`${nameOf(moving)} moved`)
          setMoving(null)
        }}
      />
      {standard ? (
        <WeekDialogs
          which={weekDialog}
          week={currentWeek}
          weekName={weekName ?? null}
          weeks={weeks.map((w) => w.weekNo)}
          itemCount={items.length}
          onClose={() => setWeekDialog(null)}
          onRename={async (name) => {
            await actions.renameWeek.mutateAsync({ weekNo: currentWeek, name })
            setWeekDialog(null)
          }}
          onCopy={async (toWeek) => {
            const r = await actions.copyWeek.mutateAsync(
              toWeek ? { weekNo: currentWeek, toWeek } : { weekNo: currentWeek },
            )
            toast.success(`Week ${currentWeek} copied to week ${r.toWeek}`)
            setWeek(r.toWeek)
            setWeekDialog(null)
          }}
          onDelete={async () => {
            await actions.deleteWeek.mutateAsync(currentWeek)
            toast.success(`Week ${currentWeek} deleted`)
            setWeek(Math.max(1, currentWeek - 1))
            setWeekDialog(null)
          }}
        />
      ) : null}
    </section>
  )
}

type ColumnProps = {
  column: Column
  items: ProgramDayItem[]
  loading: boolean
  readOnly: boolean
  unit: 'kg' | 'lb'
  canPaste: boolean
  selected: Set<string>
  onSelect: (id: string, on: boolean) => void
  onAddWorkout: () => void
  onAddRest: () => void
  onPaste: () => void
  onEdit: (item: ProgramDayItem) => void
  onMove: (item: ProgramDayItem) => void
  onCopy: (item: ProgramDayItem) => void
  onDelete: (item: ProgramDayItem) => void
}

function DayColumn({
  column,
  items,
  loading,
  readOnly,
  unit,
  canPaste,
  selected,
  onSelect,
  onAddWorkout,
  onAddRest,
  onPaste,
  onEdit,
  onMove,
  onCopy,
  onDelete,
}: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key, disabled: readOnly })
  const label = `${column.label}${column.sub ? ` ${column.sub}` : ''}`
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        'flex min-h-[18rem] flex-col gap-2 rounded-[1.125rem] border bg-card p-2',
        isOver ? 'border-primary' : 'border-border',
      )}
    >
      <h3 className="px-1 pt-0.5 text-[0.6875rem] font-extrabold tracking-wider text-muted-foreground uppercase">
        {column.label} {column.sub ? <span className="text-foreground">{column.sub}</span> : null}
      </h3>
      {loading ? (
        <Skeleton className="h-24 rounded-xl bg-field" />
      ) : (
        items.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            readOnly={readOnly}
            unit={unit}
            selected={selected.has(item.id)}
            onSelect={(on) => onSelect(item.id, on)}
            onEdit={() => onEdit(item)}
            onMove={() => onMove(item)}
            onCopy={() => onCopy(item)}
            onDelete={() => onDelete(item)}
          />
        ))
      )}
      {readOnly ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Add to ${label}`}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-border text-xs font-extrabold text-muted-foreground hover:border-primary hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                items.length === 0 ? 'min-h-24 flex-1' : 'h-9',
              )}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={onAddWorkout}>Workout</DropdownMenuItem>
            <DropdownMenuItem onSelect={onAddRest}>Rest day</DropdownMenuItem>
            <DropdownMenuItem disabled={!canPaste} onSelect={onPaste}>
              <ClipboardPaste aria-hidden="true" className="size-4" />
              Paste
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </section>
  )
}

type CardProps = {
  item: ProgramDayItem
  readOnly: boolean
  unit: 'kg' | 'lb'
  selected: boolean
  onSelect: (on: boolean) => void
  onEdit: () => void
  onMove: () => void
  onCopy: () => void
  onDelete: () => void
}

function ItemCard({ item, readOnly, unit, selected, onSelect, onEdit, onMove, onCopy, onDelete }: CardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({
    id: item.id,
    disabled: readOnly,
  })
  const name = item.type === 'rest' ? 'Rest day' : (item.workout?.name ?? 'Workout')
  // size-7 at most; the five buttons shrink together when the column is narrow (zoomed browser, small tablet) so none sticks out of the card.
  const tool = 'size-7 min-w-0 shrink text-muted-foreground hover:text-foreground'
  return (
    <article
      ref={setNodeRef}
      aria-label={name}
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}
      className={cn(
        'group relative flex flex-col gap-1.5 rounded-xl border bg-background p-2.5',
        selected ? 'border-primary' : 'border-border',
        isDragging && 'z-20 shadow-lg',
      )}
    >
      <div className="flex items-start gap-1">
        <b className="min-w-0 flex-1 text-[0.8125rem] leading-tight break-words">{name}</b>
        {readOnly ? null : (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            tabIndex={-1}
            aria-hidden="true"
            className="cursor-grab text-muted-foreground active:cursor-grabbing"
          >
            <GripVertical className="size-3.5" />
          </button>
        )}
      </div>
      {item.type === 'rest' ? (
        item.restNote ? (
          <p className="text-xs text-muted-foreground">{item.restNote}</p>
        ) : null
      ) : (
        <ul className="flex flex-col gap-1">
          {(item.workout?.exercises ?? []).map((e, i) => (
            <li key={i} className="text-[0.6875rem] leading-snug">
              <span className="mr-1 inline-flex min-w-5 justify-center rounded bg-field px-1 font-extrabold">
                {e.label}
              </span>
              <span className="font-bold">{e.exercise.name}</span>
              <span className="block text-muted-foreground">
                {prescriptionText(e.sets, { unit, perSide: e.perSide })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {readOnly ? null : (
        <div
          role="toolbar"
          aria-label={`Actions for ${name}`}
          className="flex min-w-0 items-center gap-0.5 border-t border-border pt-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className={tool}
            aria-label={`Edit ${name}`}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={tool}
            aria-label={`Move ${name} to another day`}
            onClick={onMove}
          >
            <MoveRight aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={tool}
            aria-label={`Copy ${name}`}
            onClick={onCopy}
          >
            <Copy aria-hidden="true" className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(tool, 'hover:text-destructive')}
            aria-label={`Delete ${name}`}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </Button>
          <label className="ml-auto flex size-7 min-w-0 shrink cursor-pointer items-center justify-center">
            <input
              type="checkbox"
              checked={selected}
              onChange={(e) => onSelect(e.target.checked)}
              aria-label={`Select ${name}`}
              className="size-4 accent-primary"
            />
          </label>
        </div>
      )}
    </article>
  )
}

function RestDialog({
  state,
  onClose,
  onSave,
}: {
  state: RestEditing | null
  onClose: () => void
  onSave: (note: string) => Promise<void>
}) {
  return (
    <Dialog open={state !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {state ? (
          <RestBody
            key={state.kind === 'edit' ? state.item.id : state.column.key}
            state={state}
            onClose={onClose}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function RestBody({
  state,
  onClose,
  onSave,
}: {
  state: RestEditing
  onClose: () => void
  onSave: (note: string) => Promise<void>
}) {
  const [note, setNote] = useState(state.kind === 'edit' ? (state.item.restNote ?? '') : '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {state.kind === 'new'
            ? `Rest day · ${state.column.label}${state.column.sub ? ` ${state.column.sub}` : ''}`
            : 'Edit rest day'}
        </DialogTitle>
        <DialogDescription>
          Counts as done for streaks and compliance. The note is optional.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-1.5">
        <Label htmlFor="rest-note">Note (optional)</Label>
        <Textarea
          id="rest-note"
          rows={3}
          maxLength={200}
          value={note}
          placeholder="e.g. Easy walk, 20 minutes of mobility"
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="action"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setFailure(null)
            onSave(note.trim())
              .catch((e: unknown) =>
                setFailure(programFailureText(e, 'We could not save the rest day. Try again.')),
              )
              .finally(() => setBusy(false))
          }}
        >
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  )
}

const selectClass =
  'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

function MoveDialog({
  item,
  standard,
  weeks,
  onClose,
  onMove,
}: {
  item: ProgramDayItem | null
  standard: boolean
  weeks: number[]
  onClose: () => void
  onMove: (to: DayPlace) => Promise<void>
}) {
  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {item ? (
          <MoveBody
            key={item.id}
            item={item}
            standard={standard}
            weeks={weeks}
            onClose={onClose}
            onMove={onMove}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function MoveBody({
  item,
  standard,
  weeks,
  onClose,
  onMove,
}: {
  item: ProgramDayItem
  standard: boolean
  weeks: number[]
  onClose: () => void
  onMove: (to: DayPlace) => Promise<void>
}) {
  const [weekNo, setWeekNo] = useState(item.weekNo ?? 1)
  const [dayNo, setDayNo] = useState(item.dayNo ?? 1)
  const [date, setDate] = useState(item.date ?? '')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const name = item.type === 'rest' ? 'Rest day' : (item.workout?.name ?? 'Workout')
  return (
    <>
      <DialogHeader>
        <DialogTitle>Move {name}</DialogTitle>
        <DialogDescription>
          Choose the day it moves to. It goes after anything already on that day.
        </DialogDescription>
      </DialogHeader>
      {standard ? (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <Label htmlFor="move-week">Week</Label>
            <select
              id="move-week"
              className={selectClass}
              value={weekNo}
              onChange={(e) => setWeekNo(Number(e.target.value))}
            >
              {weeks.map((w) => (
                <option key={w} value={w}>
                  Week {w}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="move-day">Day</Label>
            <select
              id="move-day"
              className={selectClass}
              value={dayNo}
              onChange={(e) => setDayNo(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="move-date">Date</Label>
          <Input id="move-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      )}
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="action"
          disabled={busy || (!standard && date === '')}
          onClick={() => {
            setBusy(true)
            setFailure(null)
            onMove(standard ? { weekNo, dayNo } : { date })
              .catch((e: unknown) => setFailure(programFailureText(e, 'We could not move it. Try again.')))
              .finally(() => setBusy(false))
          }}
        >
          {busy ? 'Moving…' : 'Move'}
        </Button>
      </DialogFooter>
    </>
  )
}

type WeekDialogProps = {
  which: 'rename' | 'copy' | 'delete' | null
  week: number
  weekName: string | null
  weeks: number[]
  itemCount: number
  onClose: () => void
  onRename: (name: string | null) => Promise<void>
  onCopy: (toWeek: number | null) => Promise<void>
  onDelete: () => Promise<void>
}

function WeekDialogs(props: WeekDialogProps) {
  return (
    <Dialog open={props.which !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent>
        {props.which ? (
          <WeekBody key={`${props.which}-${props.week}`} {...props} which={props.which} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function WeekBody({
  which,
  week,
  weekName,
  weeks,
  itemCount,
  onClose,
  onRename,
  onCopy,
  onDelete,
}: WeekDialogProps & { which: 'rename' | 'copy' | 'delete' }) {
  const [name, setName] = useState(weekName ?? '')
  const [target, setTarget] = useState<string>('new')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const others = weeks.filter((w) => w !== week)

  function run(work: () => Promise<void>) {
    setBusy(true)
    setFailure(null)
    work()
      .catch((e: unknown) => setFailure(programFailureText(e, 'That did not work. Try again.')))
      .finally(() => setBusy(false))
  }

  const title =
    which === 'rename'
      ? `Rename week ${week}`
      : which === 'copy'
        ? `Copy week ${week}`
        : `Delete week ${week}?`
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {which === 'rename'
            ? 'A short name shows on the tab, e.g. Build, Deload or Test.'
            : which === 'copy'
              ? 'Copies every workout and rest day of this week. On a week that already has items, the copies are added after them; nothing is removed.'
              : `Its ${itemCount} ${itemCount === 1 ? 'item is' : 'items are'} deleted, and later weeks move up one. Clients already given this program are not changed.`}
        </DialogDescription>
      </DialogHeader>
      {which === 'rename' ? (
        <div className="space-y-1.5">
          <Label htmlFor="week-name">Name (optional)</Label>
          <Input id="week-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </div>
      ) : null}
      {which === 'copy' ? (
        <div className="space-y-1.5">
          <Label htmlFor="copy-to">Copy to</Label>
          <select
            id="copy-to"
            className={selectClass}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="new">A new week at the end</option>
            {others.map((w) => (
              <option key={w} value={String(w)}>
                Week {w} (add beside its items)
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {which === 'rename' ? (
          <Button variant="action" disabled={busy} onClick={() => run(() => onRename(name.trim() || null))}>
            Save
          </Button>
        ) : which === 'copy' ? (
          <Button
            variant="action"
            disabled={busy}
            onClick={() => run(() => onCopy(target === 'new' ? null : Number(target)))}
          >
            Copy week
          </Button>
        ) : (
          <Button variant="destructive" disabled={busy} onClick={() => run(onDelete)}>
            Delete week
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
