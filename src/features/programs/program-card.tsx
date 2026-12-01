import { MoreHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ProgramCard as Program } from '@/lib/api'
import { cn } from '@/lib/utils'
import { LEVEL_LABEL, activeLabel, lengthLabel, rhythmLabel, tintFor } from './program-labels'

// A program card from board "04 · Programs": a tinted top with the type, length and rhythm, then the name,
// description, level, active clients and owner. The action at the bottom is Edit (can edit), View (a head
// coach's program seen by a coach) or Use a copy (a FitSphere template). The "⋯" menu is not on the board.

export type ProgramActions = {
  open: (p: Program) => void
  copy: (p: Program) => void
  settings: (p: Program) => void
  archive: (p: Program) => void
}

const chip = 'inline-flex h-6 items-center rounded-lg px-2 text-xs font-extrabold'

export function ProgramCardView({ program: p, actions }: { program: Program; actions: ProgramActions }) {
  const primary = p.isTemplate ? 'Use a copy' : p.canEdit ? 'Edit' : 'View'
  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-[1.375rem] border border-border bg-card">
      <div className={cn('flex min-h-[8.5rem] flex-col gap-1 p-4 text-foreground', tintFor(p.id))}>
        <div className="flex items-center justify-between">
          <span className={cn(chip, 'bg-card/70 tracking-wide')}>
            {p.type === 'live' ? 'LIVE' : 'STANDARD'}
          </span>
          <ProgramMenu program={p} actions={actions} />
        </div>
        <p className="mt-auto text-[2.5rem] leading-10 font-extrabold tracking-tight">{lengthLabel(p)}</p>
        <p className="text-xs font-extrabold text-foreground/75">{rhythmLabel(p)}</p>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 px-[1.125rem] pt-3.5 pb-4">
        <button
          type="button"
          onClick={() => actions.open(p)}
          className="self-start rounded-md text-left text-[1.0625rem] font-extrabold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {p.name}
        </button>
        {p.description ? (
          <p className="line-clamp-2 text-sm leading-[1.1875rem] text-muted-foreground">{p.description}</p>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          <span className={cn(chip, 'bg-field font-bold')}>{LEVEL_LABEL[p.level]}</span>
        </div>
        <div className="mt-auto flex items-center gap-2 border-t border-border pt-2.5">
          {p.clientInitials.length > 0 ? (
            <div className="flex -space-x-2" aria-hidden="true">
              {p.clientInitials.map((i, n) => (
                <span
                  key={`${i}-${n}`}
                  className="flex size-[1.875rem] items-center justify-center rounded-full border-2 border-card bg-field text-[0.625rem] font-extrabold"
                >
                  {i}
                </span>
              ))}
            </div>
          ) : null}
          <span className="flex-1 text-xs text-muted-foreground">{activeLabel(p.activeClients)}</span>
          {p.owner ? (
            <span
              title={p.owner.name ?? undefined}
              className="flex size-[1.625rem] items-center justify-center rounded-full bg-av-orange text-[0.5625rem] font-extrabold text-av-orange-ink"
            >
              <span aria-hidden="true">{p.owner.initials}</span>
              <span className="sr-only">By {p.owner.name ?? 'unknown'}</span>
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => (p.isTemplate ? actions.copy(p) : actions.open(p))}
            className="rounded-md text-[0.8125rem] font-extrabold text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            aria-label={`${primary} ${p.name}`}
          >
            {primary}
          </button>
        </div>
      </div>
    </article>
  )
}

function ProgramMenu({ program: p, actions }: { program: Program; actions: ProgramActions }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-foreground hover:bg-card/50"
          aria-label={`More for ${p.name}`}
        >
          <MoreHorizontal aria-hidden="true" className="size-[1.0625rem]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {p.isTemplate ? (
          <>
            <DropdownMenuItem onSelect={() => actions.open(p)}>Preview</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.copy(p)}>Use a copy</DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem onSelect={() => actions.open(p)}>Open</DropdownMenuItem>
            {p.canEdit ? (
              <DropdownMenuItem onSelect={() => actions.settings(p)}>Settings</DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => actions.copy(p)}>Duplicate</DropdownMenuItem>
            {p.canEdit ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => actions.archive(p)}>
                  Archive
                </DropdownMenuItem>
              </>
            ) : null}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
