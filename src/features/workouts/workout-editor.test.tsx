import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import { AuthProvider } from '@/features/auth/auth-provider'
import type { ExerciseHit, WorkoutContent, WorkoutInput } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API } from '@/test/render-app'
import { server } from '@/test/server'
import { letters, moveWithinBlock, toDraft, toInput } from './workout-draft'
import { WorkoutEditor } from './workout-editor'

// Exercise picker and workout editor (Programs slice P2, spec 5.5): AC-WRK-10 to 13, 15 and 16.

const hit = (over: Partial<ExerciseHit> & { name: string }): ExerciseHit => ({
  code: over.name.toLowerCase().replace(/\s+/g, '-'),
  customId: null,
  group: 'barbell',
  logType: 'weight_reps',
  equipment: 'Barbell',
  primaryMuscle: 'Legs',
  videoUrl: null,
  source: 'fitsphere',
  pattern: null,
  ...over,
})
const HITS: ExerciseHit[] = [
  hit({ name: 'Back Squat' }),
  hit({ name: 'Goblet Squat', equipment: 'Dumbbell' }),
  hit({ name: 'Plank', logType: 'time', equipment: 'Bodyweight' }),
  hit({ name: 'Stationary Bike', logType: 'distance_time', equipment: 'Cardio machine' }),
  hit({
    name: 'Box squat to 40 cm',
    code: null,
    customId: '11111111-1111-4111-8111-111111111111',
    source: 'gym',
    logType: null,
    pattern: 'Squat',
  }),
]

function serveSearch() {
  const seen: string[] = []
  server.use(
    http.get(`${API}/v1/coach/exercises`, ({ request }) => {
      const url = new URL(request.url)
      seen.push(url.search)
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const equipment = url.searchParams.get('equipment')
      let rows = HITS.filter((h) => h.name.toLowerCase().includes(q.slice(0, 4)))
      const counts = [...new Set(rows.map((r) => r.equipment))].map((name) => ({
        name: name ?? '',
        count: rows.filter((r) => r.equipment === name).length,
      }))
      if (equipment) rows = rows.filter((r) => r.equipment === equipment)
      return HttpResponse.json({ exercises: rows, equipment: counts, patterns: [] })
    }),
  )
  return seen
}

function renderEditor(props: { initial?: WorkoutContent; unit?: 'kg' | 'lb' } = {}) {
  const onSave = vi.fn<(input: WorkoutInput) => Promise<void>>(() => Promise.resolve())
  const onCancel = vi.fn()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider service={createFakeAuth({ accessToken: 'token', email: 'coach@example.test' })}>
        <WorkoutEditor
          initial={props.initial}
          weightUnit={props.unit ?? 'kg'}
          gymName="Iron Gym"
          onSave={onSave}
          onCancel={onCancel}
        />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { ...view, onSave, onCancel, user: userEvent.setup() }
}

async function addExercise(
  user: ReturnType<typeof userEvent.setup>,
  search: string,
  pick: string,
  button = 'Exercise',
) {
  await user.click(screen.getByRole('button', { name: button }))
  const box = screen.getAllByRole('combobox').at(-1) as HTMLElement
  await user.type(box, search)
  await user.click(await screen.findByRole('option', { name: new RegExp(pick) }))
}

const rowOf = (name: string) =>
  screen.getByRole('button', { name: `Remove ${name}` }).closest('li') as HTMLElement

const content = (exercises: WorkoutContent['exercises']): WorkoutContent => ({
  name: 'Upper A',
  coachNote: null,
  warmup: null,
  cooldown: null,
  exercises,
})
const ex = (
  name: string,
  label: string,
  over: Partial<WorkoutContent['exercises'][number]> = {},
): WorkoutContent['exercises'][number] => ({
  position: 0,
  label,
  block: 'main',
  exercise: {
    code: name.toLowerCase(),
    customId: null,
    name,
    logType: 'weight_reps',
    equipment: 'Barbell',
    videoUrl: null,
  },
  pattern: null,
  supersetGroup: null,
  supersetWithNext: false,
  perSide: false,
  note: null,
  sets: [
    {
      reps: 8,
      weightGrams: 60000,
      rpe: null,
      tempo: null,
      restSeconds: 120,
      durationSeconds: null,
      distanceMetres: null,
      note: null,
    },
  ],
  ...over,
})

