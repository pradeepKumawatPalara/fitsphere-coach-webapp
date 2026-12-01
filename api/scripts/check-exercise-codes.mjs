// Lists every workout exercise whose exercise_code is not a code of FitSphere's exercise library (ask C4).
//   npm run check:codes
// Read only. Exits 1 when it finds any, so it can run in a pipeline. It reads coach_read.exercise_library
// (that is app.exercises) and coach.workout_exercises with the owner's login from api/.env, and prints only
// codes and counts, never a client's name or anything personal.
import pg from 'pg'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL is not set. Put it in api/.env (see api/.env.example).')
  process.exit(1)
}
const client = new pg.Client({ connectionString: url, ssl: url.includes('localhost') || url.includes('127.0.0.1') ? false : { rejectUnauthorized: false } })
await client.connect()
try {
  const { rows } = await client.query(`
    select e.exercise_code as code, count(*)::int as rows
      from coach.workout_exercises e
     where e.exercise_code is not null
       and not exists (select 1 from coach_read.exercise_library l where l.code = e.exercise_code)
     group by e.exercise_code
     order by e.exercise_code`)
  if (rows.length === 0) {
    console.log('ok: every exercise_code is a code of the exercise library.')
  } else {
    console.error('Codes that are not in the exercise library:')
    for (const r of rows) console.error(`  ${r.code}  (${r.rows} row${r.rows === 1 ? '' : 's'})`)
    process.exitCode = 1
  }
} finally {
  await client.end()
}
