import { useRef, useState, type ReactNode } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { PasswordField, TextField } from '@/components/form-field'
import { ErrorState, LoadingState, PageHeader } from '@/components/page-states'
import { UserAvatar } from '@/components/user-avatar'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useAuth, useApi } from '@/features/auth/auth-context'
import { AuthFlowError } from '@/features/auth/auth-service'
import { passwordSchema } from '@/features/auth/schemas'
import { useSettings, useUpdateSettings, type SettingsPatch } from '@/features/app/queries'
import { useTheme, type Theme } from '@/features/theme/theme'
import { ApiRequestError, type Settings } from '@/lib/api'
import { resizeToJpeg } from './resize-image'

const TIME_ZONES = [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])].sort()

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div>
        <h2 className="text-lg font-extrabold">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

function ChoiceGroup<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-semibold has-[:checked]:border-primary has-[:checked]:bg-secondary has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50"
          >
            <input type="radio" name={legend} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="accent-primary" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const nameSchema = z.object({ displayName: z.string().trim().min(1, 'Enter your name.').max(80, 'Use at most 80 characters.') })
const passwordFormSchema = z.object({ currentPassword: z.string().min(1, 'Enter your current password.'), newPassword: passwordSchema })

function ProfileSection({ settings }: { settings: Settings }) {
  const api = useApi()
  const update = useUpdateSettings()
  const fileInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof nameSchema>>({ resolver: zodResolver(nameSchema), defaultValues: { displayName: settings.displayName ?? '' } })

  async function saveName(values: z.infer<typeof nameSchema>) {
    try {
      await update.mutateAsync({ displayName: values.displayName })
      toast.success('Name saved')
    } catch {
      toast.error('We could not save your name. Try again.')
    }
  }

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
    <Section title="Profile" description="Other people on your team see your name and photo.">
      <div className="flex items-center gap-4">
        <UserAvatar name={settings.displayName ?? settings.email} photoUrl={settings.photoUrl} className="size-16" />
        <div className="space-y-2">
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
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => fileInput.current?.click()}>
              {busy ? 'Saving…' : 'Change photo'}
            </Button>
            {settings.photoUrl ? (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void update.mutateAsync({ removePhoto: true }).then(() => toast.success('Photo removed'))}>
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <form onSubmit={(e) => void handleSubmit(saveName)(e)} noValidate className="max-w-sm space-y-3">
        <TextField label="Name" autoComplete="name" error={errors.displayName?.message} {...register('displayName')} />
        <p className="text-sm text-muted-foreground">Email: {settings.email}</p>
        <Button type="submit" disabled={isSubmitting}>
          Save name
        </Button>
      </form>
    </Section>
  )
}

function PasswordSection() {
  const { service } = useAuth()
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof passwordFormSchema>>({ resolver: zodResolver(passwordFormSchema) })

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
    <Section title="Password">
      <form onSubmit={(e) => void handleSubmit(change)(e)} noValidate className="max-w-sm space-y-3">
        {failure ? (
          <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
            {failure}
          </p>
        ) : null}
        <PasswordField label="Current password" autoComplete="current-password" error={errors.currentPassword?.message} {...register('currentPassword')} />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 10 characters, with a letter and a number."
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />
        <Button type="submit" disabled={isSubmitting}>
          Change password
        </Button>
      </form>
    </Section>
  )
}

export function SettingsPage() {
  const settings = useSettings()
  const update = useUpdateSettings()
  const { setTheme } = useTheme()

  async function save(patch: SettingsPatch, applied?: () => void) {
    try {
      await update.mutateAsync(patch)
      applied?.()
      toast.success('Saved')
    } catch {
      toast.error('We could not save that. Try again.')
    }
  }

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

  return (
    <div className="max-w-3xl space-y-5">
      <PageHeader title="Settings" description="Your profile and preferences. They follow you to any browser." />
      <ProfileSection key={`${data.displayName ?? ''}|${data.photoUrl ?? ''}`} settings={data} />
      <Section title="Appearance">
        <ChoiceGroup<Theme>
          legend="Theme"
          value={data.theme}
          options={[
            { value: 'system', label: 'Same as device' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          onChange={(theme) => void save({ theme }, () => setTheme(theme))}
        />
      </Section>
      <Section title="Units and time" description="How weights and times show up for you.">
        <ChoiceGroup
          legend="Weight"
          value={data.weightUnit}
          options={[
            { value: 'kg', label: 'Kilograms (kg)' },
            { value: 'lb', label: 'Pounds (lb)' },
          ]}
          onChange={(weightUnit) => void save({ weightUnit })}
        />
        <div className="max-w-sm space-y-1.5">
          <Label htmlFor="time-zone">Time zone</Label>
          <select
            id="time-zone"
            value={data.timeZone}
            onChange={(event) => void save({ timeZone: event.target.value })}
            className="h-9 w-full rounded-lg border border-input bg-card px-3 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {TIME_ZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </div>
      </Section>
      <PasswordSection />
    </div>
  )
}

