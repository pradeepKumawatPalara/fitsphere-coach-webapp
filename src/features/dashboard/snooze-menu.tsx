import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { AlarmClock } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useSnoozeClient, useUnsnoozeClient } from '@/features/app/queries'
import { ApiRequestError } from '@/lib/api'
import { MAX_SNOOZE_DAYS, addDays, shortDate, snoozeChoices } from './alerts'

// The clock icon of design "01b" B: hide one client's alerts from you until a day, with Undo in the toast.
// A snooze is yours alone and ends at 00:00 of the chosen day in the gym's time zone (CW-ADR-039).

const errorText = (error: unknown) =>
  error instanceof ApiRequestError && error.status === 404 ? 'This client is no longer yours to snooze.' : 'We could not snooze this client. Try again.'

/** Snooze a client, then offer Undo. Returns whether it worked. */
function useSnoozeWithUndo() {
  const snooze = useSnoozeClient()
  const unsnooze = useUnsnoozeClient()
  return async (client: { id: string; first: string }, until: string) => {
    try {
      await snooze.mutateAsync({ clientUserId: client.id, until })
      toast.success(`${client.first}'s alerts are hidden until ${shortDate(until)}`, {
        action: { label: 'Undo', onClick: () => void unsnooze.mutateAsync(client.id).catch(() => toast.error('We could not undo the snooze.')) },
      })
      return true
    } catch (error) {
      toast.error(errorText(error))
      return false
    }
  }
}

export function SnoozeMenu({ client, today }: { client: { id: string; first: string }; today: string }) {
  const snooze = useSnoozeWithUndo()
  const [picking, setPicking] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="rounded-xl text-muted-foreground" aria-label={`Snooze ${client.first}`}>
            <AlarmClock aria-hidden="true" className="size-[1.125rem]" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60">
          <DropdownMenuLabel className="text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">
            Hide {client.first}&apos;s alerts until…
          </DropdownMenuLabel>
          {snoozeChoices(today).map((c) => (
            <DropdownMenuItem key={c.label} onSelect={() => void snooze(client, c.until)}>
              {c.label}
              <small className="ml-auto text-xs font-bold text-muted-foreground">{shortDate(c.until)}</small>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setPicking(true)}>Pick a date…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PickDateDialog open={picking} client={client} today={today} onClose={() => setPicking(false)} onPick={(until) => snooze(client, until)} />
    </>
  )
}

function PickDateDialog({
  open,
  client,
  today,
  onClose,
  onPick,
}: {
  open: boolean
  client: { first: string }
  today: string
  onClose: () => void
  onPick: (until: string) => Promise<boolean>
}) {
  const min = addDays(today, 1)
  const max = addDays(today, MAX_SNOOZE_DAYS)
  const schema = z.object({
    until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.')
      .refine((d) => d >= min && d <= max, `Choose a day from ${shortDate(min)} to ${shortDate(max)}.`),
  })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { until: min } })

  function close() {
    reset({ until: min })
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Snooze {client.first}</DialogTitle>
          <DialogDescription>Their alerts stay hidden from you until this day, at most {MAX_SNOOZE_DAYS} days ahead.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) =>
            void handleSubmit(async (v) => {
              if (await onPick(v.until)) close()
            })(e)
          }
        >
          <TextField label="Show alerts again on" type="date" min={min} max={max} error={errors.until?.message} {...register('until')} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="action" disabled={isSubmitting}>
              Snooze
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** In the snoozed list: when the snooze ends, and a way to end it now. */
export function SnoozedNote({ client, snoozedUntil, timeZone }: { client: { id: string; first: string }; snoozedUntil: string; timeZone: string }) {
  const unsnooze = useUnsnoozeClient()
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(snoozedUntil))
  return (
    <span className="flex items-center gap-2">
      <span className="text-xs font-bold text-muted-foreground">Until {shortDate(day)}</span>
      <Button
        variant="outline"
        size="sm"
        className="rounded-xl"
        aria-label={`Show ${client.first}'s alerts now`}
        disabled={unsnooze.isPending}
        onClick={() => void unsnooze.mutateAsync(client.id).catch(() => toast.error('We could not show their alerts. Try again.'))}
      >
        Show now
      </Button>
    </span>
  )
}
