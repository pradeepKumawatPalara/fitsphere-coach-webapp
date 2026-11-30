import { Link, createFileRoute } from '@tanstack/react-router'

import { EmptyState, PageHeader } from '@/components/page-states'
import { Button } from '@/components/ui/button'

export const Route = createFileRoute('/_app/dashboard')({
  component: function Dashboard() {
    const { team } = Route.useRouteContext()
    return (
      <>
        <PageHeader title="Dashboard" description="Clients that need your attention." />
        {team.role === 'head_coach' ? (
          <section aria-labelledby="setup-heading" className="mb-6 space-y-4 rounded-2xl border border-border bg-card p-6">
            <div>
              <h2 id="setup-heading" className="text-xl font-extrabold">
                Let&apos;s set up {team.name}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">Alerts and stats show up here once your clients start logging.</p>
            </div>
            <ol className="space-y-2">
              {[
                { n: 1, text: 'Invite your first client', to: '/clients', action: 'Open clients' },
                { n: 2, text: 'Add your coaches', to: '/coaches', action: 'Open coaches' },
                { n: 3, text: 'Build or pick a program', to: '/programs', action: 'Open programs' },
              ].map((step) => (
                <li key={step.n} className="flex items-center gap-3 rounded-xl bg-muted p-3">
                  <span className="flex size-6 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                    {step.n}
                  </span>
                  <span className="flex-1 text-sm font-bold">{step.text}</span>
                  <Button asChild variant="outline" size="sm">
                    <Link to={step.to}>{step.action}</Link>
                  </Button>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        <EmptyState title="Nothing needs attention">Needs-attention tags will appear here once clients have plans.</EmptyState>
      </>
    )
  },
})
