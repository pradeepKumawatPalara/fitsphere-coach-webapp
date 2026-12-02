import { Pencil } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Small pieces shared by the cards of the Profile and settings tab (board 02i | 5).

export function Card({
  title,
  action,
  children,
  tone,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  tone?: 'danger'
}) {
  return (
    <section
      aria-label={title}
      className={cn('space-y-2.5 rounded-[1.125rem] border bg-card px-[1.125rem] py-4', tone === 'danger' ? 'border-destructive' : 'border-border')}
    >
      <div className="flex items-center gap-3">
        <h2 className="m-0 flex-1 text-[0.9375rem] font-extrabold tracking-tight">{title}</h2>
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
    <dl className="m-0 grid grid-cols-[6.25rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[0.8125rem]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-xs font-bold text-muted-foreground">{label}</dt>
          <dd className="m-0 min-w-0 font-bold break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
