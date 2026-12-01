import { useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAssignableClients, useAssignClient, useCoachClients, useDeactivateCoach, useMakeHeadCoach, useMoveClient } from '@/features/app/queries'
import { useAuth } from '@/features/auth/auth-context'
import { AuthFlowError } from '@/features/auth/auth-service'
import { ApiRequestError, type CoachClient, type CoachMember } from '@/lib/api'
import { coachName, receivers } from './coach-utils'

const firstName = (name: string) => name.split(/\s+/)[0] ?? name

const API_MESSAGES: Record<string, string> = {
  REASSIGNMENT_REQUIRED: 'Choose a new coach for every client first.',
  INVALID_COACH: 'That person cannot take clients. Pick another coach.',
  CANNOT_DEACTIVATE_HEAD: 'Hand over the team to another coach before deactivating the head coach.',
}
const messageFor = (error: unknown, fallback: string) => (error instanceof ApiRequestError ? (API_MESSAGES[error.code] ?? fallback) : fallback)

function CoachSelect({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (id: string) => void; options: CoachMember[] }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm leading-none font-medium">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
        <option value="">Choose a coach</option>
        {options.map((c) => (
          <option key={c.userId} value={c.userId}>
            {coachName(c)}
          </option>
        ))}
      </select>
    </div>
  )
}

function Failure({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm font-semibold text-destructive">
      {children}
    </p>
  )
}

