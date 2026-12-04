import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import Fastify, { LogController, type FastifyInstance } from 'fastify'
import { ZodError } from 'zod'
import { findAccount, findMemberships, type Account, type Membership, type Role } from './accounts.ts'
import type { Auth, Identity } from './auth.ts'
import type { Db } from './db.ts'
import type { EmailSender } from './email.ts'
import { ApiError, ERRORS, type ErrorCode } from './errors.ts'
import type { ObjectStorage } from './storage.ts'
import { registerAccountRoutes } from './routes/account.ts'
import { registerAddClientRoutes } from './routes/add-client.ts'
import { registerCoachInvitedClientRoutes } from './routes/coach-invited-clients.ts'
import { registerClientInvitationRoutes } from './routes/client-invitations.ts'
import { registerClientServiceRoutes } from './routes/client-services.ts'
import { registerClientCalendarRoutes } from './routes/client-calendar.ts'
import { registerHabitRoutes } from './routes/habits.ts'
import { registerClientSummaryRoutes } from './routes/client-summary.ts'
import { registerClientArchiveRoutes } from './routes/client-archive.ts'
import { registerClientDetailRoutes } from './routes/client-detail.ts'
import { registerClientProfileDetailsRoutes } from './routes/client-profile-details.ts'
import { registerClientExportRoutes } from './routes/client-export.ts'
import { registerClientNoteRoutes } from './routes/client-notes.ts'
import { registerClientTagRoutes } from './routes/client-tags.ts'
import { registerClientRoutes } from './routes/clients.ts'
import { registerInvitationRoutes } from './routes/invitations.ts'
import { registerMeRoutes } from './routes/me.ts'
import { registerSettingsRoutes } from './routes/settings.ts'
import { registerSummaryRoutes } from './routes/summary.ts'
import { registerCoachRoutes } from './routes/coaches.ts'
import { registerDashboardRoutes } from './routes/dashboard.ts'
import { registerDashboardTaskRoutes } from './routes/dashboard-tasks.ts'
import { registerGymSettingsRoutes } from './routes/gym-settings.ts'
import { registerDashboardFeedRoutes } from './routes/dashboard-feed.ts'
import { registerProgramRoutes } from './routes/programs.ts'
import { registerExerciseRoutes } from './routes/exercises.ts'
import { registerCalendarRoutes } from './routes/calendar.ts'
import { registerCalendarPhotoRoutes } from './routes/calendar-photos.ts'
import { registerCalendarResultsRoutes } from './routes/calendar-results.ts'
import { registerCalendarConversationRoutes } from './routes/calendar-conversation.ts'
import { registerExerciseHistoryRoutes } from './routes/exercise-history.ts'
import { registerClientPlanRoutes } from './routes/client-plans.ts'
import { registerProgramBuilderRoutes } from './routes/program-builder.ts'
import { registerProgramAssignRoutes } from './routes/program-assign.ts'
import { registerTeamRoutes } from './routes/team.ts'
import { registerAdminGymRoutes } from './routes/admin-gyms.ts'

// How far a request must get before the handler runs. A route that says nothing gets 'member'
// (fail closed): only routes that opt in are open. 'admin' is the FitSphere platform admin
// (CW-ADR-052): an account with an active admin grant, never a gym member. A platform admin is
// refused on every 'member' route, so they never see a gym's clients or plans.
export type Access = 'public' | 'signedIn' | 'account' | 'member' | 'admin'

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access
    /** With access 'member': the roles allowed in. Empty or missing means any member. */
    roles?: Role[]
  }
  interface FastifyRequest {
    identity?: Identity
    account?: Account
    membership?: Membership
  }
}

export type Deps = {
  auth: Auth
  db: Db
  config: { corsOrigin: string; clientApiUrl: string; logLevel?: string; clientInviteUrl?: string; allowSimulatedAccept?: boolean }
  fetch?: typeof fetch
  /** Sends invitation emails. Without it the head coach is given the link to share. */
  email?: EmailSender | null
  /** Signed links for coach photos. Without it, photo upload answers "not set up". */
  storage?: ObjectStorage | null
  /** The clock. Only tests set it, to fix "today"; the server uses the real time. */
  now?: () => Date
  /** Tests read the log from here, to prove it holds no token or personal data. */
  logStream?: NodeJS.WritableStream
}

