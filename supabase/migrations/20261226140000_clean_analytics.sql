-- Numbers we can act on. The dashboard and the stats API now leave out:
-- * our own accounts (free Pro, test purchases, @gramwell.app addresses, or marked by hand on the People tab)
--   and every visit from a device that signed in to one of them;
-- * link clicks from preview bots and crawlers. Before this, their kind was saved as 'other' (no known phone or
--   computer), so those are left out too.
-- App events also record the kind of device and the in-app browser (Instagram, Facebook...), so the funnel can be
-- split by iPhone, Android and desktop. Nothing is deleted: the raw tables keep everything.

/* ---------- Who is one of us ---------- */

-- null = decided by the rules in is_internal, true/false = set by hand in the dashboard
alter table public.contact_profiles add column if not exists internal boolean;

create or replace function public.is_internal(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.internal from public.contact_profiles c where c.user_id = uid),
    exists (select 1 from public.subscriptions s where s.user_id = uid and s.source = 'comp')
      or exists (select 1 from public.billing_events b where b.user_id = uid and b.environment = 'SANDBOX')
      or exists (select 1 from public.contact_profiles c where c.user_id = uid and c.email ilike '%@gramwell.app'),
    false)
$$;

/* ---------- Device on every app event ---------- */

-- 'ios', 'android', 'desktop' or 'other'; and 'instagram', 'facebook', 'tiktok', 'threads' or null for a normal browser
alter table public.analytics_events add column if not exists device text;
alter table public.analytics_events add column if not exists in_app text;

/* ---------- What the reports count ---------- */

create or replace view public.real_profiles with (security_invoker = true) as
  select c.* from public.contact_profiles c where not public.is_internal(c.user_id);

create or replace view public.real_events with (security_invoker = true) as
  with ours as materialized (
    select c.user_id, c.anon_id from public.contact_profiles c where public.is_internal(c.user_id)
  ),
  our_installs as materialized (
    select anon_id from ours where anon_id is not null
    union
    select e.anon_id from public.analytics_events e join ours o on o.user_id = e.user_id
  )
  select e.* from public.analytics_events e
  where not exists (select 1 from our_installs i where i.anon_id = e.anon_id);

create or replace view public.real_clicks with (security_invoker = true) as
  select k.* from public.link_clicks k where coalesce(k.device, 'other') not in ('bot', 'other');

create or replace view public.real_surveys with (security_invoker = true) as
  select s.* from public.cancellation_surveys s where s.user_id is null or not public.is_internal(s.user_id);

revoke all on public.real_profiles, public.real_events, public.real_clicks, public.real_surveys from anon, authenticated;
grant select on public.real_profiles, public.real_events, public.real_clicks, public.real_surveys to service_role;
revoke execute on function public.is_internal(uuid) from public, anon, authenticated;
grant execute on function public.is_internal(uuid) to service_role;

/* ---------- Spot preview bots as they come in ---------- */

