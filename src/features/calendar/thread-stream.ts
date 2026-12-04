// The live thread (CW-ADR-053, task D07.7): reads the API's server-sent-events stream for one client with fetch and the
// normal Authorization header (EventSource cannot send one). The stream carries only a hint, `changed`; the caller then
// refetches the thread through TanStack Query. Plain functions here, so they are tested without a browser.

export type StreamEvent = { name: string; data: string }

/** Splits what has arrived so far into whole events; returns the unfinished rest to keep for the next chunk. */
export function parseStream(buffer: string): { events: StreamEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: StreamEvent[] = []
  for (const block of blocks) {
    let name = 'message'
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue // heartbeat
      if (line.startsWith('event:')) name = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trim())
    }
    if (block.split('\n').some((l) => l.startsWith('event:'))) events.push({ name, data: data.join('\n') })
  }
  return { events, rest }
}

/** Waits grow 1 s, 2 s, 4 s ... up to 30 s while the stream keeps failing. */
export const backoff = (failures: number) => Math.min(30_000, 1000 * 2 ** Math.max(0, failures - 1))

type Options = {
  url: string
  getToken: () => Promise<string | null>
  /** The stream is (re)connected or the thread changed: fetch the thread. */
  onChange: () => void
  signal: AbortSignal
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

/** Keeps a stream open until `signal` aborts: reconnects at once after `reconnect`, with backoff after a failure,
 *  and stops for good on `closed` or a 401/403/404 (access is gone). */
export async function runThreadStream({ url, getToken, onChange, signal, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Options) {
  let failures = 0
  while (!signal.aborted) {
    try {
      const token = await getToken()
      if (!token) return
      const response = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' }, signal })
      if ([401, 403, 404].includes(response.status)) return
      if (!response.ok || !response.body) throw new Error('stream refused')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parsed = parseStream(buffer)
        buffer = parsed.rest
        for (const event of parsed.events) {
          if (event.name === 'ready') failures = 0
          if (event.name === 'ready' || event.name === 'changed') onChange() // ready = catch up on anything missed
          if (event.name === 'closed') return
        }
      }
      failures = 0 // ended by `reconnect` or by the server: open again at once
    } catch {
      if (signal.aborted) return
      failures += 1
      await sleep(backoff(failures))
    }
  }
}
