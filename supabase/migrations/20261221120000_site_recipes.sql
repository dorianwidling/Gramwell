-- Recipes on the website, at gramwell.app/recipes/<slug>. Published by the `recipes` Edge Function
-- (Claude, the "Publish a recipe" GitHub Action, or Dorian's Reels app, all with a RECIPES_API_KEYS key)
-- and shown by the Vercel function api/recipes.ts, which reads published rows with the public key.
-- See RECIPES-API.md.

create table if not exists public.site_recipes (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  status text not null default 'published' check (status in ('published', 'draft')),
  diet text not null default 'vegan' check (diet in ('vegan', 'vegetarian')),
  title text not null check (length(title) between 3 and 90),
  description text not null check (length(description) between 10 and 300),
  image_url text check (image_url ~ '^https://'),
  image_alt text,
  servings int not null check (servings between 1 and 24),
  prep_minutes int check (prep_minutes between 0 and 1440),
  cook_minutes int check (cook_minutes between 0 and 1440),
  -- Per serving: { calories, protein, carbs, fat, fiber? }
  nutrition jsonb not null,
  -- [{ name, amount?, note?, group? }]
  ingredients jsonb not null,
  -- ["Press the tofu…", …]
  steps jsonb not null,
  tips jsonb not null default '[]'::jsonb,
  tags text[] not null default '{}',
  reel_url text check (reel_url ~ '^https://'),
  -- The short link (gramwell.app/go/<link>) the page's Google Play buttons go through, so the dashboard
  -- counts clicks, installs, trials and payments per recipe.
  link text references public.short_links (slug) on update cascade on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists site_recipes_published on public.site_recipes (published_at desc) where status = 'published';

alter table public.site_recipes enable row level security;
revoke all on public.site_recipes from anon, authenticated;
grant all on public.site_recipes to service_role;
-- The website reads published recipes with the public key. Drafts stay hidden.
grant select on public.site_recipes to anon;
drop policy if exists "published recipes are public" on public.site_recipes;
create policy "published recipes are public" on public.site_recipes for select to anon using (status = 'published');

-- Recipe photos: public bucket, 8 MB max, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-images', 'recipe-images', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The Play buttons on gramwell.app/recipes (the list page). Each recipe gets its own r-<slug> link when published.
insert into public.short_links (slug, destination, label, channel) values
  ('recipes', 'https://play.google.com/store/apps/details?id=app.gramwell', 'Recipes page', 'recipe')
on conflict do nothing;
