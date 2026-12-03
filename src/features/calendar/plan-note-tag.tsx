import { Lock } from 'lucide-react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

// What the plan says for a day (task D08.1, CW-D-47, board "02a · Client calendar | 2"): the note as a tag at the right
// of the day's header, next to the date, up to two lines, in normal case. The board gives the whole note as a tooltip;
// here pressing the tag opens it, marked "Plan · coach only" (clients never see plans), so a keyboard and a touch
// screen reach the whole note too.

export function PlanNoteTag({ note, today }: { note: string; today: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Plan note, coach only: ${note}`}
          title={`Coach's plan for this day: ${note}. Clients don't see it.`}
          className={cn(
            'ml-auto block max-w-[72%] min-w-0 rounded-[0.4375rem] px-[0.4375rem] py-[0.1875rem] text-left text-[0.6875rem] leading-[0.875rem] font-extrabold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            today ? 'bg-white/55 text-primary-foreground' : 'bg-card text-muted-foreground',
          )}
        >
          <span className="line-clamp-2 break-words">{note}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1.5 p-3">
        <p className="m-0 flex items-center gap-1 text-[0.625rem] font-extrabold tracking-wider text-accent-text uppercase">
          <Lock className="size-3" aria-hidden="true" />
          Plan · coach only
        </p>
        <p className="m-0 text-sm font-semibold break-words">{note}</p>
      </PopoverContent>
    </Popover>
  )
}
