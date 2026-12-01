import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { search, type SearchItem } from '../workouts/exercise-search.ts'

// Exercise search for the picker (Programs slice P2, spec section 5.2): FitSphere's library plus the gym's own
// exercises, with the gym's movement patterns. The library (about 2,000 rows, the same for every gym) is read once
// and kept for 10 minutes; the gym's own exercises and patterns are read per request, inside the gym (row level
// security). The search text is never logged (the request log has no query string).

const LIBRARY_TTL_MS = 10 * 60 * 1000

const querySchema = z.object({
  q: z.string().max(80).default(''),
  equipment: z.string().trim().max(60).optional(),
  pattern: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})

type LibraryRow = {
  code: string
  name: string
  exercise_group: string | null
  log_type: string | null
  aliases: string[] | null
  equipment: string | null
  primary_muscle: string | null
  video_url: string | null
}

export function registerExerciseRoutes(app: FastifyInstance, deps: Deps) {
  let cache: { at: number; rows: Omit<SearchItem, 'pattern'>[] } | null = null
  const clock = () => (deps.now ? deps.now().getTime() : Date.now())

  async function library(): Promise<Omit<SearchItem, 'pattern'>[]> {
    if (cache && clock() - cache.at < LIBRARY_TTL_MS) return cache.rows
    const rows = await deps.db.run((q) =>
      q.query<LibraryRow>(
        'select code, name, exercise_group, log_type, aliases, equipment, primary_muscle, video_url from coach_read.exercise_library',
      ),
    )
    cache = {
      at: clock(),
      rows: rows.rows.map((r) => ({
        code: r.code,
        customId: null,
        name: r.name,
        group: r.exercise_group,
        logType: r.log_type,
        equipment: r.equipment,
        primaryMuscle: r.primary_muscle,
        videoUrl: r.video_url,
        aliases: r.aliases ?? [],
        source: 'fitsphere' as const,
      })),
    }
    return cache.rows
  }

  app.get(
    '/v1/coach/exercises',
    { config: { access: 'member', rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const query = querySchema.safeParse(request.query)
      if (!query.success) throw new ApiError('VALIDATION_FAILED')

      const fitsphere = await library()
      const own = await deps.db.run(
        async (q) => {
          const custom = await q.query<{
            id: string
            name: string
            equipment: string | null
            movement_pattern: string | null
            video_url: string | null
          }>('select id, name, equipment, movement_pattern, video_url from coach.exercises')
          const patterns = await q.query<{
            exercise_code: string | null
            custom_exercise_id: string | null
            pattern: string
          }>('select exercise_code, custom_exercise_id, pattern from coach.gym_exercise_patterns')
          return { custom: custom.rows, patterns: patterns.rows }
        },
        membership.gymId,
        account.id,
      )
      const byCode = new Map(
        own.patterns.filter((p) => p.exercise_code).map((p) => [p.exercise_code as string, p.pattern]),
      )
      const byCustom = new Map(
        own.patterns
          .filter((p) => p.custom_exercise_id)
          .map((p) => [p.custom_exercise_id as string, p.pattern]),
      )

      const items: SearchItem[] = [
        ...own.custom.map((c) => ({
          code: null,
          customId: c.id,
          name: c.name,
          group: null,
          logType: null,
          equipment: c.equipment,
          primaryMuscle: null,
          videoUrl: c.video_url,
          aliases: [],
          source: 'gym' as const,
          pattern: byCustom.get(c.id) ?? c.movement_pattern ?? null,
        })),
        ...fitsphere.map((e) => ({ ...e, pattern: e.code ? (byCode.get(e.code) ?? null) : null })),
      ]
      const result = search(items, {
        q: query.data.q,
        equipment: query.data.equipment,
        pattern: query.data.pattern,
        limit: query.data.limit,
      })
      return {
        exercises: result.items.map((i) => ({
          code: i.code,
          customId: i.customId,
          name: i.name,
          group: i.group,
          logType: i.logType,
          equipment: i.equipment,
          primaryMuscle: i.primaryMuscle,
          videoUrl: i.videoUrl,
          source: i.source,
          pattern: i.pattern,
        })),
        equipment: result.equipment,
        patterns: result.patterns,
      }
    },
  )
}
