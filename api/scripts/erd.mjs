// Builds docs/data-model.md from the migrations: applies them to an in-memory Postgres (PGlite) on top
// of the stub `app` schema, reads the tables, columns and foreign keys back, and writes Mermaid
// diagrams (they render on GitHub). Run with `npm run erd` in api/. The hand-written parts of the
// document (screen mapping, rules) live in docs/data-model.header.md and docs/data-model.screens.md.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'

const here = dirname(fileURLToPath(import.meta.url))
const api = join(here, '..')
const docs = join(api, '..', 'docs')

const db = new PGlite({ extensions: { btree_gist } })
await db.exec(await readFile(join(api, 'test', 'app-stub.sql'), 'utf8'))
for (const file of (await readdir(join(api, 'migrations'))).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()) {
  await db.exec(await readFile(join(api, 'migrations', file), 'utf8'))
}

const columns = (
  await db.query(`
    select c.relname as table_name, a.attname as column_name, t.typname as type, a.attnotnull as not_null, a.attnum as position
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid and c.relkind = 'r'
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'coach'
    join pg_type t on t.oid = a.atttypid
    where a.attnum > 0 and not a.attisdropped
    order by c.relname, a.attnum`)
).rows
const keys = (
  await db.query(`
    select c.relname as table_name, con.contype, con.confdeltype as delete_rule,
           (select array_agg(att.attname order by k.ord) from unnest(con.conkey) with ordinality k(attnum, ord)
              join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum) as cols,
           rn.nspname as ref_schema, rc.relname as ref_table
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'coach'
    left join pg_class rc on rc.oid = con.confrelid
    left join pg_namespace rn on rn.oid = rc.relnamespace
    where con.contype in ('p', 'f')
    order by c.relname, con.conname`)
).rows

const tables = [...new Set(columns.map((c) => c.table_name))].filter((t) => t !== 'schema_migrations')
const pk = new Map()
const fkCols = new Map()
const foreignKeys = []
for (const k of keys) {
  if (k.contype === 'p') pk.set(k.table_name, new Set(k.cols))
  else {
    foreignKeys.push(k)
    const set = fkCols.get(k.table_name) ?? new Set()
    k.cols.forEach((c) => set.add(c))
    fkCols.set(k.table_name, set)
  }
}

const GROUPS = [
  ['Gym, people and invitations', ['gyms', 'gym_settings', 'gym_members', 'member_profiles', 'invitations', 'invitation_sends', 'client_links', 'alert_settings', 'alert_snoozes', 'ref_values']],
  ['Clients and library', ['gym_clients', 'client_tags', 'client_tag_links', 'exercises', 'exercise_patterns', 'exercise_synonyms']],
  ['Workouts, programs and calendar', ['workout_templates', 'workout_exercises', 'exercise_sets', 'programs', 'program_weeks', 'program_days', 'trainings', 'calendar_activities']],
  ['Plans, comments and habits', ['client_plans', 'diet_plans', 'diet_plan_meals', 'diet_plan_options', 'diet_plan_option_items', 'activity_comments', 'activity_reactions', 'activity_attachments', 'lifestyle_targets', 'habit_logs']],
  ['Tasks, notifications and audit', ['coach_tasks', 'notifications', 'audit_log']],
]
const grouped = new Set(GROUPS.flatMap(([, names]) => names))
const missing = tables.filter((t) => !grouped.has(t))
if (missing.length > 0) throw new Error(`Tables not in any diagram group: ${missing.join(', ')}. Add them to GROUPS in api/scripts/erd.mjs.`)

const typeName = (udt) => (udt.startsWith('_') ? `${udt.slice(1)}_array` : udt)

function diagram(names) {
  const lines = ['```mermaid', 'erDiagram']
  const inGroup = new Set(names)
  const external = new Set()
  const relations = []
  for (const k of foreignKeys) {
    if (!inGroup.has(k.table_name)) continue
    const target = k.ref_schema === 'app' ? `app_${k.ref_table}` : k.ref_table
    if (k.ref_schema === 'app') external.add(target)
    else if (!inGroup.has(k.ref_table)) external.add(k.ref_table)
    const nullable = k.cols.some((c) => !columns.find((x) => x.table_name === k.table_name && x.column_name === c)?.not_null)
    const rule = { c: 'cascade', n: 'set null', r: 'restrict', a: 'no action' }[k.delete_rule] ?? k.delete_rule
    relations.push(`  ${k.table_name} }o--${nullable ? 'o|' : '||'} ${target} : "${k.cols.join(', ')} (${rule})"`)
  }
  for (const table of names) {
    lines.push(`  ${table} {`)
    for (const c of columns.filter((x) => x.table_name === table)) {
      const marks = [pk.get(table)?.has(c.column_name) ? 'PK' : null, fkCols.get(table)?.has(c.column_name) ? 'FK' : null].filter(Boolean).join(',')
      lines.push(`    ${typeName(c.type)} ${c.column_name}${marks ? ` ${marks}` : ''}`)
    }
    lines.push('  }')
  }
  for (const name of [...external].sort()) {
    lines.push(`  ${name} {`, `    ${name === 'app_users' ? 'uuid id PK' : 'uuid id'}`, '  }')
  }
  lines.push(...relations, '```')
  return lines.join('\n')
}

// Every foreign key to app.users and what happens when that user is deleted.
const userKeys = foreignKeys
  .filter((k) => k.ref_schema === 'app' && k.ref_table === 'users')
  .map((k) => ({ table: k.table_name, column: k.cols.join(', '), rule: { c: 'cascade', n: 'set null' }[k.delete_rule] ?? k.delete_rule }))
  .sort((a, b) => a.table.localeCompare(b.table) || a.column.localeCompare(b.column))

const header = await readFile(join(docs, 'data-model.header.md'), 'utf8')
const screens = await readFile(join(docs, 'data-model.screens.md'), 'utf8')
const out = [
  header.trim(),
  '',
  '## Diagrams',
  '',
  `Generated from the migrations in \`api/migrations\` (${tables.length} tables). Do not edit by hand: run \`npm run erd\` in \`api/\`. \`app_users\` is the client app's \`app.users\` table, which we reference but never write.`,
  '',
  ...GROUPS.flatMap(([title, names]) => [`### ${title}`, '', diagram(names), '']),
  '## What happens to our rows when a user is deleted',
  '',
  'Every foreign key from a `coach` table to `app.users` either **cascades** (the row belongs to that person and goes with them) or is **set to null** (the person only authored or acted on the row, which outlives them). A test (`api/test/migrations.test.mjs`) fails if any other rule appears.',
  '',
  '| Table | Column | When the user is deleted |',
  '|---|---|---|',
  ...userKeys.map((k) => `| \`${k.table}\` | \`${k.column}\` | ${k.rule} |`),
  '',
  screens.trim(),
  '',
].join('\n')
await writeFile(join(docs, 'data-model.md'), out)
console.log(`wrote docs/data-model.md: ${tables.length} tables, ${foreignKeys.length} foreign keys, ${userKeys.length} to app.users`)
await db.close()
