-- Script tab: the latest version of the text Alex practises, and comments on parts of it
-- (from the teacher or Alex), each anchored to a quoted piece of the text.
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run). Needs 0003_teacher.sql (can_view).

create table if not exists public.script (
  user_id       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  body          text not null default '',
  previous_body text not null default '',   -- the version before the last save, just in case
  updated_at    timestamptz not null default now()
);

alter table public.script enable row level security;

drop policy if exists "own script" on public.script;
create policy "own script" on public.script
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "viewer reads script" on public.script;
create policy "viewer reads script" on public.script
  for select to authenticated using (public.can_view(user_id::text));

-- A comment is either a thread start (quote + where it was) or a reply (parent_id).
create table if not exists public.script_comments (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,  -- whose script
  author_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id  uuid references public.script_comments (id) on delete cascade,
  quote      text not null default '',  -- the highlighted text
  prefix     text not null default '',  -- a few characters before it, to find the right spot
  start_at   integer not null default 0, -- where it was when the comment was made
  body       text not null,
  resolved   boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists script_comments_owner on public.script_comments (owner_id, created_at);

alter table public.script_comments enable row level security;

-- Read: the script's owner and their teacher.
drop policy if exists "comments: read" on public.script_comments;
create policy "comments: read" on public.script_comments
  for select to authenticated
  using ((select auth.uid()) = owner_id or public.can_view(owner_id::text));

-- Write: as yourself, on your own script or one you can view.
drop policy if exists "comments: add" on public.script_comments;
create policy "comments: add" on public.script_comments
  for insert to authenticated
  with check ((select auth.uid()) = author_id
    and ((select auth.uid()) = owner_id or public.can_view(owner_id::text)));

-- Edit/resolve/delete: the author, or the script's owner.
drop policy if exists "comments: edit" on public.script_comments;
create policy "comments: edit" on public.script_comments
  for update to authenticated
  using ((select auth.uid()) in (author_id, owner_id))
  with check ((select auth.uid()) in (author_id, owner_id));

drop policy if exists "comments: delete" on public.script_comments;
create policy "comments: delete" on public.script_comments
  for delete to authenticated
  using ((select auth.uid()) in (author_id, owner_id));
