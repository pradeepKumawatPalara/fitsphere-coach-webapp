// The Programs page's last filters, kept in memory while the app stays open, so coming back to Programs keeps them;
// a reload starts clean (owner's request, 1 Dec 2026). Nothing is written to the browser's storage.

export type ProgramsSearch = {
  q?: string | undefined
  type?: 'standard' | 'live' | undefined
  level?: 'beginner' | 'intermediate' | 'advanced' | undefined
  templates?: boolean | undefined
}

let remembered: ProgramsSearch = {}

export const isEmptySearch = (s: ProgramsSearch) =>
  s.q === undefined && s.type === undefined && s.level === undefined && s.templates === undefined

export function rememberedProgramFilters(): ProgramsSearch {
  return remembered
}

export function rememberProgramFilters(search: ProgramsSearch) {
  remembered = search
}

/** For tests: start each one clean, as a reload would. */
export function forgetProgramFilters() {
  remembered = {}
}
