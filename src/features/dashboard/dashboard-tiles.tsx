import { CalendarClock, Scale, TriangleAlert, Utensils } from 'lucide-react'

import { StatTile } from '@/components/stat-tile'
import { useDashboardAlerts } from '@/features/app/queries'
import type { AlertKey } from '@/lib/api'
import { NEEDS_PAGE_SIZE, type DateRange } from './needs'

const note = 'text-xs font-bold text-muted-foreground'

/** One card per alert rule: the number is always clients, so every card reads the same way. */
const CARDS: ReadonlyArray<{ key: AlertKey; label: string; note: (when: string) => string; tone: string; dot: string; icon: typeof Scale }> = [
  { key: 'missed_workouts_in_row', label: 'Missed workouts', note: (w) => `clients missed workouts in a row ${w}`, tone: 'bg-tile-blue', dot: 'bg-dot-blue', icon: TriangleAlert },
  // training is already covered by the first card, so the second looks at the other half of the job: food
  { key: 'nutrition_under_50', label: 'Low nutrition', note: (w) => `clients are under half of their nutrition targets ${w}`, tone: 'bg-tile-green', dot: 'bg-metric-touchpoints', icon: Utensils },
  { key: 'no_weigh_in', label: 'No weigh-in', note: (w) => `clients haven't weighed in ${w}`, tone: 'bg-tile-purple', dot: 'bg-metric-checkins', icon: Scale },
  { key: 'plan_ends_soon', label: 'Plans ending', note: (w) => `clients with a plan ending ${w}`, tone: 'bg-tile-blue', dot: 'bg-dot-blue', icon: CalendarClock },
]

/**
 * The four tiles, over the clients the "Showing" switcher picks (every client the person can see when it shows
 * all coaches) and the dates picked in the header. The numbers are the Needs-attention counts
 * (CW-ADR-039), so they always match the list underneath.
 */
export function DashboardTiles({ coaches, range, when }: { coaches: string[]; range: DateRange; when: string }) {
  // Same query as the unfiltered, unsearched Needs-attention list, so it is fetched once.
  const alerts = useDashboardAlerts({ search: '', coaches, alerts: [], sort: 'urgent', range }, NEEDS_PAGE_SIZE)
  const a = alerts.data?.pages[0]

  return (
    // four tiles in one row at every width (spec D09.3 5.6); on narrow screens their words wrap
    <section aria-label="Today at a glance" className="grid grid-cols-4 gap-3.5 [&>*]:min-w-0">
      {CARDS.map((c) => (
        <StatTile key={c.key} tone={c.tone} dot={c.dot} icon={c.icon} label={c.label} value={a ? String(a.counts[c.key]) : '—'}>
          <p className={note}>{c.note(when)}</p>
        </StatTile>
      ))}
    </section>
  )
}
