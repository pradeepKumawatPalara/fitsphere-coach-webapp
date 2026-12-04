import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient, audit } from './client-access.ts'

// The conversation on one calendar workout (task D07.2, board "02c"): comments the client sees, private notes only
// coaches see, and reactions to the whole workout. Tables: coach.activity_comments and coach.activity_reactions.
//
// Touchpoints (CW-ADR-029, section 4): a comment the client can see and a reaction are coach actions on the
// client's calendar, so each writes an audit row named `comment.add` or `reaction.add` (the counter reads those
// names). A private note is not a touchpoint ("not counted: private notes the client cannot see"), so it is
// audited as `activity.note.add`, which the counter ignores. Removing is audited under names the counter ignores
// too. No audit row holds the text of a comment.
//
// Reactions are on the whole workout or on one exercise (the board's reaction bar under each client comment). An
// exercise reaction hangs on workout_exercises.id, which Publish now keeps when the coach edits (CW-ADR-051 point 4),
// so it survives a republish; if the coach removes the exercise, its reactions go with it. Not here yet: files, video and
// voice on a comment (they wait for media upload, CW-ADR-013), and showing the conversation in the client's phone
// (the client repo's read path).

const uuid = z.uuid()
const REACTIONS = ['thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate'] as const
const commentSchema = z.strictObject({
  body: z.string().trim().min(1).max(2000),
  visibility: z.enum(['client', 'private']),
  // a message may be tagged "about <exercise>" (CW-ADR-052); the thread itself stays one flat list per workout
  exerciseId: uuid.optional(),
})
const reactionSchema = z.strictObject({ reaction: z.enum(REACTIONS), exerciseId: uuid.optional() })

type CommentRow = {
  id: string
  body: string
  visibility: 'client' | 'private'
  created_at: Date
  edited_at: Date | null
  author_user_id: string | null
  author_name: string | null
  exercise_id: string | null
  exercise_name: string | null
}

const commentView = (r: CommentRow, me: string, clientId: string) => ({
  id: r.id,
  body: r.body,
  visibility: r.visibility,
  createdAt: new Date(r.created_at).toISOString(),
  editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
  exerciseId: r.exercise_id,
  exerciseName: r.exercise_name,
  // null when the author has left the team
  author: r.author_user_id
    ? { userId: r.author_user_id, name: r.author_name, fromClient: r.author_user_id === clientId }
    : null,
  mine: r.author_user_id === me,
})

const COMMENT_SELECT = `select c.id, c.body, c.visibility, c.created_at, c.edited_at, c.author_user_id, t.display_name as author_name,
                               c.workout_exercise_id::text as exercise_id, we.exercise_name
                          from coach.activity_comments c left join coach.team_members() t on t.user_id = c.author_user_id
                          left join coach.workout_exercises we on we.id = c.workout_exercise_id`