function bearerToken(header: string | undefined): string {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  if (!match?.[1]) throw new ApiError('AUTH_REQUIRED')
  return match[1]
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({
    // Requests are logged once, below, without headers, query or body: no tokens, no personal data.
    logger: {
      level: deps.config.logLevel ?? 'info',
      redact: ['req.headers.authorization', 'req.headers.cookie'],
      ...(deps.logStream ? { stream: deps.logStream } : {}),
    },
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: true,
    bodyLimit: 64 * 1024,
  })

  await app.register(cors, {
    origin: deps.config.corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['authorization', 'content-type'],
  })
  await app.register(rateLimit, {
    global: true,
    max: 120,
    timeWindow: '1 minute',
    errorResponseBuilder: () => new ApiError('RATE_LIMITED'),
  })

  app.addHook('onRequest', async (request) => {
    const config = request.routeOptions.config
    const access = config.access ?? 'member'
    if (access === 'public') return

    request.identity = await deps.auth.verify(bearerToken(request.headers.authorization))
    if (access === 'signedIn') return

    const account = await findAccount(deps.db, request.identity.subject)
    if (!account) throw new ApiError('ACCOUNT_SETUP_REQUIRED')
    request.account = account
    if (access === 'account') return

    if (access === 'admin') {
      if (!account.isAdmin) throw new ApiError('FORBIDDEN')
      return
    }
    if (account.isAdmin) throw new ApiError('FORBIDDEN')

    const memberships = await findMemberships(deps.db, account.id)
    const membership = memberships.find((m) => m.status === 'active')
    if (!membership) throw new ApiError('NO_TEAM')
    if (config.roles && config.roles.length > 0 && !config.roles.includes(membership.role)) {
      throw new ApiError('FORBIDDEN')
    }
    request.membership = membership
  })

  app.addHook('onResponse', (request, reply, done) => {
    request.log.info(
      { method: request.method, route: request.routeOptions.url, status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
      'request',
    )
    done()
  })

  app.setErrorHandler((error, request, reply) => {
    let code: ErrorCode = 'INTERNAL'
    if (error instanceof ApiError) code = error.code
    else if (error instanceof ZodError) code = 'VALIDATION_FAILED'
    else if (typeof error === 'object' && error !== null && 'statusCode' in error) {
      const status = (error as { statusCode?: number }).statusCode
      if (status === 400 || status === 413 || status === 415) code = 'VALIDATION_FAILED'
      else if (status === 404) code = 'NOT_FOUND'
    }
    // Log the kind of failure only: an error message from the database can contain values.
    if (code === 'INTERNAL') request.log.error({ errorName: error instanceof Error ? error.name : 'unknown' }, 'unhandled error')
    void reply.status(ERRORS[code].status).send({ error: { code, message: ERRORS[code].message } })
  })

  app.setNotFoundHandler((_request, reply) => {
    void reply.status(404).send({ error: { code: 'NOT_FOUND', message: ERRORS.NOT_FOUND.message } })
  })

  app.get('/health', { config: { access: 'public' } }, () => ({ status: 'ok' }))
  registerMeRoutes(app, deps)
  registerAccountRoutes(app, deps)
  registerTeamRoutes(app, deps)
  registerAdminGymRoutes(app, deps)
  registerCoachRoutes(app, deps)
  const listClients = registerClientRoutes(app, deps)
  registerClientExportRoutes(app, deps, listClients)
  registerClientTagRoutes(app, deps)
  registerClientArchiveRoutes(app, deps)
  registerClientNoteRoutes(app, deps)
  registerClientDetailRoutes(app, deps)
  registerAddClientRoutes(app, deps)
  registerClientInvitationRoutes(app, deps)
  registerCoachInvitedClientRoutes(app, deps)
  registerClientServiceRoutes(app, deps)
  registerClientProfileDetailsRoutes(app, deps)
  registerClientSummaryRoutes(app, deps)
  registerClientCalendarRoutes(app, deps)
  registerHabitRoutes(app, deps)
  registerDashboardRoutes(app, deps)
  registerDashboardTaskRoutes(app, deps)
  registerGymSettingsRoutes(app, deps)
  registerDashboardFeedRoutes(app, deps)
  registerInvitationRoutes(app, deps)
  registerSettingsRoutes(app, deps)
  registerSummaryRoutes(app, deps)
  registerProgramRoutes(app, deps)
  registerExerciseRoutes(app, deps)
  registerCalendarRoutes(app, deps)
  registerCalendarResultsRoutes(app, deps)
  registerCalendarPhotoRoutes(app, deps)
  registerCalendarConversationRoutes(app, deps)
  registerExerciseHistoryRoutes(app, deps)
  registerClientPlanRoutes(app, deps)
  registerProgramBuilderRoutes(app, deps)
  registerProgramAssignRoutes(app, deps)

  return app
}
