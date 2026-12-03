import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiRequestError, type ClientProfileDetails, type ClientTargetChange } from '@/lib/api'
import { SEXES } from './add-client-schema'
import { useClientProfileDetails } from './client-queries'
import { Card, EditButton, Facts } from './profile-card-parts'

// The "Personal details & address" and "Daily targets" cards of the Profile and settings tab (board 02i | 5,
// CW-ADR-045 Proposed). Both read the same call, so the page asks for the details once. A client the API will not give
// (not yours, archived) or a gym where this is not switched on shows a short message and nothing else breaks.

export type DetailsSection = 'personal' | 'targets'

const dash = '—'

function ageOf(isoDate: string, today = new Date()): number {
  const born = new Date(`${isoDate}T00:00:00Z`)
  let age = today.getUTCFullYear() - born.getUTCFullYear()
  if (
    today.getUTCMonth() < born.getUTCMonth() ||
    (today.getUTCMonth() === born.getUTCMonth() && today.getUTCDate() < born.getUTCDate())
  )
    age -= 1
  return age
}

const bornText = (iso: string | null) =>
  iso === null
    ? dash
    : `${new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} · ${ageOf(iso)} years`

const phoneText = (phone: string | null) =>
  phone === null ? dash : phone.replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2')

const sexText = (sex: string | null) => SEXES.find((s) => s.value === sex)?.label ?? dash

function addressText(address: ClientProfileDetails['profile']['address']) {
  if (!address) return dash
  return [
    address.line1,
    address.line2,
    [address.city, address.state].filter(Boolean).join(', ') + (address.pinCode ? ` ${address.pinCode}` : ''),
  ]
    .filter((line): line is string => Boolean(line && line.trim()))
    .map((line, i) => (
      <span key={i} className="block">
        {line}
      </span>
    ))
}

function Loaded({ section }: { section: DetailsSection }) {
  return (
    <div role="status" aria-live="polite" className="space-y-2">
      <span className="sr-only">
        {section === 'personal' ? 'Loading personal details' : 'Loading daily targets'}
      </span>
      <Skeleton className="h-4" />
      <Skeleton className="h-4" />
      <Skeleton className="h-4" />
      <Skeleton className="h-4" />
    </div>
  )
}

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const unavailable = error instanceof ApiRequestError && (error.status === 403 || error.status === 404)
  return (
    <ErrorState title={unavailable ? 'These details are not available' : 'We could not load these details'}>
      {unavailable ? null : (
        <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      )}
    </ErrorState>
  )
}

export function PersonalDetailsCard({
  clientId,
  name,
  onEdit,
}: {
  clientId: string
  name: string
  onEdit: (section: DetailsSection) => void
}) {
  const query = useClientProfileDetails(clientId)
  const d = query.data?.details
  return (
    <Card
      title="Personal details & address"
      action={d ? <EditButton label="Edit personal details" onClick={() => onEdit('personal')} /> : null}
    >
      {query.isPending ? <Loaded section="personal" /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {d ? (
        <Facts
          rows={[
            // the coach's own name for the client when they typed one (it shows in the client's app), else the client's own
            ['Name', [d.profile.firstName, d.profile.lastName].filter(Boolean).join(' ') || name],
            ['Email', d.email],
            ['Mobile', phoneText(d.profile.phone)],
            ['Born', bornText(d.profile.dateOfBirth)],
            [
              'Sex · Height',
              `${sexText(d.profile.sex)} · ${d.profile.heightCm === null ? dash : `${d.profile.heightCm} cm`}`,
            ],
            ['Address', addressText(d.profile.address)],
          ]}
        />
      ) : null}
    </Card>
  )
}

function Tile({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-background px-2.5 py-2">
      <span className="text-[0.625rem] font-extrabold tracking-wider text-muted-foreground uppercase">
        {label}
      </span>
      <b className="text-lg leading-6 font-extrabold tracking-tight break-words">{value}</b>
      <small className="text-[0.6875rem] font-bold text-muted-foreground">{unit}</small>
    </div>
  )
}

const num = (n: number | null) => (n === null ? dash : n.toLocaleString('en-IN'))
const kg = (n: number | null) => (n === null ? dash : String(n))

const TARGET_LABELS: Record<ClientTargetChange['kind'], { label: string; unit: string }> = {
  calories: { label: 'Calories', unit: 'kcal' },
  protein: { label: 'Protein', unit: 'g' },
  carbs: { label: 'Carbs', unit: 'g' },
  fat: { label: 'Fat', unit: 'g' },
  fibre: { label: 'Fibre', unit: 'g' },
  water: { label: 'Water', unit: 'ml' },
  steps: { label: 'Steps', unit: 'a day' },
  weeklyWorkouts: { label: 'Workouts', unit: 'a week' },
  bodyWeightKg: { label: 'Goal weight', unit: 'kg' },
}

const dayText = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

/** Every value of every target, newest first: the date it counts from, the value and who set it (CW-ADR-046, T1). */
function TargetHistory({ history }: { history: ClientTargetChange[] }) {
  return (
    <details className="group rounded-xl border border-border bg-background px-2.5 py-2">
      <summary className="cursor-pointer text-xs font-extrabold tracking-wide text-muted-foreground uppercase">
        Target history ({history.length})
      </summary>
      {history.length === 0 ? (
        <p className="m-0 mt-2 text-xs text-muted-foreground">No target has been set yet.</p>
      ) : (
        <ul className="m-0 mt-2 max-h-64 list-none space-y-1 overflow-y-auto p-0 text-[0.8125rem]">
          {history.map((change) => {
            const { label, unit } = TARGET_LABELS[change.kind]
            return (
              <li
                key={`${change.kind}-${change.day}-${change.setAt}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3"
              >
                <span className="min-w-0 font-bold">
                  {label} · {change.value.toLocaleString('en-IN')} {unit}
                </span>
                <span className="text-xs text-muted-foreground">
                  {dayText(change.day)} · {change.setBy === 'client' ? 'the client' : change.setBy}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </details>
  )
}

export function DailyTargetsCard({
  clientId,
  onEdit,
}: {
  clientId: string
  onEdit: (section: DetailsSection) => void
}) {
  const query = useClientProfileDetails(clientId)
  const d = query.data?.details
  return (
    <Card
      title="Daily targets"
      action={d ? <EditButton label="Edit daily targets" onClick={() => onEdit('targets')} /> : null}
    >
      {query.isPending ? <Loaded section="targets" /> : null}
      {query.isError ? <Failed error={query.error} onRetry={() => void query.refetch()} /> : null}
      {d ? (
        <div className="space-y-2">
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2">
            <Tile label="Calories" value={num(d.targets.calories)} unit="kcal" />
            <Tile label="Protein" value={num(d.targets.protein)} unit="g" />
            <Tile label="Carbs" value={num(d.targets.carbs)} unit="g" />
            <Tile label="Fat" value={num(d.targets.fat)} unit="g" />
            <Tile label="Fibre" value={num(d.targets.fibre)} unit="g" />
            <Tile
              label="Water"
              value={d.targets.water === null ? dash : (d.targets.water / 1000).toFixed(1)}
              unit="litres"
            />
            <Tile label="Steps" value={num(d.targets.steps)} unit="a day" />
            <Tile label="Workouts" value={num(d.targets.weeklyWorkouts)} unit="a week" />
            <Tile
              label="Weight"
              value={`${kg(d.currentWeightKg)} → ${kg(d.targets.bodyWeightKg)}`}
              unit="kg, now → goal"
            />
          </div>
          <TargetHistory history={d.targetHistory} />
        </div>
      ) : null}
    </Card>
  )
}
