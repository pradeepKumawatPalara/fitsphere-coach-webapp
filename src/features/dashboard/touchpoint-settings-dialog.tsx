import { useId } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { GymSettings } from '@/lib/api'
import { useUpdateGymSettings } from './use-gym-settings'

// "Touchpoint settings" (head coach only; D09.3 slice S2, spec 5.5): one weekly goal for the whole gym, and the day
// the week starts, which is when the weekly count starts again.

const MAX_GOAL = 50
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

const schema = z.object({
  goal: z
    .number({ error: 'Enter a whole number from 0 to 50.' })
    .int('Enter a whole number from 0 to 50.')
    .min(0, 'Enter a whole number from 0 to 50.')
    .max(MAX_GOAL, 'Enter a whole number from 0 to 50.'),
  weekResetDay: z.number().int().min(0).max(6),
})
type Values = z.infer<typeof schema>

type Props = { open: boolean; settings: GymSettings; onClose: () => void }

export function TouchpointSettingsDialog({ open, settings, onClose }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Touchpoint settings</DialogTitle>
          <DialogDescription>
            One goal for every client in the gym. A comment, a reaction or a change to their calendar counts.
          </DialogDescription>
        </DialogHeader>
        {/* a fresh form each time it opens, filled with the saved values */}
        {open ? <SettingsForm settings={settings} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function SettingsForm({ settings, onClose }: { settings: GymSettings; onClose: () => void }) {
  const update = useUpdateGymSettings()
  const dayId = useId()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { goal: settings.touchpointWeeklyGoal, weekResetDay: settings.weekResetDay },
  })

  async function save(values: Values) {
    try {
      await update.mutateAsync({ touchpointWeeklyGoal: values.goal, weekResetDay: values.weekResetDay })
      toast.success('Touchpoint settings saved')
      onClose()
    } catch {
      toast.error('We could not save the settings. Try again.')
    }
  }

  return (
    <form noValidate className="space-y-4" onSubmit={(e) => void handleSubmit(save)(e)}>
      <TextField
        label="Weekly touchpoints per client"
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_GOAL}
        step={1}
        hint="0 means no weekly goal."
        error={errors.goal?.message}
        {...register('goal', { valueAsNumber: true })}
      />
      <div className="space-y-1.5">
        <Label htmlFor={dayId}>Week starts on</Label>
        <select
          id={dayId}
          className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          {...register('weekResetDay', { valueAsNumber: true })}
        >
          {WEEKDAYS.map((day, i) => (
            <option key={day} value={i}>
              {day}
            </option>
          ))}
        </select>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="action" disabled={isSubmitting}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
