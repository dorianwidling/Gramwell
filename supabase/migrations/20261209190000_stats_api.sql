-- The read-only stats API (the `stats` Edge Function), for Dorian's own tools such as the Mac app that matches
-- Reels to results. Numbers only: per short link and per day, never names, emails or anything about one person.
-- Only the service role (the `stats` function) can run it.
--
-- Credit works like the dashboard: a click counts for the link that was clicked, everything after (visit,
-- sign-up, trial, payment, cancellation) counts for the person's first link. '(none)' = came without a link.
-- Google Play test purchases (SANDBOX) are always left out. Google's test robots never reach these tables.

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
      from public.link_clicks k where k.at >= t_from and k.at < t_to
    union all
    select (e.at at time zone p_tz)::date, coalesce(e.link, '(none)'), 'visitors', 1, e.anon_id
      from public.analytics_events e where e.at >= t_from and e.at < t_to and e.name = 'first_open'
    union all
    select (c.created_at at time zone p_tz)::date, coalesce(c.first_link, '(none)'), 'signups', 1, c.user_id::text
      from public.contact_profiles c where c.created_at >= t_from and c.created_at < t_to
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

revoke execute on function public.stats_export(date, date, text, text) from public, anon, authenticated;
grant execute on function public.stats_export(date, date, text, text) to service_role;