create or replace function public.record_link_click(p_slug text, p_ip text, p_ua text, p_country text, p_referrer text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  l public.short_links;
  ua text := lower(coalesce(p_ua, ''));
  v_device text;
  v_in_app text;
  v_id bigint;
begin
  select * into l from public.short_links where slug = lower(p_slug) and not archived;
  if not found then return null; end if;
  v_device := case
    -- Instagram, Facebook and others fetch every link to draw its preview, and search engines crawl them.
    when ua = '' or ua ~ '(facebookexternalhit|facebookcatalog|meta-external|facebot|instagrambot|twitterbot|slackbot|discordbot|telegrambot|linkedinbot|pinterestbot|whatsapp/|googlebot|google-inspectiontool|bingbot|applebot|bytespider|gptbot|claudebot|headlesschrome|crawler|spider|curl/|python-|node-fetch|okhttp|go-http-client)' then 'bot'
    when ua ~ '(iphone|ipad|ipod)' then 'ios'
    when ua ~ 'android' then 'android'
    when ua ~ '(windows|macintosh|x11|cros)' then 'desktop'
    else 'other' end;
  v_in_app := case
    when ua ~ 'instagram' then 'instagram'
    when ua ~ 'barcelona' then 'threads'
    when ua ~ '(fban|fbav|fb_iab)' then 'facebook'
    when ua ~ '(musical_ly|bytedancewebview|tiktok)' then 'tiktok'
    else null end;
  insert into public.link_clicks (slug, visitor, country, device, in_app, referrer)
  values (
    l.slug,
    case when coalesce(p_ip, '') = '' then null else left(encode(digest(p_ip || '|' || ua || '|' || current_date::text || '|' || (select salt from public.analytics_secret), 'sha256'), 'hex'), 32) end,
    nullif(upper(left(coalesce(p_country, ''), 2)), ''),
    v_device,
    v_in_app,
    nullif(left(substring(coalesce(p_referrer, '') from '^https?://([^/:?#]+)'), 100), '')
  )
  returning id into v_id;
  return jsonb_build_object('destination', l.destination, 'slug', l.slug, 'click', v_id);
end $$;

/* ---------- The reports, on the views above ---------- */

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
    select * from public.real_clicks k
    where k.at >= p_from and k.at < p_to and (p_link is null or k.slug = p_link)
  ),
  ev as (
    select * from public.real_events e
    where e.at >= p_from and e.at < p_to
      and (p_link is null or coalesce(e.link, '(none)') = p_link)
      and (p_platform is null or e.platform = p_platform)
  ),
  signups as (
    select * from public.real_profiles c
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
    'onboardingStarted', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'diet'),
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
    'surveys', (select count(*) from public.real_surveys s left join public.contact_profiles c on c.user_id = s.user_id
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
    select * from public.real_events e
    where e.at >= p_from and e.at < p_to
      and (p_link is null or coalesce(e.link, '(none)') = p_link)
      and (p_platform is null or e.platform = p_platform)
  ),
  clicks as (
    select * from public.real_clicks k where k.at >= p_from and k.at < p_to and (p_link is null or k.slug = p_link)
  ),
  signups as (
    select c.*, s.status as sub_status, s.period_months
    from public.real_profiles c
    left join public.subscriber_state s on s.user_id = c.user_id
    where c.created_at >= p_from and c.created_at < p_to
      and (p_link is null or coalesce(c.first_link, '(none)') = p_link)
      and (p_platform is null or c.platform = p_platform)
  ),
  -- sign-ups including our own accounts, for the People tab
  everyone as (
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
    from public.real_surveys s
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
      jsonb_build_object('id', 'start', 'label', 'Answered the first question', 'n', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'diet')),
      jsonb_build_object('id', 'plan', 'label', 'Saw their plan', 'n', (select count(distinct anon_id) from ev where name = 'onboarding_step' and props->>'step' = 'plan')),
      jsonb_build_object('id', 'signup', 'label', 'Created an account', 'n', (select count(*) from signups)),
      jsonb_build_object('id', 'paywall', 'label', 'Saw the paywall', 'n', (select count(distinct anon_id) from ev where name = 'paywall_view')),
      jsonb_build_object('id', 'trial', 'label', 'Started a trial', 'n', (select count(distinct user_id) from bill where type = 'INITIAL_PURCHASE')),
      jsonb_build_object('id', 'paid', 'label', 'Became paying', 'n', (select count(distinct user_id) from bill where (type = 'RENEWAL' and is_trial_conversion) or (type = 'INITIAL_PURCHASE' and coalesce(period_type, 'NORMAL') <> 'TRIAL' and price_usd > 0)))
    ),

    -- every onboarding screen, to see exactly where people drop. The goal question is on the first screen now;
    -- older versions showed it on its own right after a welcome screen, so that extra screen is left out.
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object('step', step, 'n', n) order by idx)
      from (
        select props->>'step' as step, min((props->>'index')::int) as idx, count(distinct anon_id) as n
        from ev where name = 'onboarding_step' and props ? 'step' and props->>'step' <> 'goal'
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
          (select count(*) from public.real_clicks k where k.slug = sl.slug and k.at >= p_from and k.at < p_to) as clicks,
          (select count(distinct coalesce(visitor, id::text)) from public.real_clicks k where k.slug = sl.slug and k.at >= p_from and k.at < p_to) as "uniqueClicks",
          (select count(*) from public.real_clicks k where k.slug = sl.slug) as "allTimeClicks",
          (select count(distinct anon_id) from public.real_events e where e.link = sl.slug and e.name = 'first_open' and e.at >= p_from and e.at < p_to) as visitors,
          (select count(*) from public.real_profiles c where c.first_link = sl.slug and c.created_at >= p_from and c.created_at < p_to) as signups,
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
      'visitors', (select count(distinct anon_id) from public.real_events e where e.link is null and e.name = 'first_open' and e.at >= p_from and e.at < p_to),
      'signups', (select count(*) from public.real_profiles c where c.first_link is null and c.created_at >= p_from and c.created_at < p_to)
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
        s.marketing_consent, public.is_internal(s.user_id) internal
      from everyone s order by s.created_at desc limit 100) x), '[]'::jsonb),

    -- the same funnel per kind of device (recorded from Dec 2026), to see where iPhone, Android and in-app browsers drop
    'devices', coalesce((select jsonb_agg(row_to_json(x)::jsonb order by x.opened desc) from (
      select case when platform = 'android' then 'android-app' else device end k, in_app "inApp",
        count(distinct anon_id) filter (where name = 'onboarding_step' and props->>'step' in ('welcome', 'goal')) opened,
        count(distinct anon_id) filter (where name = 'onboarding_step' and props->>'step' = 'diet') started,
        count(distinct anon_id) filter (where name = 'onboarding_step' and props->>'step' = 'plan') plan,
        count(distinct anon_id) filter (where name = 'sign_up') signups,
        count(distinct anon_id) filter (where name = 'paywall_view') paywall,
        count(distinct anon_id) filter (where name in ('play_redirect', 'purchase_start')) tapped
      from ev where device is not null group by 1, 2) x where x.opened > 0), '[]'::jsonb),

    -- what the numbers above leave out
    'ignored', jsonb_build_object(
      'clicks', (select count(*) from public.link_clicks k where k.at >= p_from and k.at < p_to and (p_link is null or k.slug = p_link) and k.device in ('bot', 'other')),
      'accounts', (select count(*) from everyone c where public.is_internal(c.user_id))
    )
  ) into out;
  return out;
