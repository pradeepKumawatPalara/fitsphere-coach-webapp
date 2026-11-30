import type pg from 'pg'

export type Queryable = {
  query<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>
}

/**
 * Runs work in one transaction. With a gym id, the transaction is scoped to that gym: row level
 * security then shows only that gym's rows (CW-ADR-025). The gym id comes from the caller's
 * membership, never from a request body. The same goes for the user id, which scopes rows that
 * belong to one person (their own profile and settings).
 */
export type Db = {
  run<T>(work: (q: Queryable) => Promise<T>, gymId?: string, userId?: string): Promise<T>
}

export function createPgDb(pool: pg.Pool): Db {
  return {
    async run(work, gymId, userId) {
      const client = await pool.connect()
      try {
        await client.query('begin')
        if (gymId) await client.query("select set_config('coach.gym_id', $1, true)", [gymId])
        if (userId) await client.query("select set_config('coach.user_id', $1, true)", [userId])
        const result = await work(client)
        await client.query('commit')
        return result
      } catch (error) {
        await client.query('rollback').catch(() => undefined)
        throw error
      } finally {
        client.release()
      }
    },
  }
}
