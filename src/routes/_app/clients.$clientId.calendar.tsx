import { createFileRoute } from '@tanstack/react-router'

import { ClientCalendar } from '@/features/calendar/client-calendar'

// The client page (header and tabs) comes from the parent route, clients.$clientId.tsx.
// The address follows CW-D-21 (calendar inside each client), which is still Proposed.
// `?workout=<id>` opens that workout's results drawer (task D07.1, the deep link).
// `?plan=list` opens the client's plans, `?plan=new` Add plan and `?plan=<id>` that plan's form (task D08.1). The
// sidebar's "Add plan" links to `?plan=plans`: the list when the client has plans, else Add plan.
export const Route = createFileRoute('/_app/clients/$clientId/calendar')({
  validateSearch: (search: Record<string, unknown>): { workout?: string; plan?: string } => ({
    ...(typeof search.workout === 'string' && search.workout !== '' ? { workout: search.workout } : {}),
    ...(typeof search.plan === 'string' && search.plan !== '' ? { plan: search.plan } : {}),
  }),
  component: function ClientCalendarRoute() {
    const { clientId } = Route.useParams()
    const { workout, plan } = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
      <ClientCalendar
        clientId={clientId}
        openWorkoutId={workout ?? null}
        onOpenWorkoutChange={(id) =>
          void navigate({ search: (old) => ({ ...old, workout: id ?? undefined }), replace: true })
        }
        openPlan={plan ?? null}
        onOpenPlanChange={(next) =>
          void navigate({ search: (old) => ({ ...old, plan: next ?? undefined }), replace: true })
        }
      />
    )
  },
})
