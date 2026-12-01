import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ApiRequestError } from '@/lib/api'
import { useExportAll, useRecordExport } from './client-queries'
import type { ClientCardData } from './client-types'
import { DEFAULT_EXPORT_KEYS, DIALOG_ORDER, EXPORT_COLUMNS, UNAVAILABLE_COLUMNS, downloadText, toCsv, type ExportKey } from './export-csv'

// "Export" on the Clients page (CW-ADR-034, CW-D-12). The coach picks the columns, then either the clients on
// screen (built in the browser) or every client that matches the filters (built by the API). Both leave an audit
// row first, so a file never leaves without a record. No contact details are offered.

type Scope = 'page' | 'all'

export function ExportDialog({
  open,
  onOpenChange,
  shown,
  total,
  query,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The clients loaded on screen. */
  shown: ClientCardData[]
  /** How many clients match the filters. */
  total: number
  /** The filters as a query string for "export all" (status, search, coaches, tags, needs, sort). */
  query: string
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-[90rem] gap-4 overflow-y-auto p-5 sm:max-w-[90rem]">
        {open ? <Body shown={shown} total={total} query={query} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Body({ shown, total, query, onClose }: { shown: ClientCardData[]; total: number; query: string; onClose: () => void }) {
  const record = useRecordExport()
  const exportAll = useExportAll()
  const [keys, setKeys] = useState<ExportKey[]>(DEFAULT_EXPORT_KEYS)
  const [scope, setScope] = useState<Scope>('page')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const allSelected = keys.length === EXPORT_COLUMNS.length
  const ordered = EXPORT_COLUMNS.map((c) => c.key).filter((k) => keys.includes(k))
  const nothing = scope === 'page' ? shown.length === 0 : total === 0

  async function run() {
    setFailure(null)
    setBusy(true)
    try {
      if (scope === 'page') {
        await record.mutateAsync({ scope: 'page', rowCount: shown.length, fields: ordered })
        downloadText('clients.csv', toCsv(shown, ordered))
      } else {
        const qs = new URLSearchParams(query)
        qs.set('fields', ordered.join(','))
        downloadText('clients.csv', await exportAll.mutateAsync(qs.toString()))
      }
      toast.success('Export downloaded')
      onClose()
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && error.code === 'RATE_LIMITED'
          ? 'You have exported a lot in the last minute. Wait a moment and try again.'
          : 'We could not make the file. Nothing was downloaded. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export CSV</DialogTitle>
        <DialogDescription>Select the columns to include in your export. Every export is recorded in your gym&rsquo;s audit trail.</DialogDescription>
      </DialogHeader>

      {failure ? (
        <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
          {failure}
        </p>
      ) : null}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Which clients</legend>
        {(
          [
            ['page', `Clients on screen (${shown.length})`, 'Only the clients loaded in the list right now.'],
            ['all', `All clients that match the filters (${total})`, 'Built by the server from your current search and filters.'],
          ] as const
        ).map(([value, label, hint]) => (
          <label key={value} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-secondary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
            <input type="radio" name="export-scope" className="mt-1" checked={scope === value} onChange={() => setScope(value)} />
            <span>
              <span className="block text-sm font-bold">{label}</span>
              <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Columns</legend>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={() => setKeys(allSelected ? [] : EXPORT_COLUMNS.map((c) => c.key))}
          />
          {allSelected ? 'Deselect all' : 'Select all'}
        </label>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2.5 border-t border-border pt-3">
          {DIALOG_ORDER.map((label) => {
            const column = EXPORT_COLUMNS.find((c) => c.label === label)
            if (column) {
              return (
                <label key={label} className="flex cursor-pointer items-center gap-2 text-sm font-semibold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
                  <input
                    type="checkbox"
                    checked={keys.includes(column.key)}
                    onChange={() => setKeys((current) => (current.includes(column.key) ? current.filter((k) => k !== column.key) : [...current, column.key]))}
                  />
                  {label}
                </label>
              )
            }
            const why = UNAVAILABLE_COLUMNS.find((c) => c.label === label)?.why
            return (
              <label key={label} className="flex cursor-not-allowed items-center gap-2 text-sm font-semibold text-muted-foreground">
                <input type="checkbox" disabled checked={false} />
                <span>
                  {label}
                  <span className="block text-xs font-normal">{why === 'private' ? 'Private until the client allows it' : 'Not available yet'}</span>
                </span>
              </label>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground">A client&rsquo;s own profile (email, phone, birthday, health) stays private, so those columns are switched off for now.</p>
      </fieldset>

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="action" disabled={busy || keys.length === 0 || nothing} onClick={() => void run()}>
          {busy ? 'Making the file…' : 'Export'}
        </Button>
      </DialogFooter>
    </>
  )
}
