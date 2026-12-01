# Spec · D06 to D10 (not started)

| | |
|---|---|
| **Status** | ⚪ Nothing built. This file only restates the board rows (`docs/FEATURE_BOARD.md`); full task text is in the "Daily plan" sheet of `FitSphere Coach (web).xlsx`. No criteria are written; they must be written before code (REQ-009). |

## D06 · Client calendar (CW-ADR-021, 009, 010)
| ID | Task | Depends on |
|---|---|---|
| D06.1 | Calendar: day columns, statuses (done, missed, due, planned, rest), continuous week scroll, week summary | D05.4 |
| D06.2 | Inline workout editor: title, coach note, warm-up, exercises, prescription, conditioning, cool-down, supersets, reorder | D06.1 |
| D06.3 | Empty-day add menu, hover toolbar (edit, move, copy, delete with undo, select), copy day and week | D06.2 |
| D06.4 | Calendar setting: how far ahead the client can see | D06.1 |

Today the Calendar tab is a placeholder (`src/features/calendar/client-calendar-placeholder.tsx`).

## D07 · Drawer, conversation, history (CW-ADR-013, 027, 026)
| ID | Task | Depends on |
|---|---|---|
| D07.1 | Workout drawer: results API, sets vs plan, client notes and video | D06 |
| D07.2 | Conversation: comments, private notes, reactions, composer; each logs a touchpoint | D07.1 |
| D07.3 | Notifications: created on client activity, bell panel, mark all as read | D07.2 |
| D07.4 | Exercise history search, Exercise history, Workouts and Metrics tabs | D07.1 |

The bell panel and `GET /v1/coach/notifications` exist (D02.4) but nothing creates notifications yet.

## D08 · Plans, habits, programs (CW-ADR-019, 009)
| ID | Task | Depends on |
|---|---|---|
| D08.1 | Plans: API, drawer, form, calendar markers | D06.1 |
| D08.2 | Habits: API, Habits view, form, results | D06.1 |
| D08.3 | Programs: API, page, Add program, 3 templates with "Use a copy" | D05.4 |
| D08.4 | Program builder: week tabs, Day 1 to 7, settings, Live variant | D08.3, D06.3 |

## D09 · Assign and dashboard (CW-ADR-019, 012)
| ID | Task | Depends on |
|---|---|---|
| D09.1 | Assign program: API, modal, clients on this program, sync to unedited future entries | D08.4 |
| D09.2 | Needs attention: alert rules, snooze API, tiles, list, "Showing" coach switcher | D04.1, D08.1 |
| D09.3 | Tasks, live feed, touchpoints card, goal setting | D07.2, D09.2 |

The compliance numbers and Needs filters from D04.1 and D04.4 are the inputs for D09.2.

## D10 · Admin, hardening, release (CW-ADR-007, 014, 015, 017)
| ID | Task | Depends on |
|---|---|---|
| D10.1 | Super Admin: guard, gyms list, suspend and reactivate, limits, stats, audit viewer (no client data) | D03.1 |
| D10.2 | Security review: access on every endpoint, IDOR, rate limits, secrets | All |
| D10.3 | Accessibility and performance pass; 200-client list under 2 s | All |
| D10.4 | Staging deploy of web and API, migrations from CI | D10.2 |
| D10.5 | Playwright smoke tests across the main flows | D10.4 |
| D10.6 | Release notes, demo script, handover | D10.5 |
