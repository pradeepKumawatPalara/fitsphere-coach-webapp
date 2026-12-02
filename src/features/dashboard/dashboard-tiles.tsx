import { ChartColumn, MessageCircle, TriangleAlert, Users } from 'lucide-react'

import { StatTile } from '@/components/stat-tile'
import { useClientOverview, useDashboardAlerts, useSummary } from '@/features/app/queries'
import type { CoachMember } from '@/lib/api'
import { ALERT_KEYS, ALERT_SHORT } from './alerts'
import { NEEDS_PAGE_SIZE } from './needs'

const note = 'text-xs font-bold text-muted-foreground'
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`)

/**
 * The four tiles of the design, over the clients the "Showing" switcher picks (every client the person can see
 * when it shows all coaches). The search box narrows the lists below, not these.
 */
export function DashboardTiles({ coaches, people }: { coaches: string[]; people: CoachMember[] }) {
  const overview = useClientOverview(coaches)
  const summary = useSummary()
  // Same query as the unfiltered, unsearched Needs-attention list, so it is fetched once.
  const alerts = useDashboardAlerts({ search: '', coaches, alerts: [], sort: 'urgent' }, NEEDS_PAGE_SIZE)

  const o = overview.data
  const a = alerts.data?.pages[0]
  const needParts = a ? ALERT_KEYS.flatMap((k) => (a.counts[k] > 0 ? [`${a.counts[k]} ${ALERT_SHORT[k]}`] : [])) : []
  const tp = o?.touchpoints
  const tpShare = tp && tp.of > 0 ? Math.round((100 * tp.met) / tp.of) : 0
  // one coach shown: their own client count from the team list; everyone: the menu's count
  const one = coaches.length === 1 ? people.find((p) => p.userId === coaches[0]) : undefined
  const clients = one ? one.clientCount : summary.data?.clients

  return (
    // four tiles in one row at every width (spec D09.3 5.6); on narrow screens their words wrap
    <section aria-label="Today at a glance" className="grid grid-cols-4 gap-3.5 [&>*]:min-w-0">
      <StatTile
        tone="border-[1.5px] border-action bg-action text-action-foreground"
        dot="bg-primary text-primary-foreground"
        icon={TriangleAlert}
        label="Need you today"
        value={a ? String(a.all) : '—'}
      >
        <p className="text-xs font-bold opacity-80">{needParts.length > 0 ? needParts.join(' · ') : 'Nobody is waiting on you'}</p>
      </StatTile>
      <StatTile tone="bg-tile-blue" dot="bg-dot-blue" icon={ChartColumn} label="Client compliance" value={pct(o?.compliance.both)}>
        <p className={note}>
          Training {pct(o?.compliance.training)} · Nutrition {pct(o?.compliance.nutrition)} · 30 days
        </p>
      </StatTile>
      <StatTile tone="bg-tile-green" dot="bg-metric-touchpoints" icon={MessageCircle} label="Touchpoints this week" value={tp ? String(tp.met) : '—'}>
        <div aria-hidden="true" className="h-2 overflow-hidden rounded bg-track">
          <i className="block h-2 rounded bg-metric-touchpoints" style={{ width: `${tpShare}%` }} />
        </div>
        <p className={note}>{tp ? `of ${tp.of} clients met their weekly goal` : 'this week'}</p>
      </StatTile>
      <StatTile tone="bg-tile-purple" dot="bg-metric-checkins" icon={Users} label="Clients" value={clients === undefined ? '—' : String(clients)}>
        <p className={note}>Active clients</p>
      </StatTile>
    </section>
  )
}
