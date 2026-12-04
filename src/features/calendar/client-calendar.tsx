import { ChevronLeft, ChevronRight, Download, ListChecks, Loader2, Maximize2, Minimize2, Search } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { useSettings } from '@/features/app/queries'
import { useClient } from '@/features/clients/client-queries'
import { ExerciseHistoryDialog } from './exercise-history-dialog'
import { ExportCalendarDialog } from './export-calendar-dialog'
import { addDays, buildWeeks, mondayOf, WEEKDAYS, type Day } from './calendar-weeks'
import { CalendarActionsContext } from './calendar-actions-context'
import { useCalendarWindow } from './calendar-queries'
import { HabitDrawer } from './habit-drawer'
import { HabitResultsDrawer } from './habit-results-drawer'
import { HabitsContext } from './habits-context'
import { PlansContext } from './plans-context'
import { PlansDrawerView } from './plans-drawer'
import { useCalendarActionsState, type ResultsControl } from './use-calendar-actions'
import { useHabitsState } from './use-habits-state'
import { usePlansState } from './use-plans-state'
import { SelectionBar } from './selection-bar'
import { WeekSection } from './week-section'
import { WorkoutDrawer } from './workout-drawer'
import { WorkoutResultsDrawer } from './workout-results-drawer'

// The client calendar (task D06.1, board "02a · Client calendar | 2 · Continuous week scroll"): one scroll area,
// earlier weeks above and upcoming weeks below. Scrolling near either end loads two more weeks there; ‹ › and
// Today jump a week at a time and load whatever they need. Adding, editing, moving, copying and deleting an entry
// are in the day cells (task D06.3).

const HEADER_PX = 40
const EDGE_PX = 160
const ARM_MS = 600 // the first scroll to this week must not count as the person scrolling to an edge

function CalendarSkeleton() {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">Loading calendar</span>
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-[44rem] rounded-[1.375rem]" />
    </div>
  )
}

function Toast({ children, className }: { children: string; className: string }) {
  return (
    <div
      role="status"
      className={`pointer-events-none absolute left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-action px-3.5 py-2 text-xs font-extrabold whitespace-nowrap text-action-foreground shadow-lg ${className}`}
    >
      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
      {children}
    </div>
  )
}

