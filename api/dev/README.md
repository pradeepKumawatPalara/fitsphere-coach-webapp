# Development-only SQL

Nothing here is a migration and none of it must ever run against production (CW-ADR-030).

| | |
|---|---|
| `simulated-accept.sql` | Installs `coach_dev.simulate_client_account`, which the "Simulate accept" menu item uses to make a fake client account |
| `remove-simulated-accept.sql` | Removes it again |
| `link-test-client.sql` | Installs `coach_dev.link_test_client(client email, coach email)`: makes an existing FitSphere test account an active client of a coach and adds three published entries (rest, two workouts with real exercise codes), so the phone's Workout tab can be tried (ask C1) |
| `remove-link-test-client.sql` | Removes it again (`npm run dev:uninstall-link`) |

## Use
1. In `api/`: `npm run dev:install` (needs `DATABASE_URL`, the owner login, in `api/.env`).
2. Put `ALLOW_SIMULATED_ACCEPT=true` in `api/.env` and restart the API. The API refuses to start with it on while `NODE_ENV=production`.
3. Sign in as the head coach, open Clients, choose Invited, and use "Simulate accept" in a client's menu. The menu item shows only in a development build of the web app.

Accounts made by "Simulate accept" have emails ending `@seed.fitsphere.test` and no login (clients added directly can have any email); `npm run seed:remove` deletes them with the other dummy data. `npm run dev:uninstall` removes the function.
