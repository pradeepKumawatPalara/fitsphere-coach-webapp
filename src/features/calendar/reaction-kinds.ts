import { Dumbbell, Flame, Heart, PartyPopper, ThumbsDown, ThumbsUp, type LucideIcon } from 'lucide-react'

import type { ReactionKind } from '@/lib/api'

// The six reactions a coach can give to a workout or to one exercise, with the icon and the words for each.
export const REACTIONS: Array<{ kind: ReactionKind; label: string; Icon: LucideIcon }> = [
  { kind: 'thumbs_up', label: 'Thumbs up', Icon: ThumbsUp },
  { kind: 'thumbs_down', label: 'Thumbs down', Icon: ThumbsDown },
  { kind: 'strong', label: 'Strong', Icon: Dumbbell },
  { kind: 'fire', label: 'On fire', Icon: Flame },
  { kind: 'love', label: 'Love', Icon: Heart },
  { kind: 'celebrate', label: 'Celebrate', Icon: PartyPopper },
]
