import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { ApiError } from '../errors.ts'
import { accessibleClient } from './client-access.ts'

// The coach web app's live thread (CW-ADR-053, task D07.7): a server-sent-events stream for ONE client, opened while their
// calendar or a workout drawer is open. It carries no message text: only a small hint, `changed`, with the new counter, the
// moment a comment (a private note too), a deletion or a reaction changes. The web app then fetches the thread through the
// ordinary conversation route (TanStack Query), so a message is never copied into app state.
//
// How it works without LISTEN (the pooled connection does not support it): once per `pollMs` the API reads one indexed row,
// coach.client_thread_seq (migration 0032), and writes `changed` when the number moved. Access is checked again on every
// read, so a coach who loses the client, or leaves the team, is closed within a second.
//
// The browser's EventSource cannot send the Authorization header, and a token in the address would end up in logs, so the web
// app reads this stream with fetch and its normal header. The stream ends itself after `maxMs` with `reconnect` (Cloud Run
// closes a request after its time limit); the web app reconnects at once and catches up by fetching the thread.
//
// Events: `ready` {seq} once opened; `changed` {seq}; `reconnect` {} just before the planned end; `closed` {} when access is
// gone. A line starting with `:` is a heartbeat. The text of a message never travels on this stream.

const uuid = z.uuid()
const DEFAULTS = { pollMs: 1000, heartbeatMs: 15_000, maxMs: 240_000, maxPerUser: 5 }

export function registerCalendarThreadEventRoutes(app: FastifyInstance, deps: Deps) {
  const settings = { ...DEFAULTS, ...deps.config.threadStream }
  const openByUser = new Map<string, number>()

  app.get<{ Params: { clientId: string } }>(
    '/v1/coach/clients/:clientId/thread-events',
    { config: { access: 'member' as const } },
    async (request, reply) => {
      const { account, membership } = request
      if (!account || !membership) throw new Error('context missing')
      const client = uuid.safeParse(request.params.clientId)
      if (!client.success) throw new ApiError('NOT_FOUND')
      const head = membership.role === 'head_coach'

      /** One cheap read: this caller may still reach the client, and the client's counter. */
      const read = () =>
        deps.db.run(
          async (q) => {
            await accessibleClient(q, client.data, head ? null : account.id)
            return (await q.query<{ seq: string }>('select seq::text as seq from coach.client_thread_seq where client_user_id = $1', [client.data])).rows[0]?.seq ?? '0'
          },
          membership.gymId,
          account.id,
        )

      // Refused here, before the stream starts, so the answer is the ordinary JSON error (404 for a client the caller cannot reach).
      let last = await read()
      if ((openByUser.get(account.id) ?? 0) >= settings.maxPerUser) throw new ApiError('RATE_LIMITED')
      openByUser.set(account.id, (openByUser.get(account.id) ?? 0) + 1)

      reply.hijack()
      const raw = reply.raw
      // the headers already set on the reply (the CORS plugin's) must survive the hand-over to the raw response
      const kept: Record<string, string | number | string[]> = {}
      for (const [name, value] of Object.entries(reply.getHeaders())) if (value !== undefined) kept[name] = value
      raw.writeHead(200, {
        ...kept,
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      })
      const send = (text: string) => {
        if (!raw.destroyed && !raw.writableEnded) raw.write(text)
      }
      send(`retry: 2000\nevent: ready\ndata: ${JSON.stringify({ seq: last })}\n\n`)

      let busy = false
      let failures = 0
      let finished = false
      const timers: NodeJS.Timeout[] = []
      const finish = (closing?: string) => {
        if (finished) return
        finished = true
        timers.forEach((t) => clearInterval(t))
        clearTimeout(ender)
        const left = (openByUser.get(account.id) ?? 1) - 1
        if (left <= 0) openByUser.delete(account.id)
        else openByUser.set(account.id, left)
        if (closing) send(closing)
        if (!raw.destroyed && !raw.writableEnded) raw.end()
      }
      timers.push(
        setInterval(() => {
          if (busy || finished) return
          busy = true
          read()
            .then((seq) => {
              failures = 0
              if (seq !== last) {
                last = seq
                send(`event: changed\ndata: ${JSON.stringify({ seq })}\n\n`)
              }
            })
            .catch((error: unknown) => {
              if (error instanceof ApiError && error.code === 'NOT_FOUND') return finish('event: closed\ndata: {}\n\n')
              failures += 1
              request.log.warn({ failures }, 'thread stream read failed')
              if (failures >= 5) finish('event: closed\ndata: {}\n\n')
            })
            .finally(() => {
              busy = false
            })
        }, settings.pollMs),
        setInterval(() => send(': heartbeat\n\n'), settings.heartbeatMs),
      )
      const ender = setTimeout(() => finish('event: reconnect\ndata: {}\n\n'), settings.maxMs)
      request.raw.on('close', () => finish())
    },
  )
}
