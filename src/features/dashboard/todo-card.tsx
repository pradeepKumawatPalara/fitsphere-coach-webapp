import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { MoreHorizontal, Plus } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ClientPill } from '@/features/clients/client-pill'
import type { DashboardTask } from '@/lib/api'
import { FROM_DASHBOARD } from '@/lib/router-history'
import { cn } from '@/lib/utils'
import { dayIn, shortDate } from './alerts'
import { AutoLoadMore } from './auto-load-more'
import { TaskDialog } from './task-dialog'
import { dueLine } from './tasks'
import type { DateRange } from './needs'
import { useAddTask, useDeleteTask, useSetTaskStatus, useTasks, type TaskStatus } from './use-tasks'

// "This week's to-do" (design Main2, board "01b" D; spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.1).
// Ticking a row selects it; "Mark as done" then moves every selected task to Done (and "Move back to To do"
// the other way). Each manual task belongs to the person who added it. Automatic tasks ("Program ending soon", spec
// 5.2) come first, carry an "Automatic" pill and a link to the client's calendar, and have no Edit or Delete; the
// "Showing" switcher narrows them.

const UNDO_MS = 10_000

export function TodoCard({ timeZone, coaches = [], range }: { timeZone: string; coaches?: string[]; range: DateRange }) {
  const [tab, setTab] = useState<TaskStatus>('todo')
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<DashboardTask | null | undefined>(undefined)
  const todo = useTasks('todo', coaches, range)
  const done = useTasks('done', coaches, range)
  const list = tab === 'todo' ? todo : done
  const setStatus = useSetTaskStatus()
  const remove = useDeleteTask()
  const add = useAddTask()
  const today = dayIn(new Date(), timeZone)
  const scroller = useRef<HTMLDivElement>(null)

  const counts = (todo.data ?? done.data)?.pages[0]?.counts
  const rows = (list.data?.pages ?? []).flatMap((p) => p.tasks)

  function switchTo(next: TaskStatus) {
    setTab(next)
    setSelected([])
  }
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  async function moveSelected() {
    const markDone = tab === 'todo'
    try {
      await setStatus.mutateAsync({ ids: selected, done: markDone })
      const n = selected.length
      toast.success(
        markDone
          ? `${n === 1 ? 'Task' : `${n} tasks`} marked as done`
          : `${n === 1 ? 'Task' : `${n} tasks`} moved back to To do`,
      )
      setSelected([])
    } catch {
      toast.error('We could not move these tasks. Try again.')
    }
  }

  async function deleteTask(task: DashboardTask) {
    try {
      const gone = await remove.mutateAsync(task.id)
      setSelected((s) => s.filter((x) => x !== task.id))
      toast.success('Task deleted', {
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: () =>
            void add
              .mutateAsync({
                text: gone.text,
                dueDate: gone.dueDate,
                clientId: gone.client?.userId ?? null,
                done: gone.status === 'done',
              })
              .catch(() => toast.error('We could not bring the task back.')),
        },
      })
    } catch {
      toast.error('We could not delete the task. Try again.')
    }
  }

  return (
    <section aria-labelledby="todo-heading" className="rounded-[1.375rem] border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 id="todo-heading" className="text-lg font-extrabold">
          My Task
        </h2>
        <Button
          variant="action"
          className="h-9 gap-1.5 rounded-xl px-3 text-[0.8125rem] font-extrabold"
          aria-label="Add task"
          onClick={() => setEditing(null)}
        >
          <Plus aria-hidden="true" className="size-4" strokeWidth={2.4} />
          Task
        </Button>
      </div>

      <div
        role="group"
        aria-label="Show tasks"
        className="mt-3 inline-flex gap-0.5 rounded-xl bg-field p-[0.1875rem]"
      >
        {(['todo', 'done'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            onClick={() => switchTo(key)}
            className={cn(
              'rounded-[0.5625rem] px-3.5 py-1.5 text-[0.8125rem] font-bold text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              tab === key && 'bg-card font-extrabold text-foreground shadow-sm',
            )}
          >
            {key === 'todo' ? 'To do' : 'Done'}
            {counts ? ` ${key === 'todo' ? counts.todo : counts.done}` : ''}
          </button>
        ))}
      </div>

      {selected.length > 0 ? (
        <div
          role="region"
          aria-label="Selected tasks"
          className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-field px-3 py-2"
        >
          <b className="flex-1 text-sm">{selected.length} selected</b>
          <Button
            variant="action"
            className="h-9 rounded-xl px-3 text-[0.8125rem] font-extrabold"
            disabled={setStatus.isPending}
            onClick={() => void moveSelected()}
          >
            {tab === 'todo' ? 'Mark as done' : 'Move back to To do'}
          </Button>
          <Button
            variant="outline"
            className="h-9 rounded-xl px-3 text-[0.8125rem] font-extrabold"
            onClick={() => setSelected([])}
          >
            Clear
          </Button>
        </div>
      ) : null}

      <div className="mt-3">
        {list.isPending ? (
          <LoadingState label="Loading your tasks" />
        ) : list.isError ? (
          <div className="space-y-3">
            <ErrorState title="We could not load your tasks">
              Check your connection, then try again.
            </ErrorState>
            <Button variant="outline" onClick={() => void list.refetch()}>
              Retry
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl bg-field p-4">
            <p className="text-sm font-bold">
              {tab === 'todo' ? 'No tasks yet' : 'Nothing done in these dates'}
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              {tab === 'todo'
                ? 'Your tasks for these dates will be listed here.'
                : 'Tasks you mark as done in these dates are listed here.'}
            </p>
          </div>
        ) : (
          // with tasks: a height that fits the rows up to a maximum, then scrolling inside and loading more at the bottom (5.6)
          <div ref={scroller} className="max-h-[20rem] overflow-y-auto pr-1">
            <ul aria-label={tab === 'todo' ? 'Tasks to do' : 'Tasks done'}>
              {rows.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  today={today}
                  timeZone={timeZone}
                  checked={selected.includes(task.id)}
                  onToggle={() => toggle(task.id)}
                  onEdit={() => setEditing(task)}
                  onDelete={() => void deleteTask(task)}
                />
              ))}
            </ul>
            <AutoLoadMore
              rootRef={scroller}
              hasMore={list.hasNextPage}
              loading={list.isFetchingNextPage}
              onMore={() => void list.fetchNextPage()}
              label="Loading more tasks"
            />
          </div>
        )}
      </div>

      <TaskDialog editing={editing} today={today} onClose={() => setEditing(undefined)} />
    </section>
  )
}

