import { useRef, useState, type ReactNode } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Lock } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { PasswordField, TextField } from '@/components/form-field'
import { UserAvatar } from '@/components/user-avatar'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useApi, useAuth } from '@/features/auth/auth-context'
import { AuthFlowError } from '@/features/auth/auth-service'
import { passwordSchema } from '@/features/auth/schemas'
import { useUpdateSettings } from '@/features/app/queries'
import type { Theme } from '@/features/theme/theme'
import { ApiRequestError, type Settings, type TeamRole } from '@/lib/api'
import { cn } from '@/lib/utils'
import { resizeToJpeg } from './resize-image'

// The panels of "05 · Settings" (board: Profile, Gym, Notifications, Billing, Security, Appearance).
// Only what the API can save is live. The rest says so ("Coming soon") instead of pretending to save.

const TIME_ZONES = [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])].sort()

export function SettingsCard({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-5 rounded-[1.375rem] border border-border bg-card p-6">
      <div>
        <h2 className="text-[1.375rem] font-extrabold tracking-tight">{title}</h2>
        <p className="mt-1 text-[0.8125rem] leading-[1.1875rem] text-muted-foreground">{description}</p>
      </div>
      {children}
    </section>
  )
}

/** A panel whose settings have no home in the API yet. */
export function ComingSoonCard({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <SettingsCard title={title} description={description}>
      <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
        <b className="text-foreground">Coming soon.</b> {children}
      </p>
    </SettingsCard>
  )
}

const selectClass =
  'h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none'

function ReadOnlyField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm leading-none font-medium">{label}</p>
      <p className="flex min-h-11 items-center gap-2 rounded-xl bg-field px-3 text-[0.8125rem] font-bold text-muted-foreground">
        <Lock aria-hidden="true" className="size-3.5 shrink-0" />
        {children}
      </p>
    </div>
  )
}

