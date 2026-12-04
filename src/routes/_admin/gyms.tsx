import { createFileRoute } from '@tanstack/react-router'

import { DEFAULT_GYM_FILTERS, type GymFilters } from '@/features/gyms/gym-queries'
import { GymsPage } from '@/features/gyms/gyms-page'

type GymsSearch = Partial<GymFilters> & { gym?: string }

const STATUSES: ReadonlyArray<GymFilters['status']> = ['all', 'active', 'pending', 'expired', 'none']
const SINCE: ReadonlyArray<GymFilters['since']> = ['any', '7', '30']
const SORTS: ReadonlyArray<GymFilters['sort']> = ['new', 'name', 'clients']

const pick = <T extends string>(value: unknown, allowed: ReadonlyArray<T>, fallback: T): T | undefined => {
  const found = allowed.find((a) => a === value)
  return found && found !== fallback ? found : undefined
}

// Filters and the open gym live in the address, so a refresh or a shared link keeps the same view.
// Default values are left out to keep the address short.
export const Route = createFileRoute('/_admin/gyms')({
  validateSearch: (search: Record<string, unknown>): GymsSearch => {
    const out: GymsSearch = {}
    if (typeof search.q === 'string' && search.q.trim() !== '') out.q = search.q.slice(0, 100)
    const status = pick(search.status, STATUSES, DEFAULT_GYM_FILTERS.status)
    if (status) out.status = status
    const since = pick(typeof search.since === 'number' ? String(search.since) : search.since, SINCE, DEFAULT_GYM_FILTERS.since)
    if (since) out.since = since
    const sort = pick(search.sort, SORTS, DEFAULT_GYM_FILTERS.sort)
    if (sort) out.sort = sort
    if (typeof search.gym === 'string' && search.gym !== '') out.gym = search.gym
    return out
  },
  component: function Gyms() {
    const search = Route.useSearch()
    const navigate = Route.useNavigate()
    const filters: GymFilters = { ...DEFAULT_GYM_FILTERS, ...search }
    const toSearch = (next: GymFilters, gym: string | undefined): GymsSearch => {
      const out: GymsSearch = {}
      if (next.q.trim()) out.q = next.q
      if (next.status !== DEFAULT_GYM_FILTERS.status) out.status = next.status
      if (next.since !== DEFAULT_GYM_FILTERS.since) out.since = next.since
      if (next.sort !== DEFAULT_GYM_FILTERS.sort) out.sort = next.sort
      if (gym) out.gym = gym
      return out
    }
    return (
      <GymsPage
        filters={filters}
        selected={search.gym}
        onFilters={(next) => void navigate({ search: toSearch(next, search.gym), replace: true })}
        onSelect={(gym) => void navigate({ search: toSearch(filters, gym) })}
      />
    )
  },
})
