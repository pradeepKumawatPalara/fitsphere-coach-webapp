import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type {
  CalendarActivity,
  ClientCalendar,
  Conversation,
  ConversationComment,
  ConversationReaction,
  ReactionKind,
  WorkoutResults,
} from '@/lib/api'
import { activity, ITEMS_URL, serveCalendarApi, toItems } from '@/test/calendar-fixtures'

// Task D07.1: the read-only workout drawer of board 02c: plan against what the client logged.

const exercise = (id: string, name: string, label: string, setCount: number, reps: number, weightKg: number) => ({
  id,
  name,
  label,
  block: 'main' as const,
  supersetGroup: null,
  setCount,
  reps,
  weightKg,
})
const UPPER = activity({
  id: 'a3',
  day: '2026-11-27',
  title: 'Upper A',
  status: 'done',
  coachNote: 'Keep 1–2 reps in the tank',
  exercises: [exercise('e1', 'Bench press', 'A', 3, 8, 60), exercise('e2', 'Bent-over row', 'B', 2, 10, 40)],
})
const LOGGED: WorkoutResults = {
  logged: {
    recordedAt: '2026-11-27T12:00:00.000Z',
    durationSeconds: 2880,
    exercises: [
      {
        name: 'Bench press',
        note: 'Last set was a grind',
        sets: [
          { reps: 8, weightGrams: 60000, seconds: null },
          { reps: 7, weightGrams: 62500, seconds: null },
        ],
      },
      {
        name: 'Bent-over row',
        note: null,
        sets: [
          { reps: 10, weightGrams: 40000, seconds: null },
          { reps: 10, weightGrams: 40000, seconds: null },
        ],
      },
      { name: 'Face pull', note: null, sets: [{ reps: 15, weightGrams: null, seconds: null }] },
    ],
  },
}

const KINDS: ReactionKind[] = ['thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate']
const reactionsOf = (
  over: Partial<Record<ReactionKind, Partial<ConversationReaction>>> = {},
): ConversationReaction[] =>
  KINDS.map((reaction) => ({ reaction, count: 0, mine: false, fromClient: false, names: [], ...over[reaction] }))
const comment = (over: Partial<ConversationComment> & { id: string }): ConversationComment => ({
  body: 'Great bar speed on sets 1–2.',
  visibility: 'client',
  createdAt: '2026-11-27T12:10:00.000Z',
  editedAt: null,
  exerciseId: null,
  exerciseName: null,
  author: { userId: 'coach-1', name: 'Neha Kapoor', fromClient: false },
  mine: false,
  ...over,
})
const EMPTY: Conversation = { comments: [], reactions: reactionsOf(), exerciseReactions: [] }

function serve(activities: CalendarActivity[], results: WorkoutResults, conversation: Conversation = EMPTY) {
  const calendar: ClientCalendar = {
    from: '2026-11-09',
    to: '2026-12-06',
    today: '2026-11-27',
    timeZone: 'Asia/Kolkata',
    visibleFrom: null,
    visibleTo: null,
    trainings: [],
    activities,
  }
  serveCalendarApi(calendar)
  const items = toItems(activities)
  // one handler per workout: a ":id" pattern would also catch "/overview"
  server.use(
    ...items.flatMap((item) => [
      http.get(`${ITEMS_URL}/${item.id}/results`, () => HttpResponse.json(results)),
      http.get(`${ITEMS_URL}/${item.id}/conversation`, () => HttpResponse.json(conversation)),
      http.get(`${ITEMS_URL}/${item.id}`, () => HttpResponse.json({ item })),
    ]),
  )
}

