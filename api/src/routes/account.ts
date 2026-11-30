import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'

// Same fields the client API expects for POST /v1/me (its meSetupRequestSchema).
const bodySchema = z.strictObject({
  ageConfirmed: z.boolean(),
  ageConfirmationTextVersion: z.string().min(1).max(32),
})

const CLIENT_API_TIMEOUT_MS = 8000

export function registerAccountRoutes(app: FastifyInstance, deps: Deps) {
  const fetchImpl = deps.fetch ?? fetch
  const meUrl = `${deps.config.clientApiUrl.replace(/\/+$/, '')}/v1/me`

  // Creates the FitSphere account (the app.users row) for a person who has just signed up. We
  // never write the app schema (D-90): the user's own token is passed to the client API's
  // existing account setup, which checks the confirmed email and the 18+ confirmation itself.
  app.post(
    '/v1/coach/account',
    { config: { access: 'signedIn', rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = bodySchema.safeParse(request.body)
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED')
      if (!parsed.data.ageConfirmed) throw new ApiError('AGE_CONFIRMATION_REQUIRED')
      const token = request.identity?.token
      if (!token) throw new ApiError('AUTH_REQUIRED')

      let response: Response
      try {
        response = await fetchImpl(meUrl, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(parsed.data),
          signal: AbortSignal.timeout(CLIENT_API_TIMEOUT_MS),
        })
      } catch {
        // Say which side failed, so a person debugging does not have to guess. No token, no body.
        request.log.warn({ upstream: 'unreachable' }, 'client API did not answer')
        throw new ApiError('SERVICE_UNAVAILABLE')
      }

      if (response.status === 200 || response.status === 201) {
        return reply.status(response.status).send({ created: response.status === 201 })
      }
      const body: unknown = await response.json().catch(() => null)
      const code = (body as { error?: { code?: unknown } } | null)?.error?.code
      // Only the status and the client API's own error code (a fixed word like EMAIL_NOT_VERIFIED).
      request.log.warn(
        { upstreamStatus: response.status, upstreamCode: typeof code === 'string' && /^[A-Z_]{3,40}$/.test(code) ? code : null },
        'client API refused account setup',
      )
      if (response.status === 401) throw new ApiError('AUTH_REQUIRED')
      if (code === 'EMAIL_NOT_VERIFIED') throw new ApiError('EMAIL_NOT_VERIFIED')
      if (code === 'AGE_CONFIRMATION_REQUIRED') throw new ApiError('AGE_CONFIRMATION_REQUIRED')
      throw new ApiError('SERVICE_UNAVAILABLE')
    },
  )
}
