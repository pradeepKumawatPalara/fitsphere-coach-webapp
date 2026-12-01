import { useState } from 'react'
import { Bell, Building2, Contrast, CreditCard, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/use-me'
import { useSettings, useUpdateSettings, type SettingsPatch } from '@/features/app/queries'
import { useTheme, type Theme } from '@/features/theme/theme'
import type { Settings } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AppearanceSection, ComingSoonCard, ProfileSection, SecuritySection } from './settings-sections'

// "05 · Settings" (canvas board): a section menu on the left, one panel on the right, and an
// "unsaved changes" bar. Name, time zone, weight unit and theme wait for Save changes; a photo and a
// password change are sent by their own buttons.

type SectionKey = 'profile' | 'gym' | 'notifications' | 'billing' | 'security' | 'appearance'

const SECTIONS: Array<{ key: SectionKey; label: string; icon: LucideIcon }> = [
  { key: 'profile', label: 'Profile', icon: UserRound },
  { key: 'gym', label: 'Gym', icon: Building2 },
  { key: 'notifications', label: 'Notifications', icon: Bell },
  { key: 'billing', label: 'Billing', icon: CreditCard },
  { key: 'security', label: 'Security', icon: ShieldCheck },
  { key: 'appearance', label: 'Appearance', icon: Contrast },
]

const nameSchema = z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.')

type Edits = { displayName?: string; theme?: Theme; weightUnit?: Settings['weightUnit']; timeZone?: string }

export function SettingsPage() {
  const settings = useSettings()
  const update = useUpdateSettings()
  const me = useMe()
  const { setTheme } = useTheme()
  const [section, setSection] = useState<SectionKey>('profile')
  const [edits, setEdits] = useState<Edits>({})
  const [nameError, setNameError] = useState<string | undefined>()

  if (settings.isPending) return <LoadingState label="Loading your settings" />
  if (settings.isError) {
    return (
      <ErrorState title="We could not load your settings">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void settings.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )
  }
  const data = settings.data

  const name = edits.displayName ?? data.displayName ?? ''
  const theme = edits.theme ?? data.theme
  const weightUnit = edits.weightUnit ?? data.weightUnit
  const timeZone = edits.timeZone ?? data.timeZone

  // Only what really changed is sent.
  const patch: SettingsPatch = {}
  if (name.trim() !== (data.displayName ?? '')) patch.displayName = name.trim()
  if (theme !== data.theme) patch.theme = theme
  if (weightUnit !== data.weightUnit) patch.weightUnit = weightUnit
  if (timeZone !== data.timeZone) patch.timeZone = timeZone
  const dirty = Object.keys(patch).length > 0

  function edit(next: Edits) {
    setEdits((current) => ({ ...current, ...next }))
  }

  function discard() {
    setEdits({})
    setNameError(undefined)
  }

  async function save() {
    if (patch.displayName !== undefined) {
      const checked = nameSchema.safeParse(patch.displayName)
      if (!checked.success) {
        setNameError(checked.error.issues[0]?.message ?? 'Enter your name.')
        setSection('profile')
        return
      }
    }
    setNameError(undefined)
    try {
      await update.mutateAsync(patch)
      if (patch.theme) setTheme(patch.theme)
      setEdits({})
      toast.success('Settings saved')
    } catch {
      toast.error('We could not save your changes. Try again.')
    }
  }

  const team = me.data?.team
  const who = data.displayName ?? data.email
  const subtitle = team ? `${who} · ${team.role === 'head_coach' ? 'head coach' : 'coach'} at ${team.name}` : who

  return (
    <div className="space-y-5 pb-24">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight">Settings</h1>
        <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">{subtitle}</p>
      </div>

      <div className="grid grid-cols-[15rem_minmax(0,1fr)] items-start gap-5">
        <nav aria-label="Settings sections" className="sticky top-4 flex flex-col gap-0.5 rounded-[1.375rem] border border-border bg-card p-2">
          {SECTIONS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-current={section === key ? 'page' : undefined}
              onClick={() => setSection(key)}
              className={cn(
                'flex h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-extrabold focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                section === key ? 'bg-secondary text-accent-text' : 'text-muted-foreground hover:bg-background hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-[1.125rem]" />
              {label}
            </button>
          ))}
        </nav>

        <div className="min-w-0">
          {section === 'profile' ? (
            <ProfileSection
              key={`${data.displayName ?? ''}|${data.photoUrl ?? ''}`}
              settings={data}
              role={team?.role}
              name={name}
              nameError={nameError}
              onName={(value) => {
                setNameError(undefined)
                edit({ displayName: value })
              }}
              weightUnit={weightUnit}
              onWeightUnit={(value) => edit({ weightUnit: value })}
              timeZone={timeZone}
              onTimeZone={(value) => edit({ timeZone: value })}
            />
          ) : null}
          {section === 'gym' ? (
            <ComingSoonCard title="Gym" description="Shared by everyone at your gym. Only head coaches can change it.">
              Gym name, city, week start and the default check-in day will be set here.
            </ComingSoonCard>
          ) : null}
          {section === 'notifications' ? (
            <ComingSoonCard title="Notifications" description="Choose what reaches you, and where.">
              Choosing which alerts reach you, by email or push, and quiet hours, will be set here.
            </ComingSoonCard>
          ) : null}
          {section === 'billing' ? (
            <ComingSoonCard title="Billing" description="Your plan, invoices and payment method.">
              Billing details will show here once pricing is decided.
            </ComingSoonCard>
          ) : null}
          {section === 'security' ? <SecuritySection /> : null}
          {section === 'appearance' ? <AppearanceSection theme={theme} onTheme={(value) => edit({ theme: value })} /> : null}
        </div>
      </div>

      {dirty ? (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center gap-3 rounded-[1.125rem] bg-action py-2.5 pr-2.5 pl-[1.125rem] text-sm font-bold text-action-foreground shadow-2xl"
        >
          <span>You have unsaved changes</span>
          <Button type="button" variant="outline" size="sm" className="border-current/30 bg-transparent text-inherit hover:bg-white/10 hover:text-inherit" onClick={discard}>
            Discard
          </Button>
          <Button type="button" size="sm" className="bg-background text-foreground hover:bg-background/90" disabled={update.isPending} onClick={() => void save()}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
