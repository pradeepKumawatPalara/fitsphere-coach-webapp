import { useState } from 'react'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { toast } from 'sonner'

import { useMe } from '@/features/auth/use-me'
import { WorkoutEditor } from '@/features/workouts/workout-editor'
import { useSettings } from '@/features/app/queries'
import type { WorkoutInput } from '@/lib/api'

// A developer page (only when running locally): the workout editor and exercise picker of Programs slice P2, before
// the program builder (P3) and the client calendar mount them. Save shows what would be sent; nothing is stored.
export const Route = createFileRoute('/_app/dev-workout')({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound()
  },
  component: function DevWorkout() {
    const me = useMe()
    const settings = useSettings()
    const [sent, setSent] = useState<WorkoutInput | null>(null)
    const [key, setKey] = useState(0)
    return (
      <div className="flex max-w-[56rem] flex-col gap-4">
        <div>
          <h1 className="text-2xl font-extrabold">Workout editor (preview)</h1>
          <p className="text-sm text-muted-foreground">
            Developer page. The search uses the real exercise list; Save only shows what would be sent.
          </p>
        </div>
        <WorkoutEditor
          key={key}
          weightUnit={settings.data?.weightUnit ?? 'kg'}
          gymName={me.data?.team?.name ?? 'Your gym'}
          onSave={(input) => {
            setSent(input)
            toast.success('Saved (preview only)')
            return Promise.resolve()
          }}
          onCancel={() => {
            setSent(null)
            setKey((k) => k + 1)
            toast('Changes discarded')
          }}
        />
        {sent ? (
          <pre
            aria-label="What would be sent"
            className="overflow-x-auto rounded-2xl border border-border bg-card p-4 text-xs"
          >
            {JSON.stringify(sent, null, 2)}
          </pre>
        ) : null}
      </div>
    )
  },
})
