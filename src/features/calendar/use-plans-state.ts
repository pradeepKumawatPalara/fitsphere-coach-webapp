import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { toast } from 'sonner'

import { useApi } from '@/features/auth/auth-context'
import { ApiRequestError, type Plan, type PlanInput, type PlansList } from '@/lib/api'
import { planRange } from './plan-helpers'
import type { PlanActions, PlansDrawer } from './plans-context'

// The plans of one client on the calendar (D08.1, CW-D-47): one read of all the client's plans (there are few: they
// never overlap and each is a stretch of days) and the writes of the plans API (api/src/routes/client-plans.ts).
// Server state stays in TanStack Query (CLAUDE.md rule 4); after a write the list is read again, so the underline, the
// week tags and the day notes all follow what the server stored. Query key: ['plans', clientId]. Which plan the drawer
// shows is kept by the caller (the address, `?plan=new` or `?plan=<id>`), so the sidebar's Add plan can open it.

const MESSAGES: Record<string, string> = {
  PLAN_OVERLAP: 'These dates overlap another plan. Change the start date or length.',
  CLIENT_ARCHIVED: 'This client is archived. Restore them first.',
  NOT_FOUND: 'That plan no longer exists.',
  VALIDATION_FAILED: 'Some details are not valid.',
}
function failureText(error: unknown): string {
  const known = error instanceof ApiRequestError ? MESSAGES[error.code] : undefined
  return known ?? 'Something went wrong. Nothing was changed.'
}

export const plansKey = (clientId: string) => ['plans', clientId] as const

/** Which plan the drawer shows: "new" for the Add plan form, a plan's id to change it, null for closed. */
export type PlanControl = { param: string | null; set: (param: string | null) => void }

export function usePlansState(clientId: string, control: PlanControl): PlanActions {
  const api = useApi()
  const qc = useQueryClient()
  const base = `/v1/coach/clients/${clientId}/plans`

  const query = useQuery({
    queryKey: plansKey(clientId),
    queryFn: () => api.get<PlansList>(base),
  })
  const data = query.data
  const plans = useMemo(() => data?.plans ?? [], [data])
  const { param, set } = control
  // an id that is no plan (deleted, or someone else's link) shows nothing once the plans are read
  const drawer = useMemo<PlansDrawer | null>(() => {
    if (param === null) return null
    if (param === 'new') return { plan: null }
    const plan = plans.find((p) => p.id === param)
    return plan ? { plan } : null
  }, [param, plans])

  return useMemo<PlanActions>(() => {
    const refresh = () => qc.invalidateQueries({ queryKey: plansKey(clientId) })
    return {
      today: data?.today ?? null,
      plans,
      loaded: !query.isPending,
      loadFailed: query.isError,
      retry: () => void query.refetch(),

      drawer,
      openForm: (plan) => set(plan ? plan.id : 'new'),
      close: () => set(null),

      save: async (plan: Plan | null, input: PlanInput) => {
        try {
          if (plan) await api.patch(`${base}/${plan.id}`, input)
          else await api.post(base, input)
          await refresh()
          toast.success(plan ? 'Plan saved' : 'Plan added')
          set(null)
          return { ok: true as const }
        } catch (error) {
          return { ok: false as const, message: failureText(error) }
        }
      },

      remove: async (plan: Plan) => {
        try {
          await api.del(`${base}/${plan.id}`)
          await refresh()
          toast.success(`Plan ${planRange(plan)} deleted`)
          set(null)
          return true
        } catch (error) {
          toast.error(failureText(error))
          return false
        }
      },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- query's fields below stand for it
  }, [api, qc, clientId, base, drawer, data, plans, set, query.isPending, query.isError])
}
