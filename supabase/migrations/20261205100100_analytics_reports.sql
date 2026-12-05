-- The numbers behind the admin dashboard. Only the `admin` function (service role) can run these.
-- Every report takes a time window [p_from, p_to), the viewer's time zone for daily buckets, and optional filters:
-- one short link (p_link, '(none)' for visits without one), one platform ('web', 'android'),
-- and whether to include Google Play test purchases (p_sandbox).

/** Paid store transactions (not trials, not refunded), each with its monthly value. */
create or replace function public.paid_periods(p_sandbox boolean)
returns table (user_id uuid, purchased_at timestamptz, expires_at timestamptz, monthly_usd numeric, period_months int, product_id text)
language sql stable security definer set search_path = public as $$
  select b.user_id, b.purchased_at, b.expires_at,
         b.price_usd / greatest(coalesce(b.period_months, 1), 1), coalesce(b.period_months, 1), b.product_id
  from public.billing_events b
  where b.type in ('INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION')
    and coalesce(b.period_type, 'NORMAL') <> 'TRIAL'
    and b.price_usd > 0
    and b.purchased_at is not null and b.expires_at is not null
    and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')
    and not exists (
      select 1 from public.billing_events r
      where r.type = 'CANCELLATION' and r.cancel_reason = 'CUSTOMER_SUPPORT'
        and r.transaction_id is not null and r.transaction_id = b.transaction_id
    )
$$;

/** MRR, paying subscribers (by plan) and people in a free trial at one moment. */
create or replace function public.mrr_at(p_at timestamptz, p_link text, p_sandbox boolean)
returns jsonb
language sql stable security definer set search_path = public as $$
  with paid as (
    select distinct on (p.user_id) p.*
    from public.paid_periods(p_sandbox) p
    left join public.contact_profiles c on c.user_id = p.user_id
    where p.purchased_at <= p_at and p.expires_at > p_at
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
    order by p.user_id, p.purchased_at desc
  ),
  trials as (
    select distinct b.user_id
    from public.billing_events b
    left join public.contact_profiles c on c.user_id = b.user_id
    where b.type = 'INITIAL_PURCHASE' and b.period_type = 'TRIAL'
      and b.purchased_at <= p_at and b.expires_at > p_at
      and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
      and b.user_id not in (select user_id from paid where user_id is not null)
  )
  select jsonb_build_object(
    'mrr', coalesce((select round(sum(monthly_usd), 2) from paid), 0),
    'subscribers', (select count(*) from paid),
    'yearly', (select count(*) from paid where period_months >= 12),
    'monthly', (select count(*) from paid where period_months < 12),
    'trials', (select count(*) from trials)
  )
$$;

