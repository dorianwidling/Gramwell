-- Our own real trials and payments were still in the reports: 20261226140000_clean_analytics.sql left out our
-- accounts' visits and sign-ups, but only sandbox purchases. A real card used by one of us now counts as ours too.

/** Billing events the reports count. Sandbox rows stay in: the dashboard's "Test purchases" box decides on those. */
create or replace view public.real_billing with (security_invoker = true) as
  select b.* from public.billing_events b
  where b.environment = 'SANDBOX' or b.user_id is null or not public.is_internal(b.user_id);

revoke all on public.real_billing from anon, authenticated;
grant select on public.real_billing to service_role;

-- Every report reads that view instead of the raw table; nothing else in them changes. is_internal and
-- analytics_person keep the raw table: the first would call itself, the second shows one person's full story.
-- When you replace one of these functions later, write public.real_billing, not public.billing_events.
do $$
declare
  f text;
  def text;
begin
  foreach f in array array['paid_periods', 'mrr_at', 'analytics_kpis', 'analytics_report', 'analytics_sources', 'analytics_ai_costs', 'stats_export'] loop
    select pg_get_functiondef(p.oid) into strict def
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f;
    if position('public.billing_events' in def) = 0 and position('public.real_billing' in def) = 0 then
      raise exception '% does not read billing events', f;
    end if;
    execute replace(def, 'public.billing_events', 'public.real_billing');
  end loop;
end $$;
