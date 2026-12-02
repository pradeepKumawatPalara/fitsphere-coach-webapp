import { Activity, Check, Clock, Droplet, Footprints, Moon, Target, X, type LucideIcon } from 'lucide-react'

import type { Habit, HabitStatus } from '@/lib/api'

// How a habit and its status look, shared by the calendar card and the results drawer (boards "02g · Habit · 2 and 3").
// A status is always a word as well as a colour and an icon: colour is never the only signal.

export const STATUS: Record<
  HabitStatus,
  { label: string; pill: string; card: string; icon: LucideIcon | null }
> = {
  met: { label: 'Met', pill: 'bg-success-soft text-success', card: 'border-metric-touchpoints', icon: Check },
  under: {
    label: 'Under',
    pill: 'bg-danger-soft text-danger-text',
    card: 'border-[1.5px] border-danger-text',
    icon: X,
  },
  over: {
    label: 'Over',
    pill: 'bg-danger-soft text-danger-text',
    card: 'border-[1.5px] border-danger-text',
    icon: X,
  },
  missed: {
    label: 'Missed',
    pill: 'bg-danger-soft text-danger-text',
    card: 'border-[1.5px] border-danger-text',
    icon: X,
  },
  due: {
    label: 'Due today',
    pill: 'bg-accent text-accent-foreground',
    card: 'border-2 border-primary',
    icon: Clock,
  },
  planned: {
    label: 'Planned',
    pill: 'bg-field text-muted-foreground',
    card: 'border-dashed border-border bg-transparent',
    icon: null,
  },
}

/** A small icon and colour for the habits coaches give most, by name; anything else gets a target. */
export function look(h: Pick<Habit, 'name'>): { Icon: LucideIcon; tone: string } {
  const name = h.name.toLowerCase()
  if (/water|drink/.test(name)) return { Icon: Droplet, tone: 'bg-av-cyan text-av-cyan-ink' }
  if (/mobil|stretch|yoga/.test(name)) return { Icon: Activity, tone: 'bg-av-purple text-av-purple-ink' }
  if (/screen|sleep|bed/.test(name)) return { Icon: Moon, tone: 'bg-av-pink text-av-pink-ink' }
  if (/walk|step/.test(name)) return { Icon: Footprints, tone: 'bg-accent text-accent-foreground' }
  return { Icon: Target, tone: 'bg-field text-muted-foreground' }
}
