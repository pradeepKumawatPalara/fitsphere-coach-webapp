import type { RecentDay, RecentWeeks } from '@/lib/api'
import { cn } from '@/lib/utils'

// "Last 4 weeks" in the expanded Needs-attention row, drawn exactly as design "01 · Dashboard · Needs attention as
// a list... | 2" (Main2): one plain square a day (24px, 7px corners, 5px gaps), a row a gym week, this week last.
// Green done, red missed, white rest, dashed coming up, orange outline today. The squares carry no tick or cross
// (Dashboard owner, 3 Dec 2026, chose the design over the "colour is never the only signal" rule; flagged): each
// square still has its words on hover, the key line names the colours, and a screen reader hears the totals.

const MARK_WORD: Record<RecentDay['mark'], string> = { done: 'done', missed: 'missed', rest: 'rest day', coming: 'coming up' }

const dayLabel = (day: string) =>
  new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))

function recentSummary(days: readonly RecentDay[]): string {
  const count = (mark: RecentDay['mark']) => days.filter((d) => d.mark === mark && !(d.today && mark === 'coming')).length
  const done = count('done')
  const missed = count('missed')
  const rest = count('rest')
  return `Last 4 weeks: ${done} ${done === 1 ? 'day' : 'days'} done, ${missed} missed, ${rest} ${rest === 1 ? 'rest day' : 'rest days'}`
}

export function RecentWeeksGrid({ recent }: { recent: RecentWeeks }) {
  return (
    <div className="rounded-2xl bg-field p-3.5">
      <p className="mb-2 text-[0.625rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">Last 4 weeks</p>
      <div role="img" aria-label={recentSummary(recent.days)} className="grid w-fit grid-cols-[repeat(7,1.5rem)] gap-[0.3125rem]">
        {recent.days.map((d) => (
          <span
            key={d.day}
            title={`${dayLabel(d.day)}: ${d.today ? (d.mark === 'coming' ? 'today' : `today, ${MARK_WORD[d.mark]}`) : MARK_WORD[d.mark]}`}
            className={cn(
              'size-6 rounded-[0.4375rem]',
              d.mark === 'done' && 'bg-day-done',
              d.mark === 'missed' && 'bg-day-missed',
              d.mark === 'rest' && 'bg-card',
              d.mark === 'coming' && !d.today && 'border-[1.5px] border-dashed border-border',
              d.today && 'border-2 border-primary',
            )}
          />
        ))}
      </div>
      <p className="mt-2 text-[0.6875rem] font-bold text-muted-foreground">Green done · red missed · grey rest · outlined today</p>
    </div>
  )
}
