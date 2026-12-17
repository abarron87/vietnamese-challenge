-- Vietnamese Challenge — database schema.
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run).
-- Row Level Security means each signed-in user can only ever see and change their own rows.

create table if not exists public.days (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date        date not null,
  done        boolean not null default false,
  did         text not null default '',
  note        text not null default '',
  lesson      boolean not null default false,
  corrections text not null default '',
  updated_at  timestamptz not null default now(),
  primary key (user_id, date)
);

create table if not exists public.settings (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  start_date  date not null,
  target_date date not null default '2027-02-01'
);

alter table public.days enable row level security;
alter table public.settings enable row level security;

drop policy if exists "own days" on public.days;
create policy "own days" on public.days
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
