import { ChevronDown, Download, Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'

// Design: board "02 · Clients · minimal cards... | 2 · Cards + List view". Export, Manage tags and Add
// client open dialogs from board "02b". A button whose handler is not given is disabled.

const btn = 'h-11 px-[1.125rem] text-sm font-extrabold'
const btn2 = 'h-11 rounded-[0.875rem] px-4 text-sm font-extrabold'

export function ClientsHeader({
  counts,
  onAdd,
  onExport,
  onManageTags,
}: {
  counts?: { active?: number; invited?: number; archived?: number } | undefined
  onAdd?: (() => void) | undefined
  onExport?: (() => void) | undefined
  onManageTags?: (() => void) | undefined
}) {
  // only the counts we know: an unknown one is left out instead of shown as a dash
  const parts = ([['active', counts?.active], ['invited', counts?.invited], ['archived', counts?.archived]] as const).flatMap(([label, n]) => (n === undefined ? [] : [`${n} ${label}`]))
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="mt-1 mb-1.5 text-4xl font-extrabold tracking-tight">Clients</h1>
        <p className="text-[0.9375rem] text-muted-foreground">
          {parts.join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="outline" className={btn2} disabled={!onExport} onClick={onExport}>
          <Download aria-hidden="true" className="size-4" />
          Export
        </Button>
        <Button variant="outline" className={btn2} disabled={!onManageTags} onClick={onManageTags}>
          Manage tags
        </Button>
        <div className="flex">
          <Button variant="action" className={`${btn} gap-2 rounded-l-[0.875rem] rounded-r-none`} disabled={!onAdd} onClick={onAdd}>
            <Plus aria-hidden="true" className="size-[1.125rem]" strokeWidth={2.4} />
            Add client
          </Button>
          <Button
            variant="action"
            className={`${btn} rounded-l-none rounded-r-[0.875rem] border-l-white/30 px-3`}
            aria-label="More ways to add: import CSV"
            disabled
          >
            <ChevronDown aria-hidden="true" className="size-4" strokeWidth={2.4} />
          </Button>
        </div>
      </div>
    </div>
  )
}
