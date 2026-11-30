import type { AvatarTone } from '@/components/user-avatar'

const PICKABLE: AvatarTone[] = ['blue', 'cyan', 'pink', 'green', 'purple', 'orange']

/** The same person always gets the same colour. */
export function toneFor(key: string): AvatarTone {
  let hash = 0
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PICKABLE[hash % PICKABLE.length] ?? 'blue'
}
