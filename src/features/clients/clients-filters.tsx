import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'
import { DEFAULT_FILTERS, NEEDS_OPTIONS, filtersActive, STATUS_OPTIONS, type ClientFilters, type CoachOption, type NeedsFilter, type StatusFilter, type TagOption } from './filter-options'

// Filter panel from board "02 · Clients | 2": STATUS, COACH, NEEDS, TAGS and Clear filters.

const heading = 'text-[0.6875rem] font-extrabold tracking-[1.2px] text-muted-foreground'
const option = 'flex cursor-pointer items-center gap-2.5 text-sm font-semibold'
const box = 'size-[1.125rem] m-0 accent-primary'
const count = 'ml-auto text-xs font-extrabold text-muted-foreground'

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
      <legend className={cn(heading, 'mb-3.5 p-0')}>{title}</legend>
      {children}
    </fieldset>
  )
}

const toggle = <T extends string>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

export function ClientsFilters({
  value,
  onChange,
  coaches = [],
  tags = [],
  statusCounts,
  showCoach = true,
  needsAvailable = true,
  needCounts,
}: {
  value: ClientFilters
  onChange: (next: ClientFilters) => void
  coaches?: CoachOption[]
  tags?: TagOption[]
  statusCounts?: Partial<Record<StatusFilter, number>> | undefined
  /** false for a coach: they only ever see their own clients, so there is no coach to pick. */
  showCoach?: boolean
  /** false until the compliance numbers exist (D04.1): the Needs filters cannot be answered yet. */
  needsAvailable?: boolean
  /** How many active clients have each need (from the overview); a dash until it is known. */
  needCounts?: Partial<Record<NeedsFilter, number>> | undefined
}) {
  const dirty = filtersActive(value)
  return (
    <aside aria-label="Filters" className="flex min-w-0 flex-col gap-3.5 rounded-[1.375rem] border border-border bg-card p-4">
      <Group title="STATUS">
        {STATUS_OPTIONS.map((o) => (
          <label key={o.value} className={option}>
            <input type="radio" name="client-status" className={box} checked={value.status === o.value} onChange={() => onChange({ ...value, status: o.value })} />
            {o.label}
            <small className={count}>{statusCounts?.[o.value] ?? '—'}</small>
          </label>
        ))}
      </Group>

      {showCoach ? (
        <Group title="COACH">
          {coaches.length === 0 ? (
            <p className="text-xs text-muted-foreground">No coaches to show.</p>
          ) : (
            coaches.map((c) => (
              <label key={c.id} className={option}>
                <input type="checkbox" className={box} checked={value.coaches.includes(c.id)} onChange={() => onChange({ ...value, coaches: toggle(value.coaches, c.id) })} />
                {c.label}
                <small className={count}>{c.count ?? '—'}</small>
              </label>
            ))
          )}
        </Group>
      ) : null}

      <Group title="NEEDS">
        {needsAvailable ? null : <p className="text-xs text-muted-foreground">Available once the compliance numbers are ready.</p>}
        {NEEDS_OPTIONS.map((o) => (
          <label key={o.value} className={cn(option, !needsAvailable && 'cursor-not-allowed opacity-50')}>
            <input type="checkbox" className={box} disabled={!needsAvailable} checked={value.needs.includes(o.value)} onChange={() => onChange({ ...value, needs: toggle(value.needs, o.value) })} />
            {o.label}
            <small className={count}>{o.count ?? needCounts?.[o.value] ?? '—'}</small>
          </label>
        ))}
      </Group>

      <Group title="TAGS">
        {tags.length === 0 ? (
          <p className="text-xs text-muted-foreground">No tags yet.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => {
              const on = value.tags.includes(t.id)
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ ...value, tags: toggle(value.tags, t.id) })}
                  className={cn('inline-flex h-6 items-center rounded-lg px-2 text-xs font-bold', on ? 'bg-action text-action-foreground' : 'bg-field text-foreground')}
                >
                  {t.label}
                </button>
              )
            })}
          </div>
        )}
      </Group>

      <button
        type="button"
        disabled={!dirty}
        onClick={() => onChange(DEFAULT_FILTERS)}
        className="self-start text-[0.8125rem] font-bold text-accent-text hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
      >
        Clear filters
      </button>
    </aside>
  )
}