type RowProps = {
  task: DashboardTask
  today: string
  timeZone: string
  checked: boolean
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
}

function TaskRow({ task, today, timeZone, checked, onToggle, onEdit, onDelete }: RowProps) {
  const when =
    task.status === 'done' && task.doneAt
      ? `Done ${shortDate(dayIn(new Date(task.doneAt), timeZone))}`
      : dueLine(task.dueDate, today)
  const overdue = task.status === 'todo' && task.dueDate !== null && task.dueDate < today
  const automatic = task.kind !== 'manual'
  return (
    <li className="flex items-start gap-3 border-t border-border py-3 first:border-t-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        aria-label={`Select ${task.text}`}
        className="mt-0.5 size-[1.125rem] flex-none accent-primary"
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-sm font-semibold break-words',
            task.status === 'done' && 'text-muted-foreground line-through',
          )}
        >
          {task.text}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {automatic ? <ClientPill pill={{ kind: 'warn', label: 'Automatic' }} /> : null}
          {task.client && !automatic ? (
            <ClientPill pill={{ kind: 'review', label: task.client.name ?? 'Unnamed client' }} />
          ) : null}
          {task.formerClient ? <ClientPill pill={{ kind: 'none', label: 'Former client' }} /> : null}
          {when ? (
            <span className={cn('text-xs text-muted-foreground', overdue && 'font-bold text-danger-text')}>
              {when}
            </span>
          ) : null}
          {automatic && task.client ? (
            <Link
              to="/clients/$clientId/calendar"
              params={{ clientId: task.client.userId }}
              state={FROM_DASHBOARD}
              aria-label={`Open ${task.client.name ?? 'the client'}'s calendar`}
              className="rounded-md text-xs font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              Open calendar
            </Link>
          ) : null}
        </div>
      </div>
      {automatic ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="flex-none rounded-xl text-muted-foreground"
              aria-label={`More for task: ${task.text}`}
            >
              <MoreHorizontal aria-hidden="true" className="size-[1.125rem]" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
            <DropdownMenuItem className="text-danger-text" onSelect={onDelete}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}
