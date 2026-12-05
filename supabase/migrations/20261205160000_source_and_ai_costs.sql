-- Two pre-launch additions to the analytics dashboard:
-- 1. "Who sent you?": the onboarding answer of people who arrive without a short link (Play Store search, a friend,
--    a creator who didn't use a link), saved next to first-touch attribution and shown as a funnel by source.
-- 2. AI cost per person: every Claude request's token usage and dollar cost (worked out by the function from the
--    model's price), so the dashboard can show what the coach and other AI features cost per member per month.
--    No prompts, answers or photos are kept: only the feature, the model and the token counts.

/* ---------- Who sent you? ---------- */

-- 'instagram', 'creator', 'friend', 'play-search', 'tiktok-youtube', 'other'
alter table public.contact_profiles add column if not exists heard_from text
  check (heard_from is null or heard_from ~ '^[a-z][a-z-]{0,29}$');
-- the creator's name (or "something else" text) they typed, if any
alter table public.contact_profiles add column if not exists heard_from_detail text
  check (heard_from_detail is null or char_length(heard_from_detail) <= 60);

/* ---------- AI usage and cost ---------- */

create table if not exists public.ai_requests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null,
  -- 'coach', 'meal', 'suggest', 'label', 'recipe'
  feature text not null,
  -- the model that actually answered (a server-side fallback can switch it)
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  -- worked out at the time from the model's list price, in US dollars
  cost_usd numeric(12, 6) not null default 0
);
create index if not exists ai_requests_at on public.ai_requests (at);
create index if not exists ai_requests_user_at on public.ai_requests (user_id, at);
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from anon, authenticated;
grant all on public.ai_requests to service_role;

/* ---------- Reports ---------- */

/** Where each source's sign-ups came from, and how far they got. A short link wins over the quiz answer. */
create or replace function public.analytics_sources(p_from timestamptz, p_to timestamptz, p_platform text, p_sandbox boolean)
returns jsonb
language sql stable security definer set search_path = public as $$
  with
  ever as (
    select user_id,
      bool_or(type = 'INITIAL_PURCHASE') as trial_or_paid,
      bool_or((type = 'RENEWAL' and is_trial_conversion) or (type in ('INITIAL_PURCHASE', 'RENEWAL') and coalesce(period_type, 'NORMAL') <> 'TRIAL' and price_usd > 0)) as paid,
      coalesce(sum(price_usd) filter (where type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and price_usd > 0), 0) as revenue,
      coalesce(sum(price_usd * coalesce(takehome, 0.85)) filter (where type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and price_usd > 0), 0) as proceeds
    from public.billing_events
    where user_id is not null and (p_sandbox or coalesce(environment, 'PRODUCTION') <> 'SANDBOX')
    group by user_id
  ),
  signups as (
    select c.user_id, c.first_link, c.heard_from, nullif(lower(trim(c.heard_from_detail)), '') as detail,
      case when c.first_link is not null then 'link'
           when c.heard_from is not null then 'answer'
           when c.utm_source is not null then 'utm'
           else 'unknown' end as kind,
      coalesce(c.first_link, c.heard_from, case when c.utm_source is not null then concat_ws(' / ', c.utm_source, c.utm_medium) end, 'unknown') as k,
      coalesce(e.trial_or_paid, false) as trial, coalesce(e.paid, false) as paid, coalesce(e.revenue, 0) as revenue, coalesce(e.proceeds, 0) as proceeds
    from public.contact_profiles c
    left join ever e on e.user_id = c.user_id
    where c.created_at >= p_from and c.created_at < p_to
      and (p_platform is null or c.platform = p_platform)
  ),
  answered as (
    select props->>'source' as k, count(distinct anon_id) as n
    from public.analytics_events
    where name = 'source_answer' and at >= p_from and at < p_to and (p_platform is null or platform = p_platform)
    group by 1
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.signups desc) from (
      select s.kind, s.k, count(*) signups, count(*) filter (where s.trial) trials, count(*) filter (where s.paid) paid,
        round(sum(s.revenue), 2) revenue, round(sum(s.proceeds), 2) proceeds,
        (select a.n from answered a where s.kind = 'answer' and a.k = s.k) answered
      from signups s group by s.kind, s.k) x), '[]'::jsonb),
    'creators', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.signups desc) from (
      select coalesce(s.detail, '(no name given)') k, count(*) signups, count(*) filter (where s.trial) trials, count(*) filter (where s.paid) paid,
        round(sum(s.revenue), 2) revenue, round(sum(s.proceeds), 2) proceeds
      from signups s where s.kind = 'answer' and s.heard_from = 'creator' group by 1 limit 100) x), '[]'::jsonb),
    'other', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
      select s.detail k, count(*) n from signups s where s.kind = 'answer' and s.heard_from = 'other' and s.detail is not null group by 1 limit 50) x), '[]'::jsonb),
    -- everyone who answered on the quiz, signed up or not
    'answered', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from answered), '[]'::jsonb)
  )
