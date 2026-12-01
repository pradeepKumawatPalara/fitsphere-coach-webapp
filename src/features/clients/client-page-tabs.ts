// The sections of the client page, in the order of board "ClientCalendar2". Calendar keeps its "coming soon"
// screen until its own task; Profile and settings and Check-ins and notes are live (CW-ADR-035); the rest say
// they are coming soon. `slug` is the last part of the address: /clients/<id>/<slug>.

export type ClientTab = { slug: string; label: string; live: boolean }

export const CLIENT_TABS: readonly ClientTab[] = [
  { slug: 'calendar', label: 'Calendar', live: false },
  { slug: 'progress', label: 'Progress', live: false },
  { slug: 'targets', label: 'Targets', live: false },
  { slug: 'food-log', label: 'Food log', live: false },
  { slug: 'notes', label: 'Check-ins and notes', live: true },
  { slug: 'goals', label: 'Goals', live: false },
  { slug: 'training-days', label: 'Training days', live: false },
  { slug: 'equipment', label: 'Equipment', live: false },
  { slug: 'files', label: 'Files', live: false },
  { slug: 'profile', label: 'Profile and settings', live: true },
]

export const tabBySlug = (slug: string): ClientTab | undefined => CLIENT_TABS.find((t) => t.slug === slug)