end $$;

/** One short link in detail. */
create or replace function public.analytics_link(p_slug text, p_from timestamptz, p_to timestamptz, p_tz text)
returns jsonb
language sql stable security definer set search_path = public as $$
  with clicks as (select * from public.real_clicks where slug = p_slug and at >= p_from and at < p_to)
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
                 'struggles', answers->'struggles', 'wins', answers->'wins', 'marketingConsent', marketing_consent, 'status', subscription_status, 'internal', public.is_internal(user_id)) from p),
    'subscription', (select row_to_json(s)::jsonb - 'user_id' from public.subscriber_state s where s.user_id = (select user_id from p)),
    'billing', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'type', type, 'product', product_id, 'period', period_type, 'price', price_usd,
                 'reason', coalesce(cancel_reason, expiration_reason), 'environment', environment) order by at desc)
               from public.billing_events where user_id = (select user_id from p)), '[]'::jsonb),
    'surveys', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'reason', reason, 'details', details, 'comeback', comeback, 'cancelled', cancelled) order by at desc)
               from public.cancellation_surveys where user_id = (select user_id from p)), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'name', name, 'props', props, 'platform', platform, 'device', device, 'inApp', in_app) order by at desc) from (
               select * from public.analytics_events e
               where e.user_id = (select user_id from p) or e.anon_id = (select anon_id from p)
               order by at desc limit 300) e), '[]'::jsonb)
  ) end
