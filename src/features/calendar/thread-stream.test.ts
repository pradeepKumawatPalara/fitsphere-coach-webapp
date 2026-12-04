import { describe, expect, it, vi } from 'vitest'

import { backoff, parseStream, runThreadStream } from './thread-stream'

const body = (text: string) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text))
      c.close()
    },
  })

describe('parseStream', () => {
  it('reads whole events, skips heartbeats and keeps the unfinished rest', () => {
    const out = parseStream('retry: 2000\nevent: ready\ndata: {"seq":"1"}\n\n: heartbeat\n\nevent: changed\ndata: {"seq":"2"}\n\nevent: cha')
    expect(out.events).toEqual([
      { name: 'ready', data: '{"seq":"1"}' },
      { name: 'changed', data: '{"seq":"2"}' },
    ])
    expect(out.rest).toBe('event: cha')
  })
})

describe('backoff', () => {
  it('doubles and stops at 30 seconds', () => {
    expect([1, 2, 3, 4, 10].map(backoff)).toEqual([1000, 2000, 4000, 8000, 30000])
  })
})

describe('runThreadStream', () => {
  it('asks for a refetch on ready and changed, sends the header, reconnects after reconnect and stops on closed', async () => {
    const onChange = vi.fn()
    const calls: string[] = []
    const answers = ['event: ready\ndata: {}\n\nevent: changed\ndata: {}\n\nevent: reconnect\ndata: {}\n\n', 'event: ready\ndata: {}\n\nevent: closed\ndata: {}\n\n']
    const fetchImpl = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      calls.push(String((init?.headers as Record<string, string>).authorization))
      return Promise.resolve(new Response(body(answers.shift() ?? ''), { status: 200 }))
    })
    await runThreadStream({ url: 'http://x/y', getToken: () => Promise.resolve('tok'), onChange, signal: new AbortController().signal, fetchImpl: fetchImpl })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(calls).toEqual(['Bearer tok', 'Bearer tok'])
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('gives up when access is gone, and waits before trying again after a failure', async () => {
    const gone = vi.fn(() => Promise.resolve(new Response('{}', { status: 404 })))
    await runThreadStream({ url: 'u', getToken: () => Promise.resolve('t'), onChange: vi.fn(), signal: new AbortController().signal, fetchImpl: gone })
    expect(gone).toHaveBeenCalledTimes(1)

    const controller = new AbortController()
    const waits: number[] = []
    const failing = vi.fn(() => Promise.reject(new Error('offline')))
    await runThreadStream({
      url: 'u', getToken: () => Promise.resolve('t'), onChange: vi.fn(), signal: controller.signal, fetchImpl: failing,
      sleep: (ms) => { waits.push(ms); if (waits.length === 3) controller.abort(); return Promise.resolve() },
    })
    expect(waits).toEqual([1000, 2000, 4000])
  })
})
