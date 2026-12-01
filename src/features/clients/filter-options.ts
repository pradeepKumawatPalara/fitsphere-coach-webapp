// Options and defaults for the Clients filter panel.

/** Clients shown first, and added by each "load more" (board 02 · Clients | 2). */
export const CLIENTS_PAGE_SIZE = 9

export type StatusFilter = 'active' | 'invited' | 'archived'
export type NeedsFilter = 'overdue' | 'due_soon' | 'no_plan' | 'no_touchpoint'
export type FilterOption<T extends string> = { value: T; label: string; count?: number | undefined }
export type CoachOption = { id: string; label: string; count?: number | undefined }
export type TagOption = { id: string; label: string }

export type ClientFilters = { status: StatusFilter; coaches: string[]; needs: NeedsFilter[]; tags: string[] }
export const DEFAULT_FILTERS: ClientFilters = { status: 'active', coaches: [], needs: [], tags: [] }

export const STATUS_OPTIONS: FilterOption<StatusFilter>[] = [
  { value: 'active', label: 'Active' },
  { value: 'invited', label: 'Invited' },
  { value: 'archived', label: 'Archived' },
]
export const NEEDS_OPTIONS: FilterOption<NeedsFilter>[] = [
  { value: 'overdue', label: 'Training overdue' },
  { value: 'due_soon', label: 'Due in 2 days' },
  { value: 'no_plan', label: 'No plan' },
  { value: 'no_touchpoint', label: 'No touchpoint this week' },
]

/** True when any filter differs from the default (what "Clear filters" would reset). */
export const filtersActive = (f: ClientFilters): boolean => f.status !== DEFAULT_FILTERS.status || f.coaches.length > 0 || f.needs.length > 0 || f.tags.length > 0
