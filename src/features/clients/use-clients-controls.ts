import { useState } from 'react'

import { DEFAULT_FILTERS, type ClientFilters } from './filter-options'
import { DEFAULT_SORT, type ClientsSort, type ClientsView } from './clients-toolbar'

/** The filter, search, sort and view choices of the Clients page. Lifted into a hook so the route can build the query from them. */
export function useClientsControls() {
  const [filters, setFilters] = useState<ClientFilters>(DEFAULT_FILTERS)
  const [search, setSearch] = useState('')
  const [view, setView] = useState<ClientsView>('list')
  const [sort, setSort] = useState<ClientsSort>(DEFAULT_SORT)
  return { filters, setFilters, search, setSearch, view, setView, sort, setSort }
}

export type ClientsControls = ReturnType<typeof useClientsControls>
