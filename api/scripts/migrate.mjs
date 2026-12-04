// Applies the SQL files in api/migrations to the database in DATABASE_URL, in order.
//   npm run migrate          apply every file not yet applied
//   npm run migrate:status   list applied and pending files, change nothing
//
// Each file runs in its own transaction and is recorded, with a checksum, in
// coach.schema_migrations. A file changed after it was applied is refused: add a new file instead.
// DATABASE_URL is read from api/.env by node's --env-file flag, so the password is never passed
// on a command line or printed. This script touches only schema coach and coach_read.
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')
const statusOnly = process.argv[2] === 'status'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Put it in api/.env (see api/.env.example).')
  process.exit(1)
}

const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()
const client = new pg.Client({ connectionString: url, ssl: url.includes('localhost') || url.includes('127.0.0.1') ? false : { rejectUnauthorized: false } })
await client.connect()

try {
  await client.query('create schema if not exists coach')
  await client.query(`create table if not exists coach.schema_migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now())`)
  const applied = new Map(
    (await client.query('select name, checksum from coach.schema_migrations')).rows.map((r) => [r.name, r.checksum]),
  )

  for (const file of files) {
    const sql = await readFile(join(dir, file), 'utf8')
    const checksum = createHash('sha256').update(sql).digest('hex')
    const was = applied.get(file)
    if (was) {
      // A file applied from a Windows checkout has CRLF line endings, so its stored checksum differs from the
      // LF file in the repo although the SQL is the same (0021 and 0028 were). Only a real edit is refused.
      const lf = sql.replace(/\r\n/g, '\n')
      const sameText = [lf, lf.replace(/\n/g, '\r\n')].some((text) => createHash('sha256').update(text).digest('hex') === was)
      if (!sameText) throw new Error(`${file} was changed after it was applied. Add a new migration instead.`)
      console.log(`applied  ${file}`)
      continue
    }
    if (statusOnly) {
      console.log(`pending  ${file}`)
      continue
    }
    await client.query('begin')
    try {
      await client.query(sql)
      await client.query('insert into coach.schema_migrations (name, checksum) values ($1, $2)', [file, checksum])
      await client.query('commit')
      console.log(`applied  ${file} (now)`)
    } catch (error) {
      await client.query('rollback')
      throw new Error(`${file} failed and was rolled back: ${error.message}`)
    }
  }
} finally {
  await client.end()
}