export function ProfileSection({
  settings,
  role,
  name,
  nameError,
  onName,
  weightUnit,
  onWeightUnit,
  timeZone,
  onTimeZone,
}: {
  settings: Settings
  role: TeamRole | undefined
  name: string
  nameError: string | undefined
  onName: (value: string) => void
  weightUnit: Settings['weightUnit']
  onWeightUnit: (value: Settings['weightUnit']) => void
  timeZone: string
  onTimeZone: (value: string) => void
}) {
  const api = useApi()
  const update = useUpdateSettings()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  // A photo is sent as soon as it is chosen: it goes to storage, not through the Save changes bar.
  async function upload(file: File) {
    setBusy(true)
    try {
      const blob = await resizeToJpeg(file)
      const { uploadUrl } = await api.post<{ uploadUrl: string }>('/v1/coach/settings/photo-upload', { contentType: 'image/jpeg', sizeBytes: blob.size })
      const put = await fetch(uploadUrl, { method: 'PUT', headers: { 'content-type': 'image/jpeg' }, body: blob })
      if (!put.ok) throw new Error('upload refused')
      await update.mutateAsync({ photoUploaded: true })
      toast.success('Photo saved')
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError && error.code === 'STORAGE_UNAVAILABLE'
          ? 'Photo upload is not set up yet.'
          : 'We could not save your photo. Try a different one.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsCard title="Profile" description="How clients and coaches see you.">
      <div className="flex flex-wrap items-center gap-4">
        <UserAvatar name={settings.displayName ?? settings.email} photoUrl={settings.photoUrl} className="size-[4.5rem]" />
        <div className="flex flex-col gap-1.5">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Choose a photo"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void upload(file)
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
              {busy ? 'Saving…' : 'Change photo'}
            </Button>
            {settings.photoUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void update.mutateAsync({ removePhoto: true }).then(() => toast.success('Photo removed'))}
              >
                Remove
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">A square JPG or PNG works best.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3.5">
        <TextField label="Name" autoComplete="name" value={name} onChange={(e) => onName(e.target.value)} error={nameError} />
        <ReadOnlyField label="Email">{settings.email}</ReadOnlyField>
        <ReadOnlyField label="Role">{role === 'head_coach' ? 'Head coach' : 'Coach'}</ReadOnlyField>
        <div className="space-y-1.5">
          <Label htmlFor="time-zone">Time zone</Label>
          <select id="time-zone" value={timeZone} onChange={(event) => onTimeZone(event.target.value)} className={selectClass}>
            {TIME_ZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Weight units</legend>
        <div className="inline-flex flex-wrap gap-0.5 rounded-xl bg-field p-1">
          {(
            [
              ['kg', 'Kilograms (kg)'],
              ['lb', 'Pounds (lb)'],
            ] as const
          ).map(([value, label]) => (
            <label
              key={value}
              className={cn(
                'flex h-9 cursor-pointer items-center rounded-[0.5625rem] px-3.5 text-[0.8125rem] font-extrabold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                weightUnit === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground',
              )}
            >
              <input type="radio" name="weight-unit" value={value} checked={weightUnit === value} onChange={() => onWeightUnit(value)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsCard>
  )
}

const THEMES: Array<{ value: Theme; label: string; preview: 'light' | 'dark' | 'system' }> = [
  { value: 'light', label: 'Light', preview: 'light' },
  { value: 'dark', label: 'Dark', preview: 'dark' },
  { value: 'system', label: 'Match my device', preview: 'system' },
]

export function AppearanceSection({ theme, onTheme }: { theme: Theme; onTheme: (value: Theme) => void }) {
  return (
    <SettingsCard title="Appearance" description="Only changes how FitSphere Coach looks for you.">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Theme</legend>
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map((option) => (
            <label
              key={option.value}
              className={cn(
                'flex cursor-pointer flex-col gap-2.5 rounded-2xl border-[1.5px] p-3 text-[0.8125rem] font-extrabold has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                theme === option.value ? 'border-primary bg-secondary' : 'border-border bg-background',
              )}
            >
              <input type="radio" name="theme" value={option.value} checked={theme === option.value} onChange={() => onTheme(option.value)} className="sr-only" />
              <span aria-hidden="true" data-pv={option.preview} className="theme-pv flex h-[4.375rem] gap-1.5 rounded-[0.625rem] border border-(--pv-line) p-2 [background:var(--pv-page)]">
                <i className="block w-[28%] rounded-md bg-(--pv-side)" />
                <i className="block flex-1 rounded-md border border-(--pv-line) bg-(--pv-card)" />
              </span>
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsCard>
  )
}

const passwordFormSchema = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword: passwordSchema, confirmPassword: z.string() })
  .refine((values) => values.newPassword === values.confirmPassword, { path: ['confirmPassword'], error: "The new passwords don't match yet." })

export function SecuritySection() {
  const { service } = useAuth()
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof passwordFormSchema>>({ resolver: zodResolver(passwordFormSchema) })

  // The password has its own button, not the Save changes bar: a wrong current password must be shown at once.
  async function change(values: z.infer<typeof passwordFormSchema>) {
    setFailure(null)
    try {
      await service.changePassword(values.currentPassword, values.newPassword)
    } catch (error) {
      const kind = error instanceof AuthFlowError ? error.failure : 'unavailable'
      setFailure(
        kind === 'invalid_credentials'
          ? 'Your current password is not right.'
          : kind === 'weak_password'
            ? 'That password is too easy to guess. Try a longer one.'
            : 'We could not change your password right now. Try again.',
      )
      return
    }
    reset()
    toast.success('Password changed')
  }

  return (
    <SettingsCard title="Security" description="Keep your account and your clients' data safe.">
      <form onSubmit={(e) => void handleSubmit(change)(e)} noValidate className="space-y-3.5">
        {failure ? (
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
            {failure}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3.5">
          <PasswordField label="Current password" autoComplete="current-password" error={errors.currentPassword?.message} {...register('currentPassword')} />
          <span />
          <PasswordField
            label="New password"
            autoComplete="new-password"
            hint="At least 10 characters, with a letter and a number."
            error={errors.newPassword?.message}
            {...register('newPassword')}
          />
          <PasswordField label="Confirm new password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')} />
        </div>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          Change password
        </Button>
      </form>
      <p className="border-t border-border pt-4 text-sm text-muted-foreground">
        <b className="text-foreground">Coming soon:</b> two-step sign-in and the list of devices you are signed in on.
      </p>
    </SettingsCard>
  )
}
