-- Gramwell's own funnel analytics: Instagram short links -> app visits -> onboarding -> sign-up -> paywall
-- -> trial -> paid -> renewals, cancellations and why people leave.
--
-- Privacy (PIPEDA, Canada): first-party only, no ad networks, nothing sold or shared.
-- * Link clicks keep no IP address: only a one-way daily visitor hash (to count unique clicks), the country,
--   the kind of device and which app the link was opened in.
-- * App events are keyed to a random install id, linked to the account once someone signs up.
-- * Only the `track`, `admin` and `revenuecat-webhook` functions (service role) read or write these tables,
--   except the cancellation survey, which each person writes for themselves.

create extension if not exists pgcrypto with schema extensions;

/* ---------- Short links ---------- */

create table if not exists public.short_links (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  destination text not null check (destination ~ '^https://'),
  label text,
  -- where it's posted: 'ig-bio', 'ig-story', 'ig-reel', 'ig-dm', 'ig-post', 'email', 'qr', 'other'
  channel text not null default 'other',
  campaign text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.link_clicks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  slug text not null references public.short_links (slug) on update cascade on delete cascade,
  -- sha256(ip, browser, day, secret salt): counts unique people per day without keeping their IP
  visitor text,
  country text,
  -- 'ios', 'android', 'desktop', 'other'
  device text,
  -- the app the link was opened in: 'instagram', 'facebook', 'tiktok', 'threads', or null for a normal browser
  in_app text,
  referrer text
);
create index if not exists link_clicks_at on public.link_clicks (at);
create index if not exists link_clicks_slug_at on public.link_clicks (slug, at);

-- A private random salt for the visitor hash. Never leaves the database.
create table if not exists public.analytics_secret (
  id int primary key default 1 check (id = 1),
  salt text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into public.analytics_secret (id) values (1) on conflict do nothing;

/**
 * Called by the gramwell.app/go/<slug> redirect for every click. Records it and returns where to send the person,
 * or null for an unknown or archived link. The IP and browser string are hashed here and never stored.
 */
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
revoke execute on function public.record_link_click(text, text, text, text, text) from public;
grant execute on function public.record_link_click(text, text, text, text, text) to anon, authenticated, service_role;

/* ---------- App events ---------- */

create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- random id made on the device the first time the app opens
  anon_id text not null,
  session_id text,
  user_id uuid references auth.users (id) on delete set null,
  name text not null,
  -- onboarding step, chosen plan, sign-up method and similar small details. Never body stats or food logs.
  props jsonb not null default '{}'::jsonb,
  -- first-touch attribution carried by every event: the short link and any utm tags
  link text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  platform text
);
create index if not exists analytics_events_at on public.analytics_events (at);
create index if not exists analytics_events_name_at on public.analytics_events (name, at);
create index if not exists analytics_events_anon on public.analytics_events (anon_id);
create index if not exists analytics_events_user on public.analytics_events (user_id);

-- Where each account came from (first touch), saved with the sign-up.
alter table public.contact_profiles add column if not exists anon_id text;
alter table public.contact_profiles add column if not exists first_link text;
alter table public.contact_profiles add column if not exists utm_source text;
alter table public.contact_profiles add column if not exists utm_medium text;
alter table public.contact_profiles add column if not exists utm_campaign text;
alter table public.contact_profiles add column if not exists first_seen_at timestamptz;

/* ---------- Billing (RevenueCat) ---------- */

-- Every RevenueCat webhook event, as sent. Revenue, MRR and trial conversion are worked out from these.
create table if not exists public.billing_events (
  id text primary key, -- RevenueCat's event id, so a retried webhook is stored once
  at timestamptz not null,
  user_id uuid references auth.users (id) on delete set null,
  type text not null,
  product_id text,
  -- 'TRIAL', 'INTRO', 'NORMAL', 'PROMOTIONAL', 'PREPAID'
  period_type text,
  -- 12 for yearly, 1 for monthly (worked out from the product or the period length)
  period_months int,
  store text,
  environment text,
  country text,
  currency text,
  -- what was charged, in US dollars (negative for a refund), and in the buyer's currency
  price_usd numeric(12, 4),
  price_local numeric(12, 4),
  -- share kept after the store's fee, 0 to 1
  takehome numeric(5, 4),
  purchased_at timestamptz,
  expires_at timestamptz,
  is_trial_conversion boolean,
  renewal_number int,
  cancel_reason text,
  expiration_reason text,
  transaction_id text,
  raw jsonb
);
create index if not exists billing_events_at on public.billing_events (at);
create index if not exists billing_events_user on public.billing_events (user_id, at);
-- The webhook doesn't always say which user (anonymous ids are dropped), so keep it nullable.

-- Each person's current subscription, kept by the webhook. Read by the app (own row) for the cancel survey.
create table if not exists public.subscriber_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  product_id text,
  period_months int,
  -- 'trial', 'active', 'cancelled' (still has access, won't renew), 'billing-issue', 'expired'
  status text not null,
  price_usd numeric(12, 4),
  trial_started_at timestamptz,
  first_paid_at timestamptz,
  cancelled_at timestamptz,
  expires_at timestamptz,
  environment text,
  updated_at timestamptz not null default now()
);
alter table public.subscriber_state enable row level security;
drop policy if exists "read own subscriber state" on public.subscriber_state;
create policy "read own subscriber state" on public.subscriber_state for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.subscriber_state from anon, authenticated;
grant select on public.subscriber_state to authenticated;

/* ---------- Cancellation survey ---------- */

create table if not exists public.cancellation_surveys (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid references auth.users (id) on delete set null default auth.uid(),
  reason text not null check (char_length(reason) <= 40),
  details text check (char_length(details) <= 1000),
  -- what would bring them back
  comeback text check (char_length(comeback) <= 1000),
  -- 'manage' (before cancelling in Settings), 'cancelled' (after a cancellation), 'lapsed' (subscription ended)
  source text check (source in ('manage', 'cancelled', 'lapsed')),
  -- false if they kept their subscription after all (e.g. switched to yearly)
  cancelled boolean not null default true
);
create index if not exists cancellation_surveys_at on public.cancellation_surveys (at);
alter table public.cancellation_surveys enable row level security;
drop policy if exists "write own survey" on public.cancellation_surveys;
create policy "write own survey" on public.cancellation_surveys for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "read own survey" on public.cancellation_surveys;
create policy "read own survey" on public.cancellation_surveys for select to authenticated using (user_id = (select auth.uid()));
grant select, insert on public.cancellation_surveys to authenticated;

/* ---------- Lock down everything else ---------- */

alter table public.short_links enable row level security;
alter table public.link_clicks enable row level security;
alter table public.analytics_secret enable row level security;
alter table public.analytics_events enable row level security;
alter table public.billing_events enable row level security;
revoke all on public.short_links, public.link_clicks, public.analytics_secret, public.analytics_events, public.billing_events from anon, authenticated;
grant all on public.short_links, public.link_clicks, public.analytics_events, public.billing_events, public.subscriber_state, public.cancellation_surveys to service_role;
revoke all on public.analytics_secret from service_role;

-- Starter links for the Instagram bio and stories. Edit or add more in the dashboard.
insert into public.short_links (slug, destination, label, channel) values
  ('bio', 'https://gramwell.app/', 'Instagram bio link', 'ig-bio'),
  ('story', 'https://gramwell.app/', 'Instagram stories', 'ig-story'),
  ('play', 'https://play.google.com/store/apps/details?id=app.gramwell', 'Straight to Google Play', 'other')
on conflict do nothing;
