import { useQuery } from '@tanstack/react-query'

import { meQueryOptions, useAuth } from './auth-context'

export function useMe() {
  const { getToken } = useAuth()
  return useQuery(meQueryOptions(getToken))
}
