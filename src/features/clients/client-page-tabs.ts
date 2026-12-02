// The sections of the client page, in the order of board "ClientCalendar2". `slug` is the last part of the address:
// /clients/<id>/<slug>. `shown` decides which tabs appear: for now only Calendar and Profile and settings (owner,
// 2 Dec 2026: the other eight come back as they are built). A hidden tab's page still exists and opens from a direct
// link; set `shown` to true to bring the tab back. `live` says whether the section is built (Check-ins and notes holds
// the private coach notes, CW-ADR-035, though its tab is hidden for now).

export type ClientTab = { slug: string; label: string; live: boolean; shown: boolean }

export const CLIENT_TABS: readonly ClientTab[] = [
  { slug: 'calendar', label: 'Calendar', live: true, shown: true },
  { slug: 'progress', label: 'Progress', live: false, shown: false },
  { slug: 'targets', label: 'Targets', live: false, shown: false },
  { slug: 'food-log', label: 'Food log', live: false, shown: false },
  { slug: 'notes', label: 'Check-ins and notes', live: true, shown: false },
  { slug: 'goals', label: 'Goals', live: false, shown: false },
  { slug: 'training-days', label: 'Training days', live: false, shown: false },
  { slug: 'equipment', label: 'Equipment', live: false, shown: false },
  { slug: 'files', label: 'Files', live: false, shown: false },
  { slug: 'profile', label: 'Profile and settings', live: true, shown: true },
]

/** The tabs that appear on the client page. */
export const SHOWN_CLIENT_TABS: readonly ClientTab[] = CLIENT_TABS.filter((t) => t.shown)

export const tabBySlug = (slug: string): ClientTab | undefined => CLIENT_TABS.find((t) => t.slug === slug)