/** The headline numbers for one window. */
create or replace function public.analytics_kpis(p_from timestamptz, p_to timestamptz, p_link text, p_platform text, p_sandbox boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  r jsonb;
  start_state jsonb := public.mrr_at(p_from, p_link, p_sandbox);
  end_state jsonb := public.mrr_at(least(p_to, now()), p_link, p_sandbox);
begin
  with
  clicks as (
    select * from public.link_clicks k
    where k.at >= p_from and k.at < p_to and (p_link is null or k.slug = p_link)
  ),
  ev as (
    select * from public.analytics_events e
    where e.at >= p_from and e.at < p_to
      and (p_link is null or coalesce(e.link, '(none)') = p_link)
      and (p_platform is null or e.platform = p_platform)
  ),
  signups as (
    select * from public.contact_profiles c
    where c.created_at >= p_from and c.created_at < p_to
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
      and (p_platform is null or c.platform = p_platform)
  ),
  bill as (
    select b.* from public.billing_events b
    left join public.contact_profiles c on c.user_id = b.user_id
    where b.at >= p_from and b.at < p_to
      and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
  ),
  -- trials that started in the window and have finished, for the trial-to-paid rate
  trial_cohort as (
    select b.user_id, b.purchased_at, b.expires_at,
      exists (
        select 1 from public.billing_events p
        where p.user_id = b.user_id and p.at >= b.purchased_at
          and ((p.type = 'RENEWAL' and p.is_trial_conversion) or (p.type in ('INITIAL_PURCHASE', 'RENEWAL') and coalesce(p.period_type, 'NORMAL') <> 'TRIAL' and p.price_usd > 0))
      ) as converted
    from bill b
    where b.type = 'INITIAL_PURCHASE' and b.period_type = 'TRIAL'
  )
  select jsonb_build_object(
    'clicks', (select count(*) from clicks),
    'uniqueClicks', (select count(distinct coalesce(visitor, id::text)) from clicks),
    'visitors', (select count(distinct anon_id) from ev where name = 'first_open'),
    'activeUsers', (select count(distinct coalesce(user_id::text, anon_id)) from ev where name = 'app_open'),
    'onboardingStarted', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'goal'),
    'signups', (select count(*) from signups),
    'paywallViews', (select count(distinct anon_id) from ev where name = 'paywall_view'),
    'trials', (select count(distinct user_id) from bill where type = 'INITIAL_PURCHASE' and period_type = 'TRIAL'),
    'newPaid', (select count(distinct user_id) from bill where (type = 'RENEWAL' and is_trial_conversion) or (type = 'INITIAL_PURCHASE' and coalesce(period_type, 'NORMAL') <> 'TRIAL' and price_usd > 0)),
    'renewals', (select count(*) from bill where type = 'RENEWAL' and not coalesce(is_trial_conversion, false)),
    'revenue', coalesce((select round(sum(price_usd), 2) from bill where type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and price_usd > 0), 0),
    'refunds', coalesce((select round(sum(abs(price_usd)), 2) from bill where type = 'CANCELLATION' and cancel_reason = 'CUSTOMER_SUPPORT'), 0),
    'proceeds', coalesce((select round(sum(price_usd * coalesce(takehome, 0.85)), 2) from bill where type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and price_usd > 0), 0)
              - coalesce((select round(sum(abs(price_usd) * coalesce(takehome, 0.85)), 2) from bill where type = 'CANCELLATION' and cancel_reason = 'CUSTOMER_SUPPORT'), 0),
    'trialsEnded', (select count(*) from trial_cohort where expires_at <= now()),
    'trialsConverted', (select count(*) from trial_cohort where expires_at <= now() and converted),
    'trialsPending', (select count(*) from trial_cohort where expires_at > now()),
    'trialCancels', (select count(distinct user_id) from bill where type = 'CANCELLATION' and period_type = 'TRIAL' and coalesce(cancel_reason, '') <> 'CUSTOMER_SUPPORT'),
    'paidCancels', (select count(distinct user_id) from bill where type = 'CANCELLATION' and coalesce(period_type, 'NORMAL') <> 'TRIAL' and coalesce(cancel_reason, '') <> 'CUSTOMER_SUPPORT'),
    'churned', (select count(distinct user_id) from bill where type = 'EXPIRATION' and coalesce(period_type, 'NORMAL') <> 'TRIAL'),
    'billingIssues', (select count(distinct user_id) from bill where type = 'BILLING_ISSUE'),
    'surveys', (select count(*) from public.cancellation_surveys s left join public.contact_profiles c on c.user_id = s.user_id
                where s.at >= p_from and s.at < p_to and (p_link is null or coalesce(c.first_link, '(none)') = p_link))
  ) into r;
  return r || jsonb_build_object(
    'mrr', end_state->'mrr', 'subscribers', end_state->'subscribers', 'activeTrials', end_state->'trials',
    'yearlySubs', end_state->'yearly', 'monthlySubs', end_state->'monthly',
    'subscribersAtStart', start_state->'subscribers', 'mrrAtStart', start_state->'mrr'
  );
end $$;