export function ClientCalendar({
  clientId,
  openWorkoutId = null,
  onOpenWorkoutChange,
  openPlan = null,
  onOpenPlanChange,
}: {
  clientId: string
  /** The workout whose results drawer is open (the `?workout=` of the address); the screen keeps it there so a link opens it. */
  openWorkoutId?: string | null
  onOpenWorkoutChange?: (id: string | null) => void
  /** The plan drawer (the `?plan=` of the address): "plans", "list", "new" or a plan's id (use-plans-state.ts). */
  openPlan?: string | null
  onOpenPlanChange?: (plan: string | null) => void
}) {
  const cal = useCalendarWindow(clientId)
  const [localWorkoutId, setLocalWorkoutId] = useState<string | null>(null)
  const results: ResultsControl = onOpenWorkoutChange
    ? { id: openWorkoutId, set: onOpenWorkoutChange }
    : { id: localWorkoutId, set: setLocalWorkoutId }
  const actions = useCalendarActionsState(clientId, results)
  const { status, today, firstMonday, weekCount, activities, trainings, loadOlder, loadNewer, reach } = cal
  const habits = useHabitsState(clientId, firstMonday, weekCount)
  // plans draw the orange line, the plan tag and the day notes; the drawer follows the address (D08.1)
  const [localPlan, setLocalPlan] = useState<string | null>(null)
  const plans = usePlansState(
    clientId,
    onOpenPlanChange ? { param: openPlan, set: onOpenPlanChange } : { param: localPlan, set: setLocalPlan },
  )
  // board 02c: the search icon of the toolbar opens the history search with an empty box (task D07.4)
  const [searchingHistory, setSearchingHistory] = useState(false)
  const [exporting, setExporting] = useState(false)
  // "Open calendar in full screen": the calendar covers the whole window (a page overlay, not the browser's own full screen,
  // so the drawers and dialogs, which open on top of the page, still show). Escape leaves it.
  const [fullScreen, setFullScreen] = useState(false)
  useEffect(() => {
    if (!fullScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFullScreen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fullScreen])
  const settings = useSettings()
  const client = useClient(clientId)

  const weeks = useMemo(
    () =>
      today
        ? buildWeeks({ firstMonday, count: weekCount, today, activities, trainings, plans: plans.plans })
        : [],
    [today, firstMonday, weekCount, activities, trainings, plans.plans],
  )

  const scroller = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState<Day | null>(null)
  const opened = useRef(false)
  const edgesArmed = useRef(false)
  const pendingJump = useRef<Day | null>(null)

  const jump = useCallback((monday: Day, smooth: boolean) => {
    const box = scroller.current
    const section = box?.querySelector<HTMLElement>(`[data-week="${monday}"]`)
    if (!box || !section) return false
    const top = Math.max(0, section.offsetTop - HEADER_PX)
    if (smooth && typeof box.scrollTo === 'function') box.scrollTo({ top, behavior: 'smooth' })
    else box.scrollTop = top
    setVisible(monday)
    return true
  }, [])

  // Earlier weeks are added above what the person is reading: keep what they see where it is.
  const last = useRef<{ first: Day | null; height: number }>({ first: null, height: 0 })
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    const before = last.current
    if (before.first && firstMonday < before.first) box.scrollTop += box.scrollHeight - before.height
    last.current = { first: firstMonday, height: box.scrollHeight }
  })

  // Open on this week, as the board does; later, finish a jump that had to wait for weeks to load.
  const thisMonday = today ? mondayOf(today) : null
  useEffect(() => {
    if (!thisMonday || weeks.length === 0) return
    if (!opened.current) {
      opened.current = true
      jump(thisMonday, false)
      const timer = setTimeout(() => {
        edgesArmed.current = true
      }, ARM_MS)
      return () => clearTimeout(timer)
    }
    const wanted = pendingJump.current
    if (wanted && jump(wanted, false)) pendingJump.current = null
  }, [thisMonday, weeks, jump])

  function goTo(monday: Day) {
    if (!reach(monday)) return
    if (!jump(monday, true)) pendingJump.current = monday
  }

  function onScroll() {
    const box = scroller.current
    if (!box) return
    const y = box.scrollTop + HEADER_PX + 80
    let current: Day | null = null
    box.querySelectorAll<HTMLElement>('[data-week]').forEach((el) => {
      if (el.offsetTop <= y) current = el.dataset.week ?? null
    })
    if (current) setVisible(current)
    if (!edgesArmed.current) return
    if (box.scrollTop < EDGE_PX && cal.older === 'idle') loadOlder()
    if (box.scrollHeight - box.scrollTop - box.clientHeight < EDGE_PX && cal.newer === 'idle') loadNewer()
  }

  if (status === 'pending') return <CalendarSkeleton />
  if (status === 'error') {
    return (
      <ErrorState title="We could not load the calendar">
        <Button variant="outline" size="sm" className="mt-2" onClick={cal.retry}>
          Retry
        </Button>
      </ErrorState>
    )
  }

  const shown = visible ?? thisMonday ?? weeks[0]?.monday ?? firstMonday
  const shownWeek = weeks.find((w) => w.monday === shown) ?? weeks[0]
  const edgeError = cal.older === 'error' || cal.newer === 'error'
  return (
    <CalendarActionsContext.Provider value={actions}>
      <HabitsContext.Provider value={habits}>
        <PlansContext.Provider value={plans}>
          <div className={cn('flex flex-col gap-4', fullScreen && 'fixed inset-0 z-40 overflow-hidden bg-background p-5')}>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Previous week"
                  onClick={() => goTo(addDays(shown, -7))}
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <b className="min-w-[10.5rem] text-center text-xl" aria-live="polite">
                  {shownWeek?.range}
                </b>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Next week"
                  onClick={() => goTo(addDays(shown, 7))}
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  disabled={!thisMonday}
                  onClick={() => thisMonday && goTo(thisMonday)}
                >
                  Today
                </Button>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2.5">
                {actions.selecting ? <SelectionBar activities={activities} today={today ?? shown} /> : null}
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={fullScreen ? 'Exit full screen' : 'Open calendar in full screen'}
                  aria-pressed={fullScreen}
                  title={fullScreen ? 'Exit full screen (Esc)' : 'Open calendar in full screen'}
                  onClick={() => setFullScreen((on) => !on)}
                >
                  {fullScreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Search exercise history"
                  onClick={() => setSearchingHistory(true)}
                >
                  <Search aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Export"
                  disabled={!today}
                  onClick={() => setExporting(true)}
                >
                  <Download aria-hidden="true" />
                </Button>
                <Button
                  variant={actions.selecting ? 'default' : 'outline'}
                  aria-pressed={actions.selecting}
                  onClick={() => actions.setSelecting(!actions.selecting)}
                >
                  <ListChecks aria-hidden="true" />
                  {actions.selecting ? 'Done' : 'Select'}
                </Button>
              </div>
            </div>

            <div className={cn('relative', fullScreen && 'min-h-0 flex-1')}>
              {cal.older === 'loading' ? <Toast className="top-14">Loading earlier weeks…</Toast> : null}
              {cal.newer === 'loading' ? <Toast className="bottom-4">Loading upcoming weeks…</Toast> : null}
              <div
                ref={scroller}
                onScroll={onScroll}
                tabIndex={0}
                aria-label="Training calendar, scroll for earlier and upcoming weeks"
                role="region"
                className={cn('relative h-[44rem] overflow-auto overscroll-contain rounded-[1.375rem] border border-border bg-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none', fullScreen && 'h-full')}
              >
                <div className="relative min-w-[65rem] px-3.5 pb-4">
                  <div
                    aria-hidden="true"
                    className="sticky top-0 z-[5] grid h-10 grid-cols-7 items-center gap-2.5 border-b border-border bg-card"
                  >
                    {WEEKDAYS.map((d) => (
                      <span
                        key={d}
                        className="pl-1.5 text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                  {weeks.map((w) => (
                    <WeekSection key={w.monday} week={w} />
                  ))}
                </div>
              </div>
            </div>

            {edgeError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-card px-4 py-3 text-sm"
              >
                <span className="font-bold text-destructive">We could not load more weeks.</span>
                <Button variant="outline" size="sm" onClick={cal.retry}>
                  Retry
                </Button>
              </div>
            ) : null}

            {plans.loadFailed ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-card px-4 py-3 text-sm"
              >
                <span className="font-bold text-destructive">We could not load the plans.</span>
                <Button variant="outline" size="sm" onClick={plans.retry}>
                  Retry
                </Button>
              </div>
            ) : null}

            {habits.loadFailed ? (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-card px-4 py-3 text-sm"
              >
                <span className="font-bold text-destructive">We could not load the habits.</span>
                <Button variant="outline" size="sm" onClick={habits.retry}>
                  Retry
                </Button>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex h-6 items-center rounded-full bg-success-soft px-2 font-extrabold text-success">
                ✓ Done
              </span>
              <span className="inline-flex h-6 items-center rounded-full bg-danger-soft px-2 font-extrabold text-danger-text">
                ✗ Missed
              </span>
              <span className="inline-flex h-6 items-center rounded-full bg-accent px-2 font-extrabold text-accent-foreground">
                Due today
              </span>
              <span className="inline-flex h-6 items-center rounded-full bg-field px-2 font-extrabold">
                Planned
              </span>
              <span>
                Scroll up for earlier weeks, down for upcoming ones. Letters set the order; B1 and B2 with the
                link icon are a superset. The tag next to a date shows the coach&apos;s plan for that day.
                Only coaches see it.
              </span>
            </div>
          </div>
          <WorkoutDrawer clientId={clientId} trainings={trainings} />
          <WorkoutResultsDrawer clientId={clientId} activities={activities} trainings={trainings} />
          <HabitDrawer />
          <HabitResultsDrawer />
          <PlansDrawerView clientId={clientId} />
          {exporting && today ? (
            <ExportCalendarDialog
              clientId={clientId}
              clientName={client.data?.client.name ?? 'The client'}
              today={today}
              initialFrom={shownWeek?.monday ?? shown}
              initialTo={addDays(shownWeek?.monday ?? shown, 6)}
              onClose={() => setExporting(false)}
            />
          ) : null}
          {searchingHistory ? (
            <ExerciseHistoryDialog
              clientId={clientId}
              clientName={client.data?.client.name ?? 'The client'}
              unit={settings.data?.weightUnit ?? 'kg'}
              initialQuery=""
              onClose={() => setSearchingHistory(false)}
            />
          ) : null}
        </PlansContext.Provider>
      </HabitsContext.Provider>
    </CalendarActionsContext.Provider>
  )
}