// "Move {client}" (design: Coaches, state D). The client keeps targets, plans and history.
export function MoveClientDialog({ client, from, coaches, onClose }: { client: CoachClient | null; from: CoachMember; coaches: CoachMember[]; onClose: () => void }) {
  const move = useMoveClient()
  const [to, setTo] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const name = client?.name ?? 'this client'
  const target = coaches.find((c) => c.userId === to)

  function close() {
    setTo('')
    setFailure(null)
    onClose()
  }

  async function submit() {
    if (!client || !target) return
    setFailure(null)
    try {
      await move.mutateAsync({ clientUserId: client.userId, toCoachUserId: target.userId })
      toast.success(`${name} moved to ${coachName(target)}`)
      close()
    } catch (error) {
      setFailure(messageFor(error, 'We could not move the client. Try again.'))
    }
  }

  return (
    <Dialog open={client !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {name}</DialogTitle>
          <DialogDescription>
            {firstName(name)} keeps their targets, plans and history. {coachName(from)} loses access straight away and {firstName(name)} is told their coach changed.
          </DialogDescription>
        </DialogHeader>
        {failure ? <Failure>{failure}</Failure> : null}
        <p className="text-sm font-semibold">
          {coachName(from)} → {target ? coachName(target) : '…'}
        </p>
        <CoachSelect id="move-to" label="New coach" value={to} onChange={setTo} options={receivers(coaches, from.userId)} />
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="action" disabled={!target || move.isPending} onClick={() => void submit()}>
            Move client
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const ASSIGN_PAGE = { limit: 50, offset: 0 }

// "Assign client": pick one of the gym's active clients for this coach. A client who has another coach
// is moved (that coach loses access); a client with nobody just gets this coach.
export function AssignClientDialog({ coach, coaches, open, onClose }: { coach: CoachMember; coaches: CoachMember[]; open: boolean; onClose: () => void }) {
  const assign = useAssignClient()
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const list = useAssignableClients(open ? coach.userId : null, search, ASSIGN_PAGE)
  const clients = list.data?.clients ?? []
  const total = list.data?.total ?? 0
  const chosen = clients.find((c) => c.userId === picked)
  const coachLabel = (userId: string | null) => {
    const found = coaches.find((c) => c.userId === userId)
    return found ? coachName(found) : null
  }

  function close() {
    setSearch('')
    setPicked('')
    setFailure(null)
    onClose()
  }

  async function submit() {
    if (!chosen) return
    setFailure(null)
    try {
      await assign.mutateAsync({ coachUserId: coach.userId, clientUserId: chosen.userId })
      toast.success(`${chosen.name ?? 'The client'} assigned to ${coachName(coach)}`)
      close()
    } catch (error) {
      setFailure(messageFor(error, 'We could not assign the client. Try again.'))
    }
  }

  const from = chosen ? coachLabel(chosen.currentCoachUserId) : null

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign a client to {coachName(coach)}</DialogTitle>
          <DialogDescription>
            Pick a client. If another coach has them now, that coach loses access straight away. The client keeps their targets, plans and history.
          </DialogDescription>
        </DialogHeader>
        {failure ? <Failure>{failure}</Failure> : null}
        <label className="flex h-10 items-center gap-2 rounded-xl border border-input bg-background px-3 text-sm">
          <span className="sr-only">Search clients</span>
          <input
            placeholder="Search clients"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPicked('')
            }}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          />
        </label>
        {list.isPending ? (
          <p className="text-sm text-muted-foreground">Loading clients…</p>
        ) : list.isError ? (
          <Failure>We could not load the clients. Close this and try again.</Failure>
        ) : clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">{search.trim() ? 'No clients match. Clear the search to see everyone.' : `Every active client already has ${firstName(coachName(coach))}, or the gym has no clients yet.`}</p>
        ) : (
          <fieldset className="max-h-72 overflow-y-auto rounded-xl border border-border">
            <legend className="sr-only">Clients you can assign</legend>
            {clients.map((c) => {
              const withCoach = coachLabel(c.currentCoachUserId)
              return (
                <label key={c.userId} className="flex cursor-pointer items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0 has-[:checked]:bg-accent">
                  <input type="radio" name="assign-client" value={c.userId} checked={picked === c.userId} onChange={() => setPicked(c.userId)} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-sm">{c.name ?? 'Unnamed client'}</b>
                    <span className="block truncate text-xs font-semibold text-muted-foreground">{withCoach ? `With ${withCoach}` : 'No coach yet'}</span>
                  </span>
                </label>
              )
            })}
          </fieldset>
        )}
        {total > clients.length ? <p className="text-xs text-muted-foreground">Showing the first {clients.length} of {total}. Search to find the others.</p> : null}
        {chosen && from ? (
          <p className="text-sm font-semibold">
            {from} → {coachName(coach)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="action" disabled={!chosen || assign.isPending} onClick={() => void submit()}>
            Assign client
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// "Deactivate {coach}?" (design: Coaches, state E). Their clients must go to someone first.
export function DeactivateCoachDialog({ coach, coaches, onClose }: { coach: CoachMember | null; coaches: CoachMember[]; onClose: () => void }) {
  const clients = useCoachClients(coach?.userId ?? null)
  const deactivate = useDeactivateCoach()
  const [mode, setMode] = useState<'all' | 'each'>('all')
  const [allTo, setAllTo] = useState('')
  const [each, setEach] = useState<Record<string, string>>({})
  const [failure, setFailure] = useState<string | null>(null)

  const name = coach ? coachName(coach) : ''
  const list = clients.data?.clients ?? []
  const total = clients.data?.total ?? 0
  const options = coach ? receivers(coaches, coach.userId) : []
  const tooMany = total > list.length
  const ready = clients.isSuccess && !tooMany && (list.length === 0 || (mode === 'all' ? allTo !== '' : list.every((c) => (each[c.userId] ?? '') !== '')))

  function close() {
    setMode('all')
    setAllTo('')
    setEach({})
    setFailure(null)
    onClose()
  }

  async function submit() {
    if (!coach) return
    setFailure(null)
    try {
      // A coach with no clients needs no new coach: an empty list of assignments is enough.
      const plan = list.length > 0 && mode === 'all' ? { allTo } : { assignments: list.map((c) => ({ clientUserId: c.userId, toCoachUserId: each[c.userId] ?? '' })) }
      await deactivate.mutateAsync({ coachUserId: coach.userId, ...plan })
      toast.success(`${name} deactivated`)
      close()
    } catch (error) {
      setFailure(messageFor(error, 'We could not deactivate the coach. Try again.'))
    }
  }

  const count = list.length
  return (
    <Dialog open={coach !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Deactivate {name}?</DialogTitle>
          <DialogDescription>
            They will be signed out and lose access right away. Their plans and notes stay.
            {count > 0 ? ` First choose where their ${count} ${count === 1 ? 'client goes' : 'clients go'}.` : ''}
          </DialogDescription>
        </DialogHeader>
        {failure ? <Failure>{failure}</Failure> : null}
        {clients.isError ? <Failure>We could not load their clients. Close this and try again.</Failure> : null}
        {tooMany ? <Failure>This coach has more than {list.length} clients. Move some of them first, then deactivate.</Failure> : null}
        {count > 0 && !tooMany ? (
          <fieldset className="space-y-3">
            <legend className="sr-only">Where do the clients go?</legend>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="radio" name="reassign-mode" checked={mode === 'all'} onChange={() => setMode('all')} />
              All to one coach
            </label>
            {mode === 'all' ? <CoachSelect id="all-to" label="New coach for all clients" value={allTo} onChange={setAllTo} options={options} /> : null}
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="radio" name="reassign-mode" checked={mode === 'each'} onChange={() => setMode('each')} />
              Pick a coach for each client
            </label>
            {mode === 'each' ? (
              <div className="space-y-2">
                {list.map((c) => (
                  <CoachSelect key={c.userId} id={`each-${c.userId}`} label={`New coach for ${c.name ?? 'client'}`} value={each[c.userId] ?? ''} onChange={(id) => setEach((prev) => ({ ...prev, [c.userId]: id }))} options={options} />
                ))}
              </div>
            ) : null}
          </fieldset>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!ready || deactivate.isPending} onClick={() => void submit()}>
            {count > 0 ? `Move ${count} ${count === 1 ? 'client' : 'clients'} and deactivate` : 'Deactivate'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// "Make {coach} head coach?" (design: Coaches, state F). Needs the signed-in person's password.
export function MakeHeadDialog({ coach, onClose }: { coach: CoachMember | null; onClose: () => void }) {
  const { service } = useAuth()
  const makeHead = useMakeHeadCoach()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const name = coach ? coachName(coach) : ''

  function close() {
    setPassword('')
    setFailure(null)
    onClose()
  }

  async function submit() {
    if (!coach) return
    setFailure(null)
    try {
      await service.confirmPassword(password)
    } catch (error) {
      setFailure(error instanceof AuthFlowError && error.failure === 'invalid_credentials' ? 'That password is not right.' : 'We could not check your password. Try again.')
      return
    }
    try {
      await makeHead.mutateAsync(coach.userId)
    } catch (error) {
      setFailure(messageFor(error, 'We could not hand over the team. Try again.'))
      return
    }
    toast.success(`${name} is now the head coach`)
    close()
    // You are a coach now, so this page is no longer yours.
    await navigate({ to: '/dashboard' })
  }

  return (
    <Dialog open={coach !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>Make {name} head coach?</DialogTitle>
            <DialogDescription>
              A gym has one head coach. {firstName(name)} will manage coaches and settings. You become a coach and keep your clients.
            </DialogDescription>
          </DialogHeader>
          {failure ? <Failure>{failure}</Failure> : null}
          <TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="action" disabled={password === '' || makeHead.isPending}>
              Hand over
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