/** Everything the dashboard shows for one window. */
create or replace function public.analytics_report(p_from timestamptz, p_to timestamptz, p_tz text, p_link text, p_platform text, p_sandbox boolean)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  span interval := p_to - p_from;
  day_count int := greatest(1, ceil(extract(epoch from (p_to - p_from)) / 86400)::int);
  bucket text := case when day_count > 120 then 'week' else 'day' end;
  out jsonb;
begin
  with
  ev as (
    select * from public.analytics_events e
    where e.at >= p_from and e.at < p_to
      and (p_link is null or coalesce(e.link, '(none)') = p_link)
      and (p_platform is null or e.platform = p_platform)
  ),
  clicks as (
    select * from public.link_clicks k where k.at >= p_from and k.at < p_to and (p_link is null or k.slug = p_link)
  ),
  signups as (
    select c.*, s.status as sub_status, s.period_months
    from public.contact_profiles c
    left join public.subscriber_state s on s.user_id = c.user_id
    where c.created_at >= p_from and c.created_at < p_to
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
      and (p_platform is null or c.platform = p_platform)
  ),
  bill as (
    select b.*, c.first_link from public.billing_events b
    left join public.contact_profiles c on c.user_id = b.user_id
    where b.at >= p_from and b.at < p_to
      and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
  ),
  -- everyone who ever started a trial or paid, for "did this sign-up convert"
  ever as (
    select user_id,
      bool_or(type = 'INITIAL_PURCHASE') as trial_or_paid,
      bool_or((type = 'RENEWAL' and is_trial_conversion) or (type in ('INITIAL_PURCHASE', 'RENEWAL') and coalesce(period_type, 'NORMAL') <> 'TRIAL' and price_usd > 0)) as paid
    from public.billing_events
    where user_id is not null and (p_sandbox or coalesce(environment, 'PRODUCTION') <> 'SANDBOX')
    group by user_id
  ),
  buckets as (
    select g as b from generate_series(date_trunc(bucket, p_from at time zone p_tz), date_trunc(bucket, (p_to - interval '1 second') at time zone p_tz), ('1 ' || bucket)::interval) g
  ),
  surveys as (
    select s.*, c.first_link, st.period_months, st.first_paid_at, st.trial_started_at
    from public.cancellation_surveys s
    left join public.contact_profiles c on c.user_id = s.user_id
    left join public.subscriber_state st on st.user_id = s.user_id
    where s.at >= p_from and s.at < p_to and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
  )
  select jsonb_build_object(
    'bucket', bucket,
    'kpis', public.analytics_kpis(p_from, p_to, p_link, p_platform, p_sandbox),
    'previous', public.analytics_kpis(p_from - span, p_from, p_link, p_platform, p_sandbox),

    -- the funnel, counted as people (installs) who reached each step in the window
    'funnel', jsonb_build_array(
      jsonb_build_object('id', 'click', 'label', 'Link clicks', 'n', (select count(distinct coalesce(visitor, id::text)) from clicks)),
      jsonb_build_object('id', 'visit', 'label', 'Opened Gramwell', 'n', (select count(distinct anon_id) from ev where name = 'first_open')),
      jsonb_build_object('id', 'start', 'label', 'Started the quiz', 'n', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'goal')),
      jsonb_build_object('id', 'plan', 'label', 'Saw their plan', 'n', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'plan')),
      jsonb_build_object('id', 'signup', 'label', 'Created an account', 'n', (select count(*) from signups)),
      jsonb_build_object('id', 'paywall', 'label', 'Saw the paywall', 'n', (select count(distinct anon_id) from ev where name = 'paywall_view')),
      jsonb_build_object('id', 'trial', 'label', 'Started a trial', 'n', (select count(distinct user_id) from bill where type = 'INITIAL_PURCHASE')),
      jsonb_build_object('id', 'paid', 'label', 'Became paying', 'n', (select count(distinct user_id) from bill where (type = 'RENEWAL' and is_trial_conversion) or (type = 'INITIAL_PURCHASE' and coalesce(period_type, 'NORMAL') <> 'TRIAL' and price_usd > 0)))
    ),

    -- every onboarding screen, to see exactly where people drop
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object('step', step, 'n', n) order by idx)
      from (
        select props->>'step' as step, min((props->>'index')::int) as idx, count(distinct anon_id) as n
        from ev where name = 'onboarding_step' and props ? 'step'
        group by 1
      ) s
    ), '[]'::jsonb),

    -- paywall behaviour
    'paywall', jsonb_build_object(
      'views', (select count(distinct anon_id) from ev where name = 'paywall_view'),
      'chooseYearly', (select count(distinct anon_id) from ev where name = 'plan_select' and props->>'plan' = 'annual'),
      'chooseMonthly', (select count(distinct anon_id) from ev where name = 'plan_select' and props->>'plan' = 'monthly'),
      'purchaseStart', (select count(distinct anon_id) from ev where name = 'purchase_start'),
      'purchaseDone', (select count(distinct anon_id) from ev where name = 'purchase_success'),
      'purchaseCancelled', (select count(distinct anon_id) from ev where name = 'purchase_cancel'),
      'purchaseFailed', (select count(distinct anon_id) from ev where name = 'purchase_error'),
      'toPlay', (select count(distinct anon_id) from ev where name = 'play_redirect'),
      'startedYearly', (select count(distinct user_id) from bill where type = 'INITIAL_PURCHASE' and coalesce(period_months, 1) >= 12),
      'startedMonthly', (select count(distinct user_id) from bill where type = 'INITIAL_PURCHASE' and coalesce(period_months, 1) < 12)
    ),

    -- one row per day (or week) for the trend charts
    'series', (
      select jsonb_agg(jsonb_build_object(
        'd', to_char(b, 'YYYY-MM-DD'),
        'clicks', (select count(*) from clicks k where date_trunc(bucket, k.at at time zone p_tz) = b),
        'uniqueClicks', (select count(distinct coalesce(visitor, id::text)) from clicks k where date_trunc(bucket, k.at at time zone p_tz) = b),
        'visitors', (select count(distinct anon_id) from ev e where e.name = 'first_open' and date_trunc(bucket, e.at at time zone p_tz) = b),
        'signups', (select count(*) from signups s where date_trunc(bucket, s.created_at at time zone p_tz) = b),
        'trials', (select count(distinct user_id) from bill x where x.type = 'INITIAL_PURCHASE' and x.period_type = 'TRIAL' and date_trunc(bucket, x.at at time zone p_tz) = b),
        'paid', (select count(distinct user_id) from bill x where ((x.type = 'RENEWAL' and x.is_trial_conversion) or (x.type = 'INITIAL_PURCHASE' and coalesce(x.period_type, 'NORMAL') <> 'TRIAL' and x.price_usd > 0)) and date_trunc(bucket, x.at at time zone p_tz) = b),
        'revenue', coalesce((select round(sum(price_usd), 2) from bill x where x.type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and x.price_usd > 0 and date_trunc(bucket, x.at at time zone p_tz) = b), 0),
        'churned', (select count(distinct user_id) from bill x where x.type = 'EXPIRATION' and coalesce(x.period_type, 'NORMAL') <> 'TRIAL' and date_trunc(bucket, x.at at time zone p_tz) = b),
        'mrr', (public.mrr_at(least(((b + ('1 ' || bucket)::interval) at time zone p_tz), now()), p_link, p_sandbox))->'mrr',
        'subscribers', (public.mrr_at(least(((b + ('1 ' || bucket)::interval) at time zone p_tz), now()), p_link, p_sandbox))->'subscribers'
      ) order by b)
      from buckets
    ),

    -- every short link, with what it led to in the window (not affected by the link filter)
    'links', coalesce((
      select jsonb_agg(row_to_json(l)::jsonb order by l.clicks desc, l.created_at desc)
      from (
        select sl.slug, sl.label, sl.channel, sl.campaign, sl.destination, sl.archived, sl.created_at,
          (select count(*) from public.link_clicks k where k.slug = sl.slug and k.at >= p_from and k.at < p_to) as clicks,
          (select count(distinct coalesce(visitor, id::text)) from public.link_clicks k where k.slug = sl.slug and k.at >= p_from and k.at < p_to) as "uniqueClicks",
          (select count(*) from public.link_clicks k where k.slug = sl.slug) as "allTimeClicks",
          (select count(distinct anon_id) from public.analytics_events e where e.link = sl.slug and e.name = 'first_open' and e.at >= p_from and e.at < p_to) as visitors,
          (select count(*) from public.contact_profiles c where c.first_link = sl.slug and c.created_at >= p_from and c.created_at < p_to) as signups,
          (select count(distinct b.user_id) from public.billing_events b join public.contact_profiles c on c.user_id = b.user_id
             where c.first_link = sl.slug and b.type = 'INITIAL_PURCHASE' and b.at >= p_from and b.at < p_to and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')) as trials,
          (select count(distinct b.user_id) from public.billing_events b join public.contact_profiles c on c.user_id = b.user_id
             where c.first_link = sl.slug and ((b.type = 'RENEWAL' and b.is_trial_conversion) or (b.type = 'INITIAL_PURCHASE' and coalesce(b.period_type, 'NORMAL') <> 'TRIAL' and b.price_usd > 0))
               and b.at >= p_from and b.at < p_to and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')) as paid,
          coalesce((select round(sum(b.price_usd), 2) from public.billing_events b join public.contact_profiles c on c.user_id = b.user_id
             where c.first_link = sl.slug and b.type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and b.price_usd > 0
               and b.at >= p_from and b.at < p_to and (p_sandbox or coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX')), 0) as revenue,
          (select coalesce(round(sum(p.monthly_usd), 2), 0) from (
             select distinct on (pp.user_id) pp.monthly_usd from public.paid_periods(p_sandbox) pp join public.contact_profiles c on c.user_id = pp.user_id
             where c.first_link = sl.slug and pp.purchased_at <= now() and pp.expires_at > now() order by pp.user_id, pp.purchased_at desc) p) as mrr
        from public.short_links sl
      ) l
    ), '[]'::jsonb),

    -- visits and sign-ups that didn't come through a short link (typed in, shared, organic search)
    'direct', jsonb_build_object(
      'visitors', (select count(distinct anon_id) from public.analytics_events e where e.link is null and e.name = 'first_open' and e.at >= p_from and e.at < p_to),
      'signups', (select count(*) from public.contact_profiles c where c.first_link is null and c.created_at >= p_from and c.created_at < p_to)
    ),

    -- where clicks came from
    'clickDevices', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(device, 'other') k, count(*) n from clicks group by 1) x), '[]'::jsonb),
    'clickApps', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(in_app, 'browser') k, count(*) n from clicks group by 1) x), '[]'::jsonb),
    'clickCountries', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(country, '??') k, count(*) n from clicks group by 1 order by 2 desc limit 12) x), '[]'::jsonb),
    'platforms', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(platform, 'unknown') k, count(distinct anon_id) n from ev where name = 'first_open' group by 1) x), '[]'::jsonb),
    'utm', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (
      select concat_ws(' / ', utm_source, utm_medium, utm_campaign) k, count(distinct anon_id) n from ev where name = 'first_open' and utm_source is not null group by 1 order by 2 desc limit 12) x), '[]'::jsonb),

    -- quiz answers of new accounts, and how each converts
    'answers', jsonb_build_object(
      'goal', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
        select s.answers->>'goal' k, count(*) n, count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid
        from signups s left join ever e on e.user_id = s.user_id where s.answers ? 'goal' group by 1) x), '[]'::jsonb),
      'diet', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
        select s.answers->>'diet' k, count(*) n, count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid
        from signups s left join ever e on e.user_id = s.user_id where s.answers ? 'diet' group by 1) x), '[]'::jsonb),
      'activity', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
        select s.answers->>'activity' k, count(*) n, count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid
        from signups s left join ever e on e.user_id = s.user_id where s.answers ? 'activity' group by 1) x), '[]'::jsonb),
      'struggles', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
        select v k, count(*) n, count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid
        from signups s cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s.answers->'struggles') = 'array' then s.answers->'struggles' else '[]'::jsonb end) v
        left join ever e on e.user_id = s.user_id group by 1) x), '[]'::jsonb),
      'wins', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
        select v k, count(*) n, count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid
        from signups s cross join lateral jsonb_array_elements_text(case when jsonb_typeof(s.answers->'wins') = 'array' then s.answers->'wins' else '[]'::jsonb end) v
        left join ever e on e.user_id = s.user_id group by 1) x), '[]'::jsonb)
    ),

    -- weekly sign-up cohorts: how many went on to a trial, to paying, and are still paying
    'cohorts', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.week) from (
      select to_char(date_trunc('week', s.created_at at time zone p_tz), 'YYYY-MM-DD') week, count(*) signups,
        count(*) filter (where e.trial_or_paid) trials, count(*) filter (where e.paid) paid,
        count(*) filter (where s.sub_status in ('active', 'cancelled', 'billing-issue') and e.paid) active
      from signups s left join ever e on e.user_id = s.user_id group by 1) x), '[]'::jsonb),

    -- why people leave
    'reasons', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.n desc) from (
      select reason k, count(*) n, count(*) filter (where not cancelled) saved,
        count(*) filter (where coalesce(period_months, 1) >= 12) yearly, count(*) filter (where coalesce(period_months, 1) < 12) monthly
      from surveys group by 1) x), '[]'::jsonb),
    'storeReasons', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (
      select coalesce(cancel_reason, 'UNKNOWN') k, count(*) n from bill where type = 'CANCELLATION' group by 1) x), '[]'::jsonb),
    'cancelTiming', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by ord) from (
      select case when b.period_type = 'TRIAL' then 'During the trial'
                  when st.first_paid_at is null or b.at - st.first_paid_at < interval '31 days' then 'First month paid'
                  when b.at - st.first_paid_at < interval '92 days' then 'Months 2 to 3'
                  when b.at - st.first_paid_at < interval '366 days' then 'Months 4 to 12'
                  else 'After a year' end k,
             min(case when b.period_type = 'TRIAL' then 0 when st.first_paid_at is null or b.at - st.first_paid_at < interval '31 days' then 1
                      when b.at - st.first_paid_at < interval '92 days' then 2 when b.at - st.first_paid_at < interval '366 days' then 3 else 4 end) ord,
             count(*) n
      from bill b left join public.subscriber_state st on st.user_id = b.user_id
      where b.type = 'CANCELLATION' and coalesce(b.cancel_reason, '') <> 'CUSTOMER_SUPPORT' group by 1) x), '[]'::jsonb),
    'surveyList', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.at desc) from (
      select s.at, s.reason, s.details, s.comeback, s.source, s.cancelled, s.first_link link,
        case when s.period_months >= 12 then 'Yearly' when s.period_months is not null then 'Monthly' end plan,
        case when s.trial_started_at is not null then extract(day from s.at - s.trial_started_at)::int end days
      from surveys s order by s.at desc limit 200) x), '[]'::jsonb),

    -- newest accounts
    'recent', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc) from (
      select s.created_at, s.email, s.first_name, s.first_link link, s.platform, s.answers->>'goal' goal, s.answers->>'diet' diet,
        coalesce(s.sub_status, s.subscription_status) status, case when s.period_months >= 12 then 'Yearly' when s.period_months is not null then 'Monthly' end plan,
        s.marketing_consent
      from signups s order by s.created_at desc limit 100) x), '[]'::jsonb)
  ) into out;
  return out;
