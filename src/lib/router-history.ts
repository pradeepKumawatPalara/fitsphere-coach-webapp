// Where a page was opened from, carried in the router's history state (not in the address). The Dashboard's links to a
// client's calendar or profile pass FROM_DASHBOARD, so the client page can offer "‹ Dashboard" as its back link instead
// of "‹ All clients" (D09.3, Dashboard owner, 3 Dec 2026). History state survives Back and Forward but not a reload or a
// copied link, where the client page simply falls back to "‹ All clients".

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The page that opened this one, when it is not the usual parent. */
    from?: 'dashboard'
  }
}

export const FROM_DASHBOARD = { from: 'dashboard' } as const
