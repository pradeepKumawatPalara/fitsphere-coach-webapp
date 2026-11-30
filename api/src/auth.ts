// The one module that checks a Supabase sign-in token (CW-ADR-022). Replacing the provider
// means replacing this file. The token and the user id are never logged.
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { ApiError } from './errors.ts'

export type Identity = { subject: string; token: string }

export type Auth = {
  /** Checks a Supabase access token. Throws AUTH_REQUIRED, or SERVICE_UNAVAILABLE when the
   * signing keys cannot be fetched. */
  verify(token: string): Promise<Identity>
}

type Options = {
  supabaseUrl: string
  /** The project's signing keys; tests pass their own. */
  keySet?: JWTVerifyGetKey
}

// Asymmetric keys only: the legacy shared-secret (HS256) method is not accepted.
const ALGORITHMS = ['ES256', 'RS256']

export function createAuth(options: Options): Auth {
  const authUrl = `${options.supabaseUrl.replace(/\/+$/, '')}/auth/v1`
  const keySet = options.keySet ?? createRemoteJWKSet(new URL(`${authUrl}/.well-known/jwks.json`))

  return {
    async verify(token) {
      let payload
      try {
        ;({ payload } = await jwtVerify(token, keySet, {
          issuer: authUrl,
          audience: 'authenticated',
          algorithms: ALGORITHMS,
          requiredClaims: ['sub', 'exp'],
        }))
      } catch (error) {
        // A bad or expired token is the caller's problem (401); keys we cannot fetch are ours (503).
        const keysUnavailable =
          error instanceof errors.JWKSTimeout ||
          (error instanceof errors.JOSEError && error.code === 'ERR_JOSE_GENERIC')
        throw new ApiError(keysUnavailable ? 'SERVICE_UNAVAILABLE' : 'AUTH_REQUIRED')
      }
      if (payload.role !== 'authenticated' || payload.is_anonymous === true || !payload.sub) {
        throw new ApiError('AUTH_REQUIRED')
      }
      return { subject: payload.sub, token }
    },
  }
}
