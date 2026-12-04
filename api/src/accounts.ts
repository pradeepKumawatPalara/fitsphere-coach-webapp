import type { Db } from './db.ts'

export type Role = 'head_coach' | 'coach'

/** isAdmin: a FitSphere platform admin (CW-ADR-052). An admin belongs to no gym. */
export type Account = { id: string; email: string; onboardedAt: Date | null; isAdmin: boolean }

export type Membership = { gymId: string; gymName: string; role: Role; status: 'invited' | 'active' }

// Both lookups are database functions (migration 0009) because they run before the gym is known
// and the API role cannot read app.users. The argument is always from the verified token.

export async function findAccount(db: Db, subject: string): Promise<Account | null> {
  const rows = await db.run((q) =>
    q.query<{ id: string; email: string; onboarded_at: Date | null; is_admin: boolean }>('select * from coach.find_account($1)', [subject]),
  )
  const row = rows.rows[0]
  return row ? { id: row.id, email: row.email, onboardedAt: row.onboarded_at, isAdmin: row.is_admin } : null
}

export async function findMemberships(db: Db, userId: string): Promise<Membership[]> {
  const result = await db.run((q) =>
    q.query<{ gym_id: string; gym_name: string; role: Role; status: 'invited' | 'active' }>(
      'select * from coach.memberships_of($1)',
      [userId],
    ),
  )
  return result.rows.map((r) => ({ gymId: r.gym_id, gymName: r.gym_name, role: r.role, status: r.status }))
}
