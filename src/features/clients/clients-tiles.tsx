import { useState } from 'react'
import { ChartColumn, Clipboard, MessageCircle, Users } from 'lucide-react'

import { StatTile } from '@/components/stat-tile'
import type { ClientOverview } from '@/lib/api'

// The four tiles on board "02 · Clients". The numbers come from GET /v1/coach/clients/overview (CW-ADR-029):
// compliance is the average of the clients' 30-day figures, touchpoints the share of clients that met their
// weekly goal. Check-ins have no data yet (check-in forms are not in the MVP), so that tile stays a dash.

const note = 'text-xs font-bold text-muted-foreground'
type Kind = 'both' | 'training' | 'nutrition'
const KINDS: ReadonlyArray<{ value: Kind; label: string }> = [
  { value: 'both', label: 'Training + nutrition · 30 days' },
  { value: 'training', label: 'Training · 30 days' },
  { value: 'nutrition', label: 'Nutrition · 30 days' },
]

const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`)

export function ClientsTiles({ total, overview }: { total?: number | undefined; overview?: ClientOverview | undefined }) {
  const [kind, setKind] = useState<Kind>('both')
  const tp = overview?.touchpoints
  const touch = tp && tp.of > 0 ? Math.floor((200 * tp.met + tp.of) / (2 * tp.of)) : null
  return (
    <section aria-label="Client summary" className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
      <StatTile tone="bg-tile-purple" dot="bg-metric-checkins" icon={Users} label="Clients" value={total === undefined ? '—' : String(total)}>
        <p className={note}>Active clients</p>
      </StatTile>
      <StatTile tone="bg-tile-blue" dot="bg-dot-blue" icon={ChartColumn} label="Compliance" value={pct(overview?.compliance[kind])}>
        <select
          aria-label="Compliance type and period"
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
          className="h-7 self-start rounded-[0.5625rem] border-0 bg-white/55 px-1.5 text-xs font-bold text-[#111111]"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      </StatTile>
      <StatTile tone="bg-tile-purple" dot="bg-metric-checkins" icon={Clipboard} label="Check-ins reviewed" value="—">
        <p className={note}>Not tracked yet</p>
      </StatTile>
      <StatTile tone="bg-tile-green" dot="bg-metric-touchpoints" icon={MessageCircle} label="Touchpoints" value={pct(touch)}>
        <p className={note}>{tp && tp.of > 0 ? `${tp.met} of ${tp.of} this week` : 'this week'}</p>
      </StatTile>
    </section>
  )
}