$$;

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
    from public.real_profiles c
    left join ever e on e.user_id = c.user_id
    where c.created_at >= p_from and c.created_at < p_to
      and (p_platform is null or c.platform = p_platform)
  ),
  answered as (
    select props->>'source' as k, count(distinct anon_id) as n
    from public.real_events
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

create or replace function public.stats_export(p_from date, p_to date, p_tz text, p_link text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t_from timestamptz := p_from::timestamp at time zone p_tz;
  t_to timestamptz := (p_to + 1)::timestamp at time zone p_tz; -- p_to is the last day, included
  out jsonb;
begin
  with
  bill as (
    select b.*, coalesce(c.first_link, '(none)') link
    from public.billing_events b
    left join public.contact_profiles c on c.user_id = b.user_id
    where b.at >= t_from and b.at < t_to
      and coalesce(b.environment, 'PRODUCTION') <> 'SANDBOX'
  ),
  -- One row per thing that happened: (day, link, what, how many / how much)
  facts as (
    select (k.at at time zone p_tz)::date d, k.slug link, 'clicks' m, 1::numeric v, coalesce(k.visitor, k.id::text) who
      from public.real_clicks k where k.at >= t_from and k.at < t_to
    union all
    select (e.at at time zone p_tz)::date, coalesce(e.link, '(none)'), 'visitors', 1, e.anon_id
      from public.real_events e where e.at >= t_from and e.at < t_to and e.name = 'first_open'
    union all
    select (c.created_at at time zone p_tz)::date, coalesce(c.first_link, '(none)'), 'signups', 1, c.user_id::text
      from public.real_profiles c where c.created_at >= t_from and c.created_at < t_to
    union all
    select (b.at at time zone p_tz)::date, b.link, 'trials', 1, b.user_id::text
      from bill b where b.type = 'INITIAL_PURCHASE' and b.period_type = 'TRIAL'
    union all
    select (b.at at time zone p_tz)::date, b.link, 'newPaid', 1, b.user_id::text
      from bill b where (b.type = 'RENEWAL' and b.is_trial_conversion)
        or (b.type = 'INITIAL_PURCHASE' and coalesce(b.period_type, 'NORMAL') <> 'TRIAL' and b.price_usd > 0)
    union all
    select (b.at at time zone p_tz)::date, b.link, 'trialCancels', 1, b.user_id::text
      from bill b where b.type = 'CANCELLATION' and b.period_type = 'TRIAL' and coalesce(b.cancel_reason, '') <> 'CUSTOMER_SUPPORT'
    union all
    select (b.at at time zone p_tz)::date, b.link, 'paidCancels', 1, b.user_id::text
      from bill b where b.type = 'CANCELLATION' and coalesce(b.period_type, 'NORMAL') <> 'TRIAL' and coalesce(b.cancel_reason, '') <> 'CUSTOMER_SUPPORT'
    union all
    select (b.at at time zone p_tz)::date, b.link, 'revenue', b.price_usd, null
      from bill b where b.type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and b.price_usd > 0
    union all
    select (b.at at time zone p_tz)::date, b.link, 'revenue', -abs(b.price_usd), null
      from bill b where b.type = 'CANCELLATION' and b.cancel_reason = 'CUSTOMER_SUPPORT' and b.price_usd is not null
    union all
    select (b.at at time zone p_tz)::date, b.link, 'proceeds', b.price_usd * coalesce(b.takehome, 0.85), null
      from bill b where b.type in ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'PRODUCT_CHANGE') and b.price_usd > 0
    union all
    select (b.at at time zone p_tz)::date, b.link, 'proceeds', -abs(b.price_usd) * coalesce(b.takehome, 0.85), null
      from bill b where b.type = 'CANCELLATION' and b.cancel_reason = 'CUSTOMER_SUPPORT' and b.price_usd is not null
  ),
  f as (select * from facts where p_link is null or link = p_link),
  -- Counts are people (distinct), except clicks, which are every tap; uniqueClicks = different people that day.
  day_rows as (
    select d, link,
      count(*) filter (where m = 'clicks') clicks,
      count(distinct who) filter (where m = 'clicks') unique_clicks,
      count(distinct who) filter (where m = 'visitors') visitors,
      count(distinct who) filter (where m = 'signups') signups,
      count(distinct who) filter (where m = 'trials') trials,
      count(distinct who) filter (where m = 'newPaid') new_paid,
      count(distinct who) filter (where m = 'trialCancels') trial_cancels,
      count(distinct who) filter (where m = 'paidCancels') paid_cancels,
      round(coalesce(sum(v) filter (where m = 'revenue'), 0), 2) revenue,
      round(coalesce(sum(v) filter (where m = 'proceeds'), 0), 2) proceeds
    from f group by d, link
  ),
  link_rows as (
    select link,
      count(*) filter (where m = 'clicks') clicks,
      count(distinct who) filter (where m = 'visitors') visitors,
      count(distinct who) filter (where m = 'signups') signups,
      count(distinct who) filter (where m = 'trials') trials,
      count(distinct who) filter (where m = 'newPaid') new_paid,
      count(distinct who) filter (where m = 'trialCancels') trial_cancels,
      count(distinct who) filter (where m = 'paidCancels') paid_cancels,
      round(coalesce(sum(v) filter (where m = 'revenue'), 0), 2) revenue,
      round(coalesce(sum(v) filter (where m = 'proceeds'), 0), 2) proceeds
    from f group by link
  ),
  -- Trials started in the range: how many have finished, and how many of those became paying.
  cohort as (
    select b.link, b.user_id, b.expires_at,
      exists (
        select 1 from public.billing_events p
        where p.user_id = b.user_id and p.at >= b.purchased_at
          and ((p.type = 'RENEWAL' and p.is_trial_conversion)
            or (p.type in ('INITIAL_PURCHASE', 'RENEWAL') and coalesce(p.period_type, 'NORMAL') <> 'TRIAL' and p.price_usd > 0))
      ) converted
    from bill b
    where b.type = 'INITIAL_PURCHASE' and b.period_type = 'TRIAL' and b.user_id is not null
      and (p_link is null or b.link = p_link)
  ),
  cohort_rows as (
    select link,
      count(distinct user_id) filter (where expires_at > now()) in_trial,
      count(distinct user_id) filter (where expires_at <= now()) ended,
      count(distinct user_id) filter (where expires_at <= now() and converted) converted
    from cohort group by link
  ),
  all_links as (
    select link from link_rows union select link from cohort_rows
    union select slug from public.short_links where (p_link is null or slug = p_link) and not archived
  )
  select jsonb_build_object(
    'links', coalesce((select jsonb_agg(jsonb_build_object(
        'link', a.link,
        'url', case when sl.slug is null then null else 'https://gramwell.app/go/' || sl.slug end,
        'label', sl.label,
        'channel', sl.channel,
        'campaign', sl.campaign,
        'destination', sl.destination,
        'archived', sl.archived,
        'createdAt', sl.created_at,
        'totals', jsonb_build_object(
          'clicks', coalesce(l.clicks, 0),
          'visitors', coalesce(l.visitors, 0),
          'signups', coalesce(l.signups, 0),
          'trials', coalesce(l.trials, 0),
          'newPaid', coalesce(l.new_paid, 0),
          'trialCancels', coalesce(l.trial_cancels, 0),
          'paidCancels', coalesce(l.paid_cancels, 0),
          'revenueUsd', coalesce(l.revenue, 0),
          'proceedsUsd', coalesce(l.proceeds, 0),
          'trialsStillRunning', coalesce(c.in_trial, 0),
          'trialsEnded', coalesce(c.ended, 0),
          'trialsConverted', coalesce(c.converted, 0),
          'trialToPaidRate', case when coalesce(c.ended, 0) = 0 then null else round(c.converted::numeric / c.ended, 4) end
        )
      ) order by coalesce(l.trials, 0) desc, coalesce(l.clicks, 0) desc, a.link)
      from all_links a
      left join public.short_links sl on sl.slug = a.link
      left join link_rows l on l.link = a.link
      left join cohort_rows c on c.link = a.link), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object(
        'date', to_char(d, 'YYYY-MM-DD'), 'link', link,
        'clicks', clicks, 'uniqueClicks', unique_clicks, 'visitors', visitors, 'signups', signups,
        'trials', trials, 'newPaid', new_paid, 'trialCancels', trial_cancels, 'paidCancels', paid_cancels,
        'revenueUsd', revenue, 'proceedsUsd', proceeds
      ) order by d, link) from day_rows), '[]'::jsonb)
  ) into out;
  return out;
end $$;

/* ---------- The Instagram bio link ---------- */

-- Android phones go straight to Google Play instead of the web quiz, which can't take payments.
update public.short_links set destination = 'https://gramwell.app/app?android=play'
where slug = 'ig' and destination = 'https://gramwell.app/app';