async function openCalendar(path = `/clients/${CLIENT_ID}/calendar`) {
  mockMe(headCoach)
  serveClient()
  renderApp(path, createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
  // an open drawer hides the calendar from the accessibility tree, so a link waits for the drawer instead
  if (path.includes('workout=')) return
  await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
}

describe('workout results drawer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens from the workout name and shows the plan against the sets the client logged', async () => {
    serve([UPPER], LOGGED)
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    expect(await within(drawer).findByText(/Done · 48 min/)).toBeInTheDocument()
    expect(within(drawer).getByText('Keep 1–2 reps in the tank')).toBeInTheDocument()
    // bench: planned 3, logged 2
    expect(within(drawer).getByText('2 of 3 sets')).toBeInTheDocument()
    expect(within(drawer).getByText('62.5 × 7')).toBeInTheDocument()
    expect(within(drawer).getByText('Last set was a grind')).toBeInTheDocument()
    // row: all sets done
    expect(within(drawer).getByRole('img', { name: 'All sets done' })).toBeInTheDocument()
    // what the client added
    expect(within(drawer).getByText('Face pull')).toBeInTheDocument()
  })

  it('shows what the client marked on the phone: a mark and a comment per exercise, and the timer\'s minutes', async () => {
    serve([UPPER], {
      logged: null,
      progress: {
        done: true,
        savedAt: '2026-11-27T12:00:00.000Z',
        timerSeconds: 1800,
        exercises: [
          { id: 'x1', label: 'A', name: 'Bench press', mark: 'complete', comment: 'Felt strong' },
          { id: 'x2', label: 'B', name: 'Bent-over row', mark: 'skipped', comment: null },
        ],
      },
    })
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    expect(await within(drawer).findByText(/Done · 30 min/)).toBeInTheDocument()
    expect(within(drawer).getByText('Complete')).toBeInTheDocument()
    expect(within(drawer).getByText('Skipped')).toBeInTheDocument()
    expect(within(drawer).getByText('Felt strong')).toBeInTheDocument()
    // it was marked on the phone, so it is not "not logged yet"
    expect(within(drawer).queryByText(/has not logged this workout yet/)).not.toBeInTheDocument()
  })

  it('shows the photos the client attached as thumbnails that open the full photo, and says when one is not available', async () => {
    const GOOD = '11111111-1111-4111-8111-111111111111'
    const GONE = '22222222-2222-4222-8222-222222222222'
    serve([UPPER], {
      logged: null,
      progress: {
        done: true,
        savedAt: '2026-11-27T12:00:00.000Z',
        timerSeconds: null,
        exercises: [{ id: 'x1', label: 'A', name: 'Bench press', mark: 'complete', comment: null, photoIds: [GOOD, GONE] }],
      },
    })
    server.use(
      http.get(`${ITEMS_URL}/a3/photos/${GOOD}`, () =>
        HttpResponse.json({
          photoUrl: 'https://storage.test/photo.jpg?sig=1',
          thumbnailUrl: 'https://storage.test/thumb.jpg?sig=1',
          expiresAt: '2026-11-27T12:05:00.000Z',
        }),
      ),
      http.get(`${ITEMS_URL}/a3/photos/${GONE}`, () => HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })),
    )
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    const open = await within(drawer).findByRole('link', { name: /Open Photo 1 from .*Bench press/ })
    expect(open).toHaveAttribute('href', 'https://storage.test/photo.jpg?sig=1')
    expect(open).toHaveAttribute('target', '_blank')
    expect(open).toHaveAttribute('rel', expect.stringContaining('noopener'))
    expect(within(drawer).getByRole('img', { name: /Photo 1 from .*Bench press/ })).toHaveAttribute(
      'src',
      'https://storage.test/thumb.jpg?sig=1',
    )
    expect(await within(drawer).findByText('Photo not available')).toBeInTheDocument()
  })

  it('says so when the client has not logged the workout, and shows the plan', async () => {
    serve([{ ...UPPER, status: 'planned' }], { logged: null })
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    expect(await within(drawer).findByText(/has not logged this workout yet/)).toBeInTheDocument()
    expect(within(drawer).getByText('Bench press')).toBeInTheDocument()
    expect(within(drawer).getByText('Planned')).toBeInTheDocument()
  })

  it('keeps Move and Delete away from a finished workout, and Edit opens the editor drawer', async () => {
    serve([UPPER], LOGGED)
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    expect(within(drawer).getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    expect(within(drawer).queryByRole('button', { name: 'Move' })).not.toBeInTheDocument()
    expect(within(drawer).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    await waitFor(() => expect(within(drawer).getByRole('button', { name: 'Edit' })).toBeEnabled())
    await user.click(within(drawer).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit Upper A' })).toBeInTheDocument()
  })

  it('moves to the next and previous workout of the calendar', async () => {
    const lower = activity({ id: 'a4', day: '2026-11-28', title: 'Lower B' })
    serve([UPPER, lower], LOGGED)
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    expect(within(drawer).getByRole('button', { name: 'Previous workout' })).toBeDisabled()
    await user.click(within(drawer).getByRole('button', { name: 'Next workout' }))
    expect(await screen.findByRole('dialog', { name: 'Lower B' })).toBeInTheDocument()
  })

  it('opens from a link, ?workout=<id>, and closes back to the calendar', async () => {
    serve([UPPER], LOGGED)
    await openCalendar(`/clients/${CLIENT_ID}/calendar?workout=a3`)
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    await userEvent.setup().click(within(drawer).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Upper A' })).not.toBeInTheDocument())
  })

  it('opens when the coach clicks anywhere on the workout card, not only its name', async () => {
    serve([{ ...UPPER, status: 'planned' }], { logged: null })
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('article', { name: 'Upper A, planned' }))
    expect(await screen.findByRole('dialog', { name: 'Upper A' })).toBeInTheDocument()
  })

  it('has every action on the page: Publish and Discard for a draft with changes, Edit, Copy, Move, Delete', async () => {
    const changed = { ...UPPER, status: 'planned' as const, state: 'changed' as const }
    serve([changed], { logged: null })
    const published: string[] = []
    let discarded = false
    server.use(
      http.post(`${ITEMS_URL}/a3/publish`, () => {
        published.push('a3')
        return HttpResponse.json({ item: { id: 'a3', state: 'published' } })
      }),
      http.post(`${ITEMS_URL}/a3/discard`, () => {
        discarded = true
        return HttpResponse.json({ item: { id: 'a3', state: 'published' } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    for (const name of ['Edit', 'Copy', 'Move', 'Delete', 'Publish changes', 'Discard changes'])
      expect(await within(drawer).findByRole('button', { name })).toBeInTheDocument()
    await user.click(within(drawer).getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(discarded).toBe(true))
    await user.click(within(drawer).getByRole('button', { name: 'Publish changes' }))
    await waitFor(() => expect(published).toEqual(['a3']))
  })

  it('deletes from the page: it closes and the workout goes with an Undo', async () => {
    serve([{ ...UPPER, status: 'planned' }], { logged: null })
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    await user.click(await within(drawer).findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Upper A' })).not.toBeInTheDocument())
    expect(await screen.findByText('Deleted Upper A')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('tells the coach and offers Retry when the results cannot be read', async () => {
    serve([UPPER], LOGGED)
    server.use(http.get(`${ITEMS_URL}/a3/results`, () => new HttpResponse(null, { status: 500 })))
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    expect(await screen.findByText('We could not load this workout')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

// Task D07.2: the conversation at the foot of the drawer: thread, private notes, reactions, composer.
describe('workout conversation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function openDrawer() {
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    return screen.findByRole('dialog', { name: 'Upper A' })
  }

  it('shows the thread: the coach, the client and a private note marked as coaches only', async () => {
    serve([UPPER], LOGGED, {
      reactions: reactionsOf(),
      exerciseReactions: [],
      comments: [
        comment({ id: 'c1', mine: true }),
        comment({
          id: 'c2',
          body: 'Thanks! Shoulder felt fine.',
          author: { userId: 'client-1', name: null, fromClient: true },
        }),
        comment({ id: 'c3', body: 'Watch the left shoulder', visibility: 'private' }),
      ],
    })
    const drawer = await openDrawer()
    const list = await within(drawer).findByRole('list', { name: 'Comments' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    expect(within(list).getByText('Thanks! Shoulder felt fine.')).toBeInTheDocument()
    expect(within(list).getByText(/Private note, only coaches see it/)).toBeInTheDocument()
    expect(within(list).getAllByRole('button', { name: 'Delete comment' })).toHaveLength(1) // only my own
  })

  it('says there are no comments yet, and keeps Send off until something is written', async () => {
    serve([UPPER], LOGGED)
    const drawer = await openDrawer()
    expect(await within(drawer).findByText(/No comments yet/)).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('sends a comment to the client, then clears the box', async () => {
    serve([UPPER], LOGGED)
    let sent: unknown
    server.use(
      http.post(`${ITEMS_URL}/a3/conversation/comments`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ comment: comment({ id: 'n1', mine: true }) }, { status: 201 })
      }),
    )
    const drawer = await openDrawer()
    const user = userEvent.setup()
    const box = await within(drawer).findByRole('textbox', { name: /Write a comment/ })
    await user.type(box, '  Same weight next week  ')
    await user.click(within(drawer).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent).toEqual({ body: 'Same weight next week', visibility: 'client' }))
    await waitFor(() => expect(box).toHaveValue(''))
  })

  it('sends a private note when the coach switches to Private note', async () => {
    serve([UPPER], LOGGED)
    let sent: unknown
    server.use(
      http.post(`${ITEMS_URL}/a3/conversation/comments`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json(
          { comment: comment({ id: 'n2', visibility: 'private', mine: true }) },
          { status: 201 },
        )
      }),
    )
    const drawer = await openDrawer()
    const user = userEvent.setup()
    await within(drawer).findByRole('textbox', { name: /Write a comment/ })
    await user.click(within(drawer).getByRole('button', { name: 'Private note' }))
    await user.type(within(drawer).getByRole('textbox', { name: 'Write a private note' }), 'Check form on video')
    await user.click(within(drawer).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent).toEqual({ body: 'Check form on video', visibility: 'private' }))
  })

  it('adds an emoji to the text', async () => {
    serve([UPPER], LOGGED)
    const drawer = await openDrawer()
    const user = userEvent.setup()
    const box = await within(drawer).findByRole('textbox', { name: /Write a comment/ })
    await user.type(box, 'Well done ')
    await user.click(within(drawer).getByRole('button', { name: 'Add an emoji' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Add 💪' }))
    expect(box).toHaveValue('Well done 💪')
  })

  it('keeps what was typed and says why when the server refuses', async () => {
    serve([UPPER], LOGGED)
    server.use(
      http.post(`${ITEMS_URL}/a3/conversation/comments`, () =>
        HttpResponse.json({ error: { code: 'CLIENT_ARCHIVED', message: 'x' } }, { status: 409 }),
      ),
    )
    const drawer = await openDrawer()
    const user = userEvent.setup()
    const box = await within(drawer).findByRole('textbox', { name: /Write a comment/ })
    await user.type(box, 'Hello')
    await user.click(within(drawer).getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('This client is archived. Restore them first.')).toBeInTheDocument()
    expect(box).toHaveValue('Hello')
  })

  it('gives a reaction and shows it pressed with its count', async () => {
    serve([UPPER], LOGGED, {
      comments: [],
      reactions: reactionsOf({ fire: { count: 1, names: ['Arjun'] } }),
      exerciseReactions: [],
    })
    let sent: unknown
    server.use(
      http.post(`${ITEMS_URL}/a3/conversation/reactions`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({
          reactions: reactionsOf({ thumbs_up: { count: 1, mine: true }, fire: { count: 1, names: ['Arjun'] } }),
          exerciseReactions: [],
        })
      }),
    )
    const drawer = await openDrawer()
    const bar = await within(drawer).findByRole('toolbar', { name: 'React to this workout' })
    expect(within(bar).getByRole('button', { name: 'On fire, 1' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.setup().click(within(bar).getByRole('button', { name: 'Thumbs up' }))
    await waitFor(() => expect(sent).toEqual({ reaction: 'thumbs_up' }))
    expect(await within(bar).findByRole('button', { name: 'Thumbs up, 1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('lets the coach react to the client comment on an exercise, and shows who reacted', async () => {
    serve(
      [UPPER],
      {
        logged: null,
        progress: {
          done: true,
          savedAt: '2026-11-27T12:00:00.000Z',
          timerSeconds: null,
          exercises: [
            { id: 'x1', label: 'A', name: 'Bench press', mark: 'complete', comment: 'Last set was a grind' },
            { id: 'x2', label: 'B', name: 'Bent-over row', mark: 'complete', comment: null },
          ],
        },
      },
      { comments: [], reactions: reactionsOf(), exerciseReactions: [{ exerciseId: 'x1', reactions: reactionsOf({ love: { count: 1, names: ['Neha'] } }) }] },
    )
    let sent: unknown
    server.use(
      http.post(`${ITEMS_URL}/a3/conversation/reactions`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({
          reactions: reactionsOf(),
          exerciseReactions: [
            { exerciseId: 'x1', reactions: reactionsOf({ love: { count: 1, names: ['Neha'] }, fire: { count: 1, mine: true, names: ['Me'] } }) },
          ],
        })
      }),
    )
    await openCalendar()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open Upper A' }))
    const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
    const bar = await within(drawer).findByRole('toolbar', { name: 'React to Bench press' })
    // the reaction already given shows under the comment, with who gave it
    expect(await within(drawer).findByRole('list', { name: 'Reactions' })).toHaveTextContent('Neha')
    // an exercise with no client comment has no bar
    expect(within(drawer).queryByRole('toolbar', { name: 'React to Bent-over row' })).not.toBeInTheDocument()
    await userEvent.setup().click(within(bar).getByRole('button', { name: 'On fire' }))
    await waitFor(() => expect(sent).toEqual({ reaction: 'fire', exerciseId: 'x1' }))
    expect(await within(bar).findByRole('button', { name: 'On fire, 1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('deletes my own comment', async () => {
    serve([UPPER], LOGGED, { comments: [comment({ id: 'c1', mine: true })], reactions: reactionsOf(), exerciseReactions: [] })
    let deleted = false
    server.use(
      http.delete(`${ITEMS_URL}/a3/conversation/comments/c1`, () => {
        deleted = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const drawer = await openDrawer()
    await userEvent.setup().click(await within(drawer).findByRole('button', { name: 'Delete comment' }))
    await waitFor(() => expect(deleted).toBe(true))
  })

  it('offers Try again when the conversation cannot be read', async () => {
    serve([UPPER], LOGGED)
    server.use(http.get(`${ITEMS_URL}/a3/conversation`, () => new HttpResponse(null, { status: 500 })))
    const drawer = await openDrawer()
    expect(await within(drawer).findByText('We could not load the conversation.')).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
