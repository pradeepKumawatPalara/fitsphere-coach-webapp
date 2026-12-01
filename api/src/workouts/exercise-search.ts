// Close-match exercise search for the picker (Programs slice P2, spec section 5.2). The API decides what matches,
// never the browser. Every word typed must match a word of the exercise (name, aliases, equipment, group or the
// gym's pattern for it): as the start of the word ("squa" → "squat"), or with one typo for 4 to 6 letters and two
// for longer ("dumble" → "dumbbell"). Short forms (db, bb, kb, rdl, ohp) are expanded first.

export type SearchItem = {
  code: string | null
  customId: string | null
  name: string
  group: string | null
  logType: string | null
  equipment: string | null
  primaryMuscle: string | null
  videoUrl: string | null
  aliases: string[]
  source: 'fitsphere' | 'gym'
  pattern: string | null
}

const SHORT_FORMS: Record<string, string> = {
  db: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
  rdl: 'romanian deadlift',
  ohp: 'overhead press',
}

export function words(text: string | null | undefined): string[] {
  return (text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

/** The typed words, with short forms expanded. */
export function queryWords(q: string): string[] {
  return words(q).flatMap((w) => words(SHORT_FORMS[w] ?? w))
}

/** Edit distance (Levenshtein), stopping early once it passes `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min(
        (prev[j] ?? 0) + 1,
        (cur[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      cur.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    prev = cur
  }
  return prev[b.length] ?? max + 1
}

/** How far a typed word is from a word of the exercise: 0 for an exact start, the typo count, or null for no match. */
export function wordMatch(typed: string, word: string): number | null {
  if (word.startsWith(typed)) return 0
  if (typed.length < 4) return null
  const allowed = typed.length <= 6 ? 1 : 2
  // compare with the start of the word of the same length (a prefix with typos), and with the whole word
  const d = Math.min(distance(typed, word.slice(0, typed.length), allowed), distance(typed, word, allowed))
  return d <= allowed ? d : null
}

/** A score for an item, lower is better, or null when it does not match. */
export function score(item: SearchItem, typed: string[], raw: string): number | null {
  const name = item.name.toLowerCase()
  const q = raw.trim().toLowerCase()
  const pool = [
    ...words(item.name),
    ...item.aliases.flatMap((a) => words(a)),
    ...words(item.equipment),
    ...words(item.group),
    ...words(item.pattern),
  ]
  const nameWords = words(item.name)
  let total = 0
  let allInName = true
  for (const t of typed) {
    let best: number | null = null
    for (const w of pool) {
      const m = wordMatch(t, w)
      if (m !== null && (best === null || m < best)) best = m
      if (best === 0) break
    }
    if (best === null) return null
    total += best
    if (!nameWords.some((w) => w.startsWith(t))) allInName = false
  }
  if (name === q) return 0
  if (name.startsWith(q)) return 1
  if (total === 0 && allInName) return 2
  if (total === 0) return 3
  return 4 + total
}

export type SearchResult = {
  items: SearchItem[]
  equipment: Array<{ name: string; count: number }>
  patterns: Array<{ name: string; count: number }>
}

/** Matches, then narrows by equipment and pattern, and counts both groups over the matches. */
export function search(
  all: SearchItem[],
  options: { q: string; equipment?: string | undefined; pattern?: string | undefined; limit: number },
): SearchResult {
  const typed = queryWords(options.q)
  const hasFilter = Boolean(options.equipment || options.pattern)
  if (typed.length === 0 && !hasFilter) return { items: [], equipment: [], patterns: [] }

  const matched: Array<{ item: SearchItem; s: number }> = []
  for (const item of all) {
    const s = typed.length === 0 ? 5 : score(item, typed, options.q)
    if (s !== null) matched.push({ item, s })
  }

  const count = (pick: (i: SearchItem) => string | null) => {
    const m = new Map<string, number>()
    for (const { item } of matched) {
      const k = pick(item)
      if (k) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return [...m.entries()]
      .map(([name, n]) => ({ name, count: n }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }
  const equipment = count((i) => i.equipment).slice(0, 6)
  const patterns = count((i) => i.pattern).slice(0, 6)

  const lower = (v: string | null | undefined) => (v ?? '').toLowerCase()
  const items = matched
    .filter(({ item }) => !options.equipment || lower(item.equipment) === lower(options.equipment))
    .filter(({ item }) => !options.pattern || lower(item.pattern) === lower(options.pattern))
    .sort(
      (a, b) =>
        a.s - b.s || a.item.name.length - b.item.name.length || a.item.name.localeCompare(b.item.name),
    )
    .slice(0, options.limit)
    .map(({ item }) => item)
  return { items, equipment, patterns }
}
