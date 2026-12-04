-- New Supabase projects no longer grant the API roles access to the public schema by default.
-- Restore the access the app relies on. Every table here has row-level security, so these grants
-- only let each person reach their own rows (policies in the earlier migrations).

grant usage on schema public to anon, authenticated, service_role;

-- Server functions (Edge Functions use service_role) can use everything.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Signed-in people: their own records and household data, read-only Pro status and AI usage.
grant select, insert, update, delete on public.records, public.shared_records to authenticated;
grant select on public.households, public.household_members to authenticated;
grant select on public.subscriptions, public.ai_usage to authenticated;
-- wearable_connections and oauth_states stay server-only; the app reads them through wearable_status().

-- Tables and functions added later get the same server access automatically.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