end $$;

/** One short link in detail. */
create or replace function public.analytics_link(p_slug text, p_from timestamptz, p_to timestamptz, p_tz text)
returns jsonb
language sql stable security definer set search_path = public as $$
  with clicks as (select * from public.link_clicks where slug = p_slug and at >= p_from and at < p_to)
  select jsonb_build_object(
    'link', (select row_to_json(sl)::jsonb from public.short_links sl where sl.slug = p_slug),
    'series', coalesce((select jsonb_agg(jsonb_build_object('d', to_char(d, 'YYYY-MM-DD'), 'clicks', n, 'uniqueClicks', u) order by d) from (
      select g d,
        (select count(*) from clicks k where date_trunc('day', k.at at time zone p_tz) = g) n,
        (select count(distinct coalesce(visitor, id::text)) from clicks k where date_trunc('day', k.at at time zone p_tz) = g) u
      from generate_series(date_trunc('day', p_from at time zone p_tz), date_trunc('day', (p_to - interval '1 second') at time zone p_tz), interval '1 day') g) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('k', h, 'n', n) order by h) from (
      select extract(hour from at at time zone p_tz)::int h, count(*) n from clicks group by 1) x), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(device, 'other') k, count(*) n from clicks group by 1) x), '[]'::jsonb),
    'apps', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(in_app, 'browser') k, count(*) n from clicks group by 1) x), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(country, '??') k, count(*) n from clicks group by 1 order by 2 desc limit 15) x), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(referrer, 'none') k, count(*) n from clicks group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  )
