import { MoreHorizontal } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { UserAvatar } from '@/components/user-avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ProgramCard as Program } from '@/lib/api'
import { toneFor } from '@/lib/avatar-tone'
import { cn } from '@/lib/utils'
import { LEVEL_LABEL, activeLabel, lengthLabel, rhythmLabel, tintFor } from './program-labels'

// A program card from board "04 · Programs": a tinted top with the type, length and rhythm, then the name,
// description, level, active clients and owner. The action at the bottom is Edit (can edit) or View (a head
// coach's program seen by a coach). No templates or copies (owner, 2 Dec 2026). Styled as board "04 · Programs ·
// DARK" (D08.3, 3 Dec 2026): 24px corners, six top tints (Live always purple), a light STANDARD tag and a purple
// LIVE tag, the level as a grey pill, and each owner in their own avatar colour.

export type ProgramActions = {
  open: (p: Program) => void
  settings: (p: Program) => void
  archive: (p: Program) => void
}

const tag = 'inline-flex h-6 items-center rounded-full px-[0.5625rem] text-xs font-extrabold'

export function ProgramCardView({ program: p, actions }: { program: Program; actions: ProgramActions }) {
  const primary = p.canEdit ? 'Edit' : 'View'
  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-border bg-card">
      <div className={cn('flex min-h-[7.375rem] flex-col gap-1.5 px-[1.125rem] py-4 text-foreground', tintFor(p))}>
        <div className="flex items-center justify-between">
          {/* the board: a purple LIVE tag; a light STANDARD tag with dark letters in both themes */}
          <span className={cn(tag, p.type === 'live' ? 'bg-av-purple text-av-purple-ink' : 'bg-white/60 text-primary-foreground')}>
            {p.type === 'live' ? 'LIVE' : 'STANDARD'}
          </span>
          <ProgramMenu program={p} actions={actions} />
        </div>
        <p className="mt-auto text-[2.5rem] leading-10 font-extrabold tracking-tight">{lengthLabel(p)}</p>
        <p className="text-xs font-extrabold text-muted-foreground">{rhythmLabel(p)}</p>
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
          <p className="line-clamp-2 text-[0.8125rem] leading-[1.1875rem] text-muted-foreground">{p.description}</p>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          <span className={cn(tag, 'bg-field text-muted-foreground')}>{LEVEL_LABEL[p.level]}</span>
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
            // each coach keeps their own avatar colour, as on the board (Rahul orange, Neha green, Arjun blue)
            <span title={p.owner.name ?? undefined} className="flex">
              <UserAvatar
                name={p.owner.name ?? p.owner.initials}
                tone={toneFor(p.owner.userId ?? p.owner.initials)}
                className="size-[1.625rem] [&_[data-slot=avatar-fallback]]:text-[0.5625rem]"
              />
              <span className="sr-only">By {p.owner.name ?? 'unknown'}</span>
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => actions.open(p)}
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
        <DropdownMenuItem onSelect={() => actions.open(p)}>Open</DropdownMenuItem>
        {p.canEdit ? (
          <>
            <DropdownMenuItem onSelect={() => actions.settings(p)}>Settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => actions.archive(p)}>
              Archive
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
