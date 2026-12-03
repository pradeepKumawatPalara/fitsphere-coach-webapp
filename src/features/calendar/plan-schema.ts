import { z } from 'zod'

import type { Plan, PlanInput, PlanWeekday } from '@/lib/api'
import { MAX_PLAN_DAYS, MAX_PLAN_WEEKS, parsePriorities, PLAN_WEEKDAYS, prioritiesText } from './plan-helpers'

// The fields of the Add plan / Edit plan form (board "02f · Add plan", D08.1, CW-D-47). Number boxes hold text, as
// the repo's other forms do; toPlanInput() turns the checked values into what the plans API takes. The limits are
// the API's (api/src/routes/client-plans.ts) and the board's wording is kept for the messages.

const note = z.string().max(300, 'Use at most 300 characters.')

export const planSchema = z
  .object({
    startDate: z.iso.date('Pick a start date.'),
    lengthUnit: z.enum(['days', 'weeks']),
    lengthValue: z.string().trim(),
    priorities: z.string(),
    mon: note,
    tue: note,
    wed: note,
    thu: note,
    fri: note,
    sat: note,
    sun: note,
  })
  .superRefine((v, ctx) => {
    const max = v.lengthUnit === 'weeks' ? MAX_PLAN_WEEKS : MAX_PLAN_DAYS
    const n = Number(v.lengthValue)
    if (!/^[0-9]+$/.test(v.lengthValue) || n < 1 || n > max) {
      ctx.addIssue({
        code: 'custom',
        path: ['lengthValue'],
        message:
          v.lengthUnit === 'weeks'
            ? `Enter how many weeks the plan runs, from 1 to ${MAX_PLAN_WEEKS}.`
            : `Enter how many days the plan runs, from 1 to ${MAX_PLAN_DAYS}.`,
      })
    }
    const priorities = parsePriorities(v.priorities)
    if (priorities.length > 20)
      ctx.addIssue({ code: 'custom', path: ['priorities'], message: 'Add up to 20 priorities.' })
    else if (priorities.some((p) => p.length > 120))
      ctx.addIssue({
        code: 'custom',
        path: ['priorities'],
        message: 'Each priority can be up to 120 characters.',
      })
  })

export type PlanValues = z.infer<typeof planSchema>

/** A new plan: starts today (or on the day it was added from), no length yet. */
export function emptyPlan(startDate: string): PlanValues {
  return {
    startDate,
    lengthUnit: 'weeks',
    lengthValue: '',
    priorities: '',
    mon: '',
    tue: '',
    wed: '',
    thu: '',
    fri: '',
    sat: '',
    sun: '',
  }
}

export function valuesOf(plan: Plan): PlanValues {
  return {
    startDate: plan.startDate,
    lengthUnit: plan.lengthUnit,
    lengthValue: String(plan.lengthValue),
    priorities: prioritiesText(plan.priorities),
    ...Object.fromEntries(PLAN_WEEKDAYS.map((d) => [d, plan.dailyNotes[d] ?? ''])),
  } as PlanValues
}

export function toPlanInput(v: PlanValues): PlanInput {
  const dailyNotes: Partial<Record<PlanWeekday, string>> = {}
  for (const d of PLAN_WEEKDAYS) if (v[d].trim() !== '') dailyNotes[d] = v[d].trim()
  return {
    startDate: v.startDate,
    lengthValue: Number(v.lengthValue),
    lengthUnit: v.lengthUnit,
    priorities: parsePriorities(v.priorities),
    dailyNotes,
  }
}
