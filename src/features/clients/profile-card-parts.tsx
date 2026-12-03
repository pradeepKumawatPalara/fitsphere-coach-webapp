import { Pencil } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Small pieces shared by the cards of the Profile and settings tab (board 02h: two columns of roomy cards, each with a
// title and one line saying what it is for).

export function Card({
  title,
  description,
  action,
  children,
  tone,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  children: React.ReactNode
  tone?: 'danger'
}) {
  return (
    <section
      aria-label={title}
      className={cn('space-y-4 rounded-[1.375rem] border bg-card p-[1.375rem]', tone === 'danger' ? 'border-destructive' : 'border-border')}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[1.0625rem] font-extrabold tracking-tight">{title}</h3>
          {description ? <p className="m-0 mt-0.5 text-[0.8125rem] leading-[1.2rem] text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** The ✎ button of a card. */
export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="outline" size="icon-sm" aria-label={label} onClick={onClick}>
      <Pencil aria-hidden="true" />
    </Button>
  )
}

export function Facts({ rows }: { rows: Array<[string, React.ReactNode]> }) {
  return (
    <dl className="m-0 grid grid-cols-[6.25rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-[0.8125rem]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
          <dd className="m-0 min-w-0 font-bold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
