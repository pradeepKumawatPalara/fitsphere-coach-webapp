import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import type { Queryable } from '../db.ts'
import { ApiError } from '../errors.ts'
import { MAX_AVATAR_BYTES, avatarKey } from '../storage.ts'

const timeZones = new Set<string>([...Intl.supportedValuesOf('timeZone'), 'UTC'])

const patchSchema = z.strictObject({
  displayName: z.string().trim().min(1).max(80).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  weightUnit: z.enum(['kg', 'lb']).optional(),
  timeZone: z.string().refine((value) => timeZones.has(value)).optional(),
  photoUploaded: z.literal(true).optional(),
  removePhoto: z.literal(true).optional(),
})

const photoSchema = z.strictObject({ contentType: z.literal('image/jpeg'), sizeBytes: z.number().int().min(1).max(MAX_AVATAR_BYTES) })

type ProfileRow = { display_name: string | null; photo_key: string | null; theme: string; weight_unit: string; time_zone: string }

export function registerSettingsRoutes(app: FastifyInstance, deps: Deps) {
  async function load(q: Queryable, userId: string): Promise<ProfileRow> {
    await q.query('insert into coach.member_profiles (user_id) values ($1) on conflict (user_id) do nothing', [userId])
    const row = (
      await q.query<ProfileRow>('select display_name, photo_key, theme, weight_unit, time_zone from coach.member_profiles where user_id = $1', [userId])
    ).rows[0]
    if (!row) throw new Error('profile missing')
    return row
  }

  async function body(row: ProfileRow, email: string) {
    return {
      email,
      displayName: row.display_name,
      theme: row.theme,
      weightUnit: row.weight_unit,
      timeZone: row.time_zone,
      // A signed link that lasts five minutes; the bucket stays private (CW-ADR-027).
      photoUrl: row.photo_key && deps.storage ? await deps.storage.signGet(row.photo_key) : null,
    }
  }

  app.get('/v1/coach/settings', { config: { access: 'account' } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    const row = await deps.db.run((q) => load(q, account.id), undefined, account.id)
    return body(row, account.email)
  })

  app.patch('/v1/coach/settings', { config: { access: 'account', rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    const parsed = patchSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    const patch = parsed.data
    if (patch.photoUploaded && patch.removePhoto) throw new ApiError('VALIDATION_FAILED')

    const sets: string[] = []
    const values: unknown[] = []
    const set = (column: string, value: unknown) => {
      values.push(value)
      sets.push(`${column} = $${values.length + 1}`)
    }
    if (patch.displayName !== undefined) set('display_name', patch.displayName)
    if (patch.theme !== undefined) set('theme', patch.theme)
    if (patch.weightUnit !== undefined) set('weight_unit', patch.weightUnit)
    if (patch.timeZone !== undefined) set('time_zone', patch.timeZone)
    if (patch.photoUploaded) set('photo_key', avatarKey(account.id))
    if (patch.removePhoto) set('photo_key', null)

    const row = await deps.db.run(
      async (q) => {
        await load(q, account.id)
        if (sets.length > 0) await q.query(`update coach.member_profiles set ${sets.join(', ')} where user_id = $1`, [account.id, ...values])
        return load(q, account.id)
      },
      undefined,
      account.id,
    )
    return body(row, account.email)
  })

  // A signed link for the browser to send the photo straight to storage. 1 MB, JPEG only.
  app.post('/v1/coach/settings/photo-upload', { config: { access: 'account', rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    const parsed = photoSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
    if (!deps.storage) throw new ApiError('STORAGE_UNAVAILABLE')
    return { uploadUrl: await deps.storage.signPut(avatarKey(account.id), parsed.data.contentType, parsed.data.sizeBytes) }
  })
}
