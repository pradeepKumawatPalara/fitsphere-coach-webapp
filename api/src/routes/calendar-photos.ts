import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { PHOTO_LINK_SECONDS, clientPhotoKeys } from '../storage.ts'
import { loadProgress } from '../workouts/progress.ts'
import { accessibleClient } from './client-access.ts'

// GET /v1/coach/clients/:clientId/calendar/:id/photos/:mediaId (CW-ADR-051): a short signed link to a photo the client
// attached to one exercise of a coach workout on the phone, for the results drawer. Read only; the API never handles the
// bytes and the storage key never leaves the server.
//
// A link is signed only when ALL hold, and every failure is the same 404 (as a wrong id, so nothing is revealed):
//   1. the caller may reach the client (a coach their own clients, the head coach the gym's, 404 for anyone else);
//   2. the calendar item is a live workout of that client;
//   3. the phone's progress for that item (matched on id and day) names this photo id in an exercise's log, so a coach
//      can never ask for a photo of another workout, another client or a meal;
//   4. the photo is still there: coach_read.coach_workout_photos (kind coach_workout, not deleted, files not removed).
// Without storage settings: 503 STORAGE_UNAVAILABLE. Links last PHOTO_LINK_SECONDS; the response is never cached and
// nothing about a link or key is logged.

const uuid = z.uuid()

export function registerCalendarPhotoRoutes(app: FastifyInstance, deps: Deps) {
  app.get<{ Params: { clientId: string; id: string; mediaId: string } }>(
    '/v1/coach/clients/:clientId/calendar/:id/photos/:mediaId',
    { config: { access: 'member' } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const client = uuid.safeParse(request.params.clientId)
      const item = uuid.safeParse(request.params.id)
      const media = uuid.safeParse(request.params.mediaId)
      if (!client.success || !item.success || !media.success) throw new ApiError('NOT_FOUND')
      const mediaId = media.data.toLowerCase()

      const clientUserId = await deps.db.run(
        async (q) => {
          await accessibleClient(q, client.data, membership.role === 'head_coach' ? null : account.id)
          const activity = (
            await q.query<{ day: string }>(
              `select day::text as day from coach.calendar_activities
                where id = $1 and client_user_id = $2 and type = 'workout' and deleted_at is null`,
              [item.data, client.data],
            )
          ).rows[0]
          if (!activity) throw new ApiError('NOT_FOUND')
          const progress = await loadProgress(q, { id: item.data, day: activity.day, type: 'workout' })
          if (!progress?.exercises.some((e) => e.photoIds.includes(mediaId))) throw new ApiError('NOT_FOUND')
          const live = await q.query('select 1 from coach_read.coach_workout_photos where client_user_id = $1 and id = $2', [
            client.data,
            mediaId,
          ])
          if (live.rows.length === 0) throw new ApiError('NOT_FOUND')
          return client.data.toLowerCase()
        },
        membership.gymId,
        account.id,
      )

      if (!deps.storage) throw new ApiError('STORAGE_UNAVAILABLE')
      const [photoKey, thumbnailKey] = clientPhotoKeys(clientUserId, mediaId)
      const [photoUrl, thumbnailUrl] = await Promise.all([
        deps.storage.signGet(photoKey),
        deps.storage.signGet(thumbnailKey),
      ])
      // a client's photo: never kept by a browser or a proxy
      void reply.header('cache-control', 'private, no-store')
      return { photoUrl, thumbnailUrl, expiresAt: new Date(Date.now() + PHOTO_LINK_SECONDS * 1000).toISOString() }
    },
  )
}