describe('workout draft rules', () => {
  it('works out letters like the API and moves within a block', () => {
    const d = toDraft(
      content([
        ex('A', 'A1', { supersetWithNext: true }),
        ex('B', 'A2'),
        ex('C', 'B'),
        ex('D', 'A', { block: 'conditioning' }),
      ]),
      'kg',
    )
    expect(letters(d.exercises)).toEqual(['A1', 'A2', 'B', 'A'])
    const moved = moveWithinBlock(d.exercises, d.exercises[2]?.key ?? '', -1)
    expect(moved.map((e) => e.exercise?.name)).toEqual(['A', 'C', 'B', 'D'])
    // the last main one cannot move into the conditioning block
    expect(moveWithinBlock(d.exercises, d.exercises[2]?.key ?? '', 1)).toBe(d.exercises)
  })

  it("sends only exercise references and the fields of each type, weight in the coach's unit", () => {
    const d = toDraft(
      content([
        ex('Back Squat', 'A'),
        ex('Plank', 'B', {
          exercise: {
            code: 'plank',
            customId: null,
            name: 'Plank',
            logType: 'time',
            equipment: null,
            videoUrl: null,
          },
          sets: [
            {
              reps: 5,
              weightGrams: 1000,
              rpe: null,
              tempo: null,
              restSeconds: 30,
              durationSeconds: 45,
              distanceMetres: null,
              note: null,
            },
          ],
        }),
      ]),
      'lb',
    )
    const input = toInput(d, 'lb')
    expect(input.exercises[0]?.exercise).toEqual({ code: 'back squat' })
    expect(input.exercises[0]?.sets[0]).toMatchObject({
      reps: 8,
      weight: 132.5,
      restSeconds: 120,
      durationSeconds: null,
    })
    expect(input.exercises[1]?.sets[0]).toMatchObject({
      reps: null,
      weight: null,
      durationSeconds: 45,
      restSeconds: 30,
    })
    expect(JSON.stringify(input)).not.toContain('"name":"Back Squat"')
  })
})

