import { createContext, useContext } from 'react'

import type { Plan, PlanInput } from '@/lib/api'

// What the calendar and the Plans drawer can do with a client's plans (D08.1, CW-D-47). The provider is in
// client-calendar.tsx and the logic in use-plans-state.ts, so a day cell only asks which plan covers it and never
// knows about the API. Plans are coach-only: nothing here reaches the client app.

/**
 * What the plan drawer shows: the client's plans (board 02e), the Add plan form (plan is null) or the form of a plan
 * being changed (board 02f).
 */
export type PlansDrawer = { view: 'list' } | { view: 'form'; plan: Plan | null }

/** The result of saving: the form stays open and shows the message when it did not work. */
export type PlanSaveResult = { ok: true } | { ok: false; message: string }

export type PlanActions = {
  /** The client's own today, as the plans API reads it; null until the first read has finished. */
  today: string | null
  /** Newest first, as the API gives them. */
  plans: Plan[]
  /** True once the first read has finished (so the band is not told "no plan" while plans are still coming). */
  loaded: boolean
  loadFailed: boolean
  retry: () => void

  /** The plan drawer: null while it is closed. It follows the address (`?plan=plans`, `list`, `new` or `<id>`). */
  drawer: PlansDrawer | null
  openForm: (plan: Plan | null) => void
  /** The list of the client's plans (board 02e). */
  openList: () => void
  close: () => void
  save: (plan: Plan | null, input: PlanInput) => Promise<PlanSaveResult>
  /** Tells a failure in a toast and answers false. The drawer stays as it is: the caller decides what shows next. */
  remove: (plan: Plan) => Promise<boolean>
}

export const PlansContext = createContext<PlanActions | null>(null)

export function usePlans(): PlanActions {
  const plans = useContext(PlansContext)
  if (!plans) throw new Error('usePlans needs a PlansContext provider')
  return plans
}
