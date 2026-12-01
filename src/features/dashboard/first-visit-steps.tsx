import { Link } from '@tanstack/react-router'
import { UserPlus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSummary } from '@/features/app/queries'
import { cn } from '@/lib/utils'

const STEPS = [
  { n: 1, text: 'Invite your first client', to: '/clients', action: 'Invite client' },
  { n: 2, text: 'Add your coaches', to: '/coaches', action: 'Add coaches' },
  { n: 3, text: 'Build or pick a program', to: '/programs', action: 'Open programs' },
] as const

/**
 * First-visit steps for a head coach (D03.3, design "Dashboard states" F: first visit, no clients yet).
 * Shown while the team has no active clients; the count is the menu summary the head coach already loads
 * (`GET /v1/coach/summary`, whole gym for a head coach). Render it for a head coach only.
 */
export function FirstVisitSteps({ teamName }: { teamName: string }) {
  const summary = useSummary()

  if (summary.isPending) {
    return (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-48 w-full rounded-[1.25rem]" />
      </div>
    )
  }
  // The steps are a shortcut, not data: when the count cannot be loaded the rest of the dashboard still works,
  // and the sidebar already shows that the server could not be reached.
  if (summary.isError || summary.data.clients > 0) return null

  // Styled after design "01b · Dashboard states", F: first visit, no clients yet.
  return (
    <section aria-labelledby="setup-heading" className="flex flex-col gap-3.5 rounded-[1.25rem] border border-border bg-card p-6">
      <span
        aria-hidden="true"
        className="flex size-13 items-center justify-center rounded-2xl bg-accent text-accent-text"
      >
        <UserPlus className="size-6" />
      </span>
      <div>
        <h2 id="setup-heading" className="text-2xl font-extrabold">
          Let&apos;s set up {teamName}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Alerts, stats and activity show up here once your clients start logging.
        </p>
      </div>
      <ol className="flex flex-col gap-2">
        {STEPS.map((step) => (
          <li key={step.n} className="flex items-center gap-2.5 rounded-xl bg-muted px-3 py-2.5">
            <span
              className={cn(
                'flex size-7 flex-none items-center justify-center rounded-full text-sm font-bold',
                step.n === 1 ? 'bg-primary text-primary-foreground' : 'bg-border text-foreground',
              )}
            >
              {step.n}
            </span>
            <span className="flex-1 text-sm font-bold">{step.text}</span>
            {step.n === 1 ? (
              <Button asChild variant="action" size="sm" className="font-extrabold">
                <Link to={step.to}>{step.action}</Link>
              </Button>
            ) : (
              <Link
                to={step.to}
                className="rounded-md px-1 text-sm font-extrabold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {step.action}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