export function registerCalendarConversationRoutes(app: FastifyInstance, deps: Deps) {
  const member = { config: { access: 'member' as const } }
  type Params = { clientId: string; id: string }

  /** Runs work on one workout of a client the caller may reach. */
  async function onWorkout<T>(
    request: { account?: { id: string } | undefined; membership?: { gymId: string; role: string } | undefined; params: Params },
    write: boolean,
    work: (q: Queryable, ctx: { gymId: string; me: string; client: string; item: string }) => Promise<T>,
  ): Promise<T> {
    const { account, membership } = request
    if (!account || !membership) throw new Error('context missing')
    const client = uuid.safeParse(request.params.clientId)
    const item = uuid.safeParse(request.params.id)
    if (!client.success || !item.success) throw new ApiError('NOT_FOUND')
    return deps.db.run(
      async (q) => {
        const access = await accessibleClient(q, client.data, membership.role === 'head_coach' ? null : account.id)
        if (write && access.status === 'archived') throw new ApiError('CLIENT_ARCHIVED')
        const found = await q.query(
          "select 1 from coach.calendar_activities where id = $1 and client_user_id = $2 and type = 'workout' and deleted_at is null",
          [item.data, client.data],
        )
        if (found.rows.length === 0) throw new ApiError('NOT_FOUND')
        return work(q, { gymId: membership.gymId, me: account.id, client: client.data, item: item.data })
      },
      membership.gymId,
      account.id,
    )
  }

  type ReactionRow = { reaction: string; author: string; name: string | null; exercise: string | null }
  const readReactions = async (q: Queryable, item: string) =>
    (
      await q.query<ReactionRow>(
        `select r.reaction, r.author_user_id::text as author, t.display_name as name, r.workout_exercise_id::text as exercise
           from coach.activity_reactions r left join coach.team_members() t on t.user_id = r.author_user_id
          where r.activity_id = $1 order by r.created_at, r.id`,
        [item],
      )
    ).rows
  const summary = (rows: ReactionRow[], me: string, client: string) =>
    REACTIONS.map((reaction) => {
      const mine = rows.filter((r) => r.reaction === reaction)
      return {
        reaction,
        count: mine.length,
        mine: mine.some((r) => r.author === me),
        fromClient: mine.some((r) => r.author === client),
        names: mine.filter((r) => r.author !== client && r.name).map((r) => r.name as string),
      }
    })

  /** The whole-workout reactions (all six) and, for each exercise that has any, its own six. */
  async function reactionsOf(q: Queryable, item: string, me: string, client: string) {
    const rows = await readReactions(q, item)
    const ids = [...new Set(rows.flatMap((r) => (r.exercise ? [r.exercise] : [])))]
    return {
      reactions: summary(rows.filter((r) => r.exercise === null), me, client),
      exerciseReactions: ids.map((exerciseId) => ({
        exerciseId,
        reactions: summary(rows.filter((r) => r.exercise === exerciseId), me, client),
      })),
    }
  }

  app.get<{ Params: Params }>('/v1/coach/clients/:clientId/calendar/:id/conversation', member, async (request) =>
    onWorkout(request, false, async (q, c) => {
      const comments = (
        await q.query<CommentRow>(`${COMMENT_SELECT} where c.activity_id = $1 order by c.created_at, c.id limit 500`, [c.item])
      ).rows
      return {
        comments: comments.map((r) => commentView(r, c.me, c.client)),
        ...(await reactionsOf(q, c.item, c.me, c.client)),
      }
    }),
  )

  app.post<{ Params: Params }>(
    '/v1/coach/clients/:clientId/calendar/:id/conversation/comments',
    member,
    async (request, reply) => {
      const parsed = commentSchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      const comment = await onWorkout(request, true, async (q, c) => {
        if (parsed.data.exerciseId) {
          const own = await q.query('select 1 from coach.workout_exercises where id = $1 and activity_id = $2', [parsed.data.exerciseId, c.item])
          if (own.rows.length === 0) throw new ApiError('NOT_FOUND')
        }
        const made = await q.query<{ id: string }>(
          'insert into coach.activity_comments (gym_id, activity_id, author_user_id, body, visibility, workout_exercise_id) values ($1, $2, $3, $4, $5, $6) returning id',
          [c.gymId, c.item, c.me, parsed.data.body, parsed.data.visibility, parsed.data.exerciseId ?? null],
        )
        await audit(q, c.gymId, c.me, parsed.data.visibility === 'client' ? 'comment.add' : 'activity.note.add', c.client, {})
        const row = (await q.query<CommentRow>(`${COMMENT_SELECT} where c.id = $1`, [made.rows[0]?.id])).rows[0]
        if (!row) throw new Error('comment missing')
        return commentView(row, c.me, c.client)
      })
      void reply.status(201)
      return { comment }
    },
  )

  app.delete<{ Params: Params & { commentId: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/conversation/comments/:commentId',
    member,
    async (request, reply) => {
      const commentId = uuid.safeParse(request.params.commentId)
      if (!commentId.success) throw new ApiError('NOT_FOUND')
      await onWorkout(request, true, async (q, c) => {
        const row = (
          await q.query<{ author_user_id: string | null }>(
            'select author_user_id from coach.activity_comments where id = $1 and activity_id = $2 for update',
            [commentId.data, c.item],
          )
        ).rows[0]
        if (!row) throw new ApiError('NOT_FOUND')
        const head = request.membership?.role === 'head_coach'
        if (row.author_user_id !== c.me && !head) throw new ApiError('FORBIDDEN')
        await q.query('delete from coach.activity_comments where id = $1', [commentId.data])
        await audit(q, c.gymId, c.me, 'activity.comment.remove', c.client, {})
      })
      return reply.status(204).send()
    },
  )

  // Adds the caller's reaction, or takes it away when they already gave it. Answers with all six.
  app.post<{ Params: Params }>('/v1/coach/clients/:clientId/calendar/:id/conversation/reactions', member, async (request) => {
    const parsed = reactionSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const { reaction, exerciseId } = parsed.data
    return onWorkout(request, true, async (q, c) => {
      if (exerciseId) {
        const own = await q.query('select 1 from coach.workout_exercises where id = $1 and activity_id = $2', [exerciseId, c.item])
        if (own.rows.length === 0) throw new ApiError('NOT_FOUND')
      }
      const removed = await q.query(
        `delete from coach.activity_reactions where activity_id = $1 and workout_exercise_id is not distinct from $4::uuid
           and author_user_id = $2 and reaction = $3 returning id`,
        [c.item, c.me, reaction, exerciseId ?? null],
      )
      if (removed.rows.length === 0) {
        await q.query(
          'insert into coach.activity_reactions (gym_id, activity_id, workout_exercise_id, author_user_id, reaction) values ($1, $2, $3, $4, $5)',
          [c.gymId, c.item, exerciseId ?? null, c.me, reaction],
        )
        await audit(q, c.gymId, c.me, 'reaction.add', c.client, {})
      } else {
        await audit(q, c.gymId, c.me, 'activity.reaction.remove', c.client, {})
      }
      return reactionsOf(q, c.item, c.me, c.client)
    })
  })
}
