-- DEVELOPMENT ONLY. Removes what dev/simulated-accept.sql installed. The fake client accounts it made are
-- removed by `npm run seed:remove` (their emails end @seed.fitsphere.test).
drop function if exists coach_dev.simulate_client_account(text);
drop function if exists coach_dev.simulate_client_account(text, jsonb);
drop function if exists coach_dev.create_pending_client(text, text, jsonb);
drop schema if exists coach_dev;