$$;

/** What the AI features cost in a window: in total, per feature, per member and per paying subscriber per month. */
create or replace function public.analytics_ai_costs(p_from timestamptz, p_to timestamptz, p_tz text, p_sandbox boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  span_end timestamptz := least(p_to, now());
  days numeric := greatest(1, extract(epoch from (least(p_to, now()) - p_from)) / 86400);
  months numeric := greatest(1, extract(epoch from (least(p_to, now()) - p_from)) / 86400) / 30.44;
  bucket text := case when extract(epoch from (p_to - p_from)) / 86400 > 120 then 'week' else 'day' end;
  s0 jsonb := public.mrr_at(p_from, null, p_sandbox);
  s1 jsonb := public.mrr_at(span_end, null, p_sandbox);
  out jsonb;
begin
  with
  u as (
    select a.*,
      -- what the person was when they made the request
      case when exists (select 1 from public.paid_periods(p_sandbox) p where p.user_id = a.user_id and p.purchased_at <= a.at and p.expires_at > a.at) then 'paid'
           when exists (select 1 from public.billing_events b where b.user_id = a.user_id and b.type = 'INITIAL_PURCHASE' and b.period_type = 'TRIAL' and b.purchased_at <= a.at and b.expires_at > a.at) then 'trial'
           else 'other' end as status
    from public.ai_requests a
    where a.at >= p_from and a.at < p_to
  ),
  per_user as (
    select user_id, sum(cost_usd) * 30.44 / days as month_cost from u where user_id is not null group by user_id
  ),
  buckets as (
    select g as b from generate_series(date_trunc(bucket, p_from at time zone p_tz), date_trunc(bucket, (p_to - interval '1 second') at time zone p_tz), ('1 ' || bucket)::interval) g
  )
  select jsonb_build_object(
    'days', round(days, 1),
    'cost', coalesce((select round(sum(cost_usd), 4) from u), 0),
    'requests', (select count(*) from u),
    'users', (select count(distinct user_id) from u),
    'paidCost', coalesce((select round(sum(cost_usd), 4) from u where status = 'paid'), 0),
    'paidUsers', (select count(distinct user_id) from u where status = 'paid'),
    'trialCost', coalesce((select round(sum(cost_usd), 4) from u where status = 'trial'), 0),
    'trialUsers', (select count(distinct user_id) from u where status = 'trial'),
    'otherCost', coalesce((select round(sum(cost_usd), 4) from u where status = 'other'), 0),
    -- average paying subscribers and trials over the window (start and end), to divide by
    'avgSubscribers', round(((s0->>'subscribers')::numeric + (s1->>'subscribers')::numeric) / 2, 1),
    'avgTrials', round(((s0->>'trials')::numeric + (s1->>'trials')::numeric) / 2, 1),
    'months', round(months, 3),
    'userMonth', jsonb_build_object(
      'p50', coalesce((select round(percentile_cont(0.5) within group (order by month_cost)::numeric, 4) from per_user), 0),
      'p90', coalesce((select round(percentile_cont(0.9) within group (order by month_cost)::numeric, 4) from per_user), 0),
      'max', coalesce((select round(max(month_cost), 4) from per_user), 0)
    ),
    'features', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.cost desc) from (
      select feature k, count(*) requests, count(distinct user_id) users, round(sum(cost_usd), 4) cost,
        round(avg(cost_usd), 5) "perRequest", round(avg(input_tokens + cache_write_tokens + cache_read_tokens)) "inTokens", round(avg(output_tokens)) "outTokens",
        round(count(*)::numeric / nullif(count(distinct (user_id, date_trunc('day', at))), 0), 2) "perUserDay"
      from u group by feature) x), '[]'::jsonb),
    'models', coalesce((select jsonb_agg(jsonb_build_object('k', model, 'n', n, 'cost', cost) order by n desc) from (
      select model, count(*) n, round(sum(cost_usd), 4) cost from u group by model) x), '[]'::jsonb),
    'series', (select jsonb_agg(jsonb_build_object(
        'd', to_char(b, 'YYYY-MM-DD'),
        'cost', coalesce((select round(sum(cost_usd), 4) from u where date_trunc(bucket, u.at at time zone p_tz) = b), 0),
        'coach', coalesce((select round(sum(cost_usd), 4) from u where u.feature = 'coach' and date_trunc(bucket, u.at at time zone p_tz) = b), 0)
      ) order by b) from buckets)
  ) into out;
  return out;
end $$;

revoke execute on function public.analytics_sources(timestamptz, timestamptz, text, boolean) from public, anon, authenticated;
revoke execute on function public.analytics_ai_costs(timestamptz, timestamptz, text, boolean) from public, anon, authenticated;
grant execute on function public.analytics_sources(timestamptz, timestamptz, text, boolean) to service_role;
grant execute on function public.analytics_ai_costs(timestamptz, timestamptz, text, boolean) to service_role;
