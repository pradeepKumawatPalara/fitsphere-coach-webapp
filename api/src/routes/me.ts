import type { FastifyInstance } from 'fastify'
import { findMemberships } from '../accounts.ts'
import type { Deps } from '../app.ts'

export function registerMeRoutes(app: FastifyInstance, deps: Deps) {
  // Who is signed in and which team they belong to. Open to any account, even one with no team
  // yet, so the web app can tell "needs a team" from "ready". `admin` is true for the FitSphere
  // platform admin, who has no team and sees only the Gyms page (CW-ADR-052).
  app.get('/v1/coach/me', { config: { access: 'account' } }, async (request) => {
    const account = request.account
    if (!account) throw new Error('account missing')
    const memberships = account.isAdmin ? [] : await findMemberships(deps.db, account.id)
    const active = memberships.find((m) => m.status === 'active')
    return {
      user: { id: account.id, email: account.email, onboardedAt: account.onboardedAt?.toISOString() ?? null },
      admin: account.isAdmin,
      team: account.isAdmin ? null : active ? { id: active.gymId, name: active.gymName, role: active.role } : null,
    }
  })
}
