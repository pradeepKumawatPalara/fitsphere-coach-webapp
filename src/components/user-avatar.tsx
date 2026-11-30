import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { initials } from '@/lib/initials'
import { cn } from '@/lib/utils'

/** The pale tints the design gives avatars (a tint with a darker letter). */
export type AvatarTone = 'blue' | 'cyan' | 'pink' | 'green' | 'purple' | 'orange' | 'plain'

const TONES: Record<AvatarTone, string> = {
  blue: 'bg-av-blue text-av-blue-ink',
  cyan: 'bg-av-cyan text-av-cyan-ink',
  pink: 'bg-av-pink text-av-pink-ink',
  green: 'bg-av-green text-av-green-ink',
  purple: 'bg-av-purple text-av-purple-ink',
  orange: 'bg-av-orange text-av-orange-ink',
  plain: 'bg-secondary text-secondary-foreground',
}
export function UserAvatar({
  name,
  photoUrl,
  className,
  tone = 'plain',
}: {
  name: string | null | undefined
  photoUrl?: string | null | undefined
  className?: string
  tone?: AvatarTone
}) {
  return (
    <Avatar className={className}>
      {photoUrl ? <AvatarImage src={photoUrl} alt="" /> : null}
      <AvatarFallback className={cn('text-xs font-extrabold', TONES[tone])}>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
