import type { FastifyInstance } from 'fastify'
import { findMemberships } from '../accounts.ts'
import type { Deps } from '../app.ts'

export function registerMeRoutes(app: FastifyInstance, deps: Deps) {
  // Who is signed in and which team they belong to. Open to any account, even one with no team
  // yet, so the web app can tell "needs a team" from "ready".
  app.get('/v1/coach/me', { config: { access: 'account' } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    const memberships = await findMemberships(deps.db, account.id)
    const active = memberships.find((m) => m.status === 'active')
    return {
      user: { id: account.id, email: account.email, onboardedAt: account.onboardedAt?.toISOString() ?? null },
      team: active ? { id: active.gymId, name: active.gymName, role: active.role } : null,
    }
  })
}
