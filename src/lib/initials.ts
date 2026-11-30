/** "Priya Nair" becomes "PN"; an email becomes its first two letters. */
export function initials(nameOrEmail: string | null | undefined): string {
  const value = (nameOrEmail ?? '').trim()
  if (!value) return '?'
  const words = value.split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}` : value.slice(0, 2)
  return letters.toUpperCase()
}
