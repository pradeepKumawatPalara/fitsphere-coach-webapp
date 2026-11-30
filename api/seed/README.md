# Dummy data

Sample data so every screen has something to show while the app is built.

| | |
|---|---|
| Add it | `npm run seed` in `api/`, or paste `dummy-data.sql` into the Supabase SQL editor |
| Remove it | `npm run seed:remove`, or paste `remove-dummy-data.sql` |
| Whose team | The head coach whose email is at the top of `dummy-data.sql` (`v_head_email`) |
| Safe to repeat | Yes: running it twice adds nothing twice |

## What you get
- 3 coaches (Neha Kapoor, Arjun Rao, Priya Nair) and 12 clients (11 active, 1 archived), spread over the head coach and the 3 coaches.
- For each client: profile, targets set by their coach, five weeks of workouts, three weeks of meals, weigh-ins, steps and water. Aisha Khan and Dev Patel have slipped (few workouts, Dev stopped logging food and weight) so "needs attention" has something to find.
- Five tags, four workouts with exercises and sets, three programs (two standard, one live), programs given to five clients.
- Calendar entries for the first three clients (10 days back, 14 ahead), each workout with its own exercises and sets.
- A client plan, a water habit with logs, four to-dos, five notifications (three unread), two pending coach invitations (one expired).

## How it is kept apart from real data
- Fake people use emails ending `@seed.fitsphere.test` and have **no login**.
- The team's own sample items have ids starting `5eed0000-`.
- The removal script deletes exactly those, so your own team, accounts and anything you made yourself stay.
- The fake clients are rows in the client app's `app` tables (that is where logs live), in the same Supabase project the client app's beta uses. They have no login, so they cannot appear in anyone's app, but remove them when you are done.