describe('WorkoutEditor', () => {
  it('AC-WRK-16 and 15: exercises come only from the list; arrows and Enter pick one; axe passes', async () => {
    const seen = serveSearch()
    const { user, container } = renderEditor()
    await user.click(screen.getByRole('button', { name: 'Exercise' }))
    const box = screen.getByRole('combobox', { name: 'Exercise for row A' })
    expect(box).toHaveFocus()
    await user.type(box, 'squa')
    expect(await screen.findByRole('option', { name: /Back Squat/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Box squat to 40 cm/ })).toHaveTextContent('Iron Gym')
    expect(seen.some((q) => q.includes('q=squa'))).toBe(true)
    expect(await axe(container)).toHaveNoViolations()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(screen.getByRole('button', { name: 'Remove Goblet Squat' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('AC-WRK-16: a row with no exercise picked cannot be saved; typed text is never an exercise', async () => {
    serveSearch()
    const { user, onSave } = renderEditor()
    await user.type(screen.getByRole('textbox', { name: 'Workout name' }), 'Leg day')
    await user.click(screen.getByRole('button', { name: 'Exercise' }))
    await user.type(screen.getByRole('combobox'), 'my own move{Enter}')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Pick an exercise from the list, or remove this row.')).toBeInTheDocument()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('AC-WRK-10: shows the set fields of each exercise type', async () => {
    serveSearch()
    const { user } = renderEditor()
    await addExercise(user, 'back', 'Back Squat')
    const squat = rowOf('Back Squat')
    for (const label of ['Sets', 'Reps', 'Weight (kg)', 'RPE', 'Tempo', 'Rest (s)'])
      expect(
        within(squat).getByLabelText(new RegExp(`^${label.replace(/[()]/g, '\\$&')}`)),
      ).toBeInTheDocument()
    expect(within(squat).queryByLabelText(/^Time/)).not.toBeInTheDocument()
    await addExercise(user, 'plan', 'Plank')
    const plank = rowOf('Plank')
    expect(within(plank).getByLabelText(/^Time \(s\)/)).toBeInTheDocument()
    expect(within(plank).queryByLabelText(/^Reps/)).not.toBeInTheDocument()
    await addExercise(user, 'stat', 'Stationary Bike', 'Conditioning')
    const bike = rowOf('Stationary Bike')
    expect(within(bike).getByLabelText(/^Distance \(m\)/)).toBeInTheDocument()
  })

  it('AC-WRK-11 and 12: move up / down and link / unlink update the letters at once', async () => {
    const { user } = renderEditor({
      initial: content([ex('Bench press', 'A'), ex('Row', 'B'), ex('Curl', 'C')]),
    })
    const label = (name: string) =>
      (rowOf(name).querySelector('[aria-hidden="true"].min-w-7') as HTMLElement).textContent
    expect([label('Bench press'), label('Row'), label('Curl')]).toEqual(['A', 'B', 'C'])
    await user.click(screen.getByRole('button', { name: 'Move Curl up' }))
    expect([label('Bench press'), label('Curl'), label('Row')]).toEqual(['A', 'B', 'C'])
    await user.click(
      screen.getByRole('button', { name: 'Link Bench press with the next exercise as a superset' }),
    )
    expect([label('Bench press'), label('Curl'), label('Row')]).toEqual(['A1', 'A2', 'B'])
    // keyboard only
    screen.getByRole('button', { name: 'Unlink Bench press from the next exercise' }).focus()
    await user.keyboard('{Enter}')
    expect([label('Bench press'), label('Curl')]).toEqual(['A', 'B'])
    expect(screen.getByRole('button', { name: 'Move Bench press up' })).toBeDisabled()
  })

  it('AC-WRK-13: Cancel discards; Save sends the whole workout once', async () => {
    const { user, onSave, onCancel } = renderEditor({
      initial: content([ex('Bench press', 'A', { supersetWithNext: true }), ex('Row', 'A2')]),
    })
    await user.clear(screen.getByRole('textbox', { name: 'Workout name' }))
    await user.type(screen.getByRole('textbox', { name: 'Workout name' }), 'Upper B')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()

    const reps = screen.getAllByLabelText(/^Reps for Bench press/)[0] as HTMLElement
    await user.clear(reps)
    await user.type(reps, '6')
    await user.click(screen.getByRole('checkbox', { name: 'Each side for Bench press' }))
    await user.click(screen.getByRole('button', { name: "Coach's note" }))
    await user.type(screen.getByRole('textbox', { name: "Coach's note" }), 'Pause at the bottom')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = onSave.mock.calls[0]?.[0] as WorkoutInput
    expect(sent).toMatchObject({ name: 'Upper B', coachNote: 'Pause at the bottom', weightUnit: 'kg' })
    expect(sent.exercises.map((e) => e.supersetWithNext)).toEqual([true, false])
    expect(sent.exercises[0]).toMatchObject({ perSide: true, exercise: { code: 'bench press' } })
    expect(sent.exercises[0]?.sets).toEqual([
      {
        reps: 6,
        weight: 60,
        rpe: null,
        tempo: null,
        restSeconds: 120,
        durationSeconds: null,
        distanceMetres: null,
      },
    ])
  })

  it('Vary by set shows one row per set and sends each', async () => {
    const { user, onSave } = renderEditor({ initial: content([ex('Bench press', 'A')]) })
    await user.clear(screen.getByLabelText(/^Sets for Bench press/))
    await user.type(screen.getByLabelText(/^Sets for Bench press/), '3')
    await user.click(screen.getByRole('checkbox', { name: 'Vary by set for Bench press' }))
    expect(screen.getAllByLabelText(/^Reps for Bench press, set/)).toHaveLength(3)
    const third = screen.getByLabelText('Reps for Bench press, set 3')
    await user.clear(third)
    await user.type(third, '5')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect((onSave.mock.calls[0]?.[0] as WorkoutInput).exercises[0]?.sets.map((s) => s.reps)).toEqual([
      8, 8, 5,
    ])
  })

  it('narrows the picker by equipment', async () => {
    const seen = serveSearch()
    const { user } = renderEditor()
    await user.click(screen.getByRole('button', { name: 'Exercise' }))
    await user.type(screen.getByRole('combobox'), 'squa')
    await user.click(await screen.findByRole('button', { name: /^Dumbbell/ }))
    await waitFor(() => expect(seen.some((q) => q.includes('equipment=Dumbbell'))).toBe(true))
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
    expect(screen.getByRole('button', { name: 'Remove filter Dumbbell' })).toBeInTheDocument()
  })
})