$$;

/** One person's whole story: sign-up, answers, subscription, billing and app events. */
create or replace function public.analytics_person(p_email text)
returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (select * from public.contact_profiles where lower(email) = lower(trim(p_email)) limit 1)
  select case when not exists (select 1 from p) then null else jsonb_build_object(
    'profile', (select jsonb_build_object('email', email, 'firstName', first_name, 'createdAt', created_at, 'platform', platform, 'link', first_link,
                 'utm', concat_ws(' / ', utm_source, utm_medium, utm_campaign), 'goal', answers->'goal', 'diet', answers->'diet',
                 'struggles', answers->'struggles', 'wins', answers->'wins', 'marketingConsent', marketing_consent, 'status', subscription_status) from p),
    'subscription', (select row_to_json(s)::jsonb - 'user_id' from public.subscriber_state s where s.user_id = (select user_id from p)),
    'billing', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'type', type, 'product', product_id, 'period', period_type, 'price', price_usd,
                 'reason', coalesce(cancel_reason, expiration_reason), 'environment', environment) order by at desc)
               from public.billing_events where user_id = (select user_id from p)), '[]'::jsonb),
    'surveys', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'reason', reason, 'details', details, 'comeback', comeback, 'cancelled', cancelled) order by at desc)
               from public.cancellation_surveys where user_id = (select user_id from p)), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'name', name, 'props', props, 'platform', platform) order by at desc) from (
               select * from public.analytics_events e
               where e.user_id = (select user_id from p) or e.anon_id = (select anon_id from p)
               order by at desc limit 300) e), '[]'::jsonb)
  ) end
$$;

revoke execute on function public.paid_periods(boolean) from public, anon, authenticated;
revoke execute on function public.mrr_at(timestamptz, text, boolean) from public, anon, authenticated;
revoke execute on function public.analytics_kpis(timestamptz, timestamptz, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.analytics_report(timestamptz, timestamptz, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.analytics_link(text, timestamptz, timestamptz, text) from public, anon, authenticated;
revoke execute on function public.analytics_person(text) from public, anon, authenticated;
grant execute on function public.paid_periods(boolean), public.mrr_at(timestamptz, text, boolean),
  public.analytics_kpis(timestamptz, timestamptz, text, text, boolean),
  public.analytics_report(timestamptz, timestamptz, text, text, text, boolean),
  public.analytics_link(text, timestamptz, timestamptz, text), public.analytics_person(text) to service_role;
