# Data model: schema `coach`

Status: 🟡 Proposal, matches the migrations in `api/migrations` (CW-ADR-025, CW-ADR-028). The part below "Diagrams" is generated; edit `docs/data-model.header.md` and `docs/data-model.screens.md`, then run `npm run erd` in `api/`.

## How it fits with the client app

- Everyone, clients and coaches, is a row in the client app's `app.users`. We reference it and never write it (D-90).
- Our own tables live in schema `coach`. The coach API connects as the restricted role `coach_api`, so row level security applies: every gym table has `gym_id`, and the gym comes from the signed-in person's membership, never from the request.
- The client's logs (workouts, meals, weigh-ins ...) are read through views in schema `coach_read`, which show only the clients of the current gym.
- A coach and a client are linked by `coach.client_links`, created only when the client accepts an invitation (so it is also the consent record).

## Conventions

- Tables are plural `snake_case`; primary keys are `id uuid`.
- Instants are `timestamptz` in UTC; a day the user chose is a `date`.
- A foreign key to `app.users` that names the **owner** of a row cascades. One that only names the **author** is set to null.
- Migrations are additive: new tables and nullable columns, never a rename. Change a table with a new numbered file.
