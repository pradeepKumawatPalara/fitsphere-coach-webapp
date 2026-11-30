// Runs one SQL file against the database in DATABASE_URL (the owner's login), in one go.
//   npm run seed          adds the dummy data (seed/dummy-data.sql)
//   npm run seed:remove   removes it again (seed/remove-dummy-data.sql)
// The files are DO blocks, so each runs as one statement: if anything fails, nothing is kept.
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const file = process.argv[2]
if (!file) {
  console.error('Usage: node scripts/run-sql.mjs <file.sql>')
  process.exit(1)
}
const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Put it in api/.env (see api/.env.example).')
  process.exit(1)
}

const sql = await readFile(join(dirname(fileURLToPath(import.meta.url)), '..', file), 'utf8')
const client = new pg.Client({ connectionString: url, ssl: url.includes('localhost') || url.includes('127.0.0.1') ? false : { rejectUnauthorized: false } })
client.on('notice', (notice) => console.log(notice.message))
await client.connect()
try {
  await client.query(sql)
  console.log(`done: ${file}`)
} catch (error) {
  console.error(`failed, nothing was changed: ${error.message}`)
  process.exitCode = 1
} finally {
  await client.end()
}
