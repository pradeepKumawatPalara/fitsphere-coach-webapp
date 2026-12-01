import { cn } from '@/lib/utils'
import type { Pill, PillKind } from './client-types'

const KIND: Record<PillKind, string> = {
  bad: 'bg-danger-soft text-danger-text',
  // the darker orange ink: accent-text on this tint is 4.44 to 1 at this size, just under the 4.5 AA asks
  warn: 'bg-av-orange text-av-orange-ink',
  ok: 'bg-success-soft text-success',
  review: 'bg-tile-purple text-av-purple-ink',
  none: 'bg-field text-muted-foreground',
}

/** Rounded status pill from the board. The text carries the meaning; colour is only a hint. */
export function ClientPill({ pill, dot = false, className }: { pill: Pill; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex min-h-[1.625rem] items-center gap-1.5 rounded-full px-2.5 text-xs font-bold', KIND[pill.kind], className)}>
      {dot ? <i aria-hidden="true" className="block size-1.5 rounded-full bg-current" /> : null}
      {pill.label}
    </span>
  )
}

/** Compliance bar: green from 75%, orange from 50%, red below; an empty track when not coached. */
export function AdherenceBar({ percent, className }: { percent: number | null; className?: string }) {
  const fill = percent === null ? '' : percent >= 75 ? 'bg-success' : percent >= 50 ? 'bg-primary' : 'bg-danger-text'
  return (
    <div aria-hidden="true" className={cn('h-2 overflow-hidden rounded bg-track', className)}>
      <i className={cn('block h-2 rounded', fill)} style={{ width: `${percent ?? 0}%` }} />
    </div>
  )
}
