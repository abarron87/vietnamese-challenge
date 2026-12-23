-- Comments on a recording (Dialogue answers), from the teacher or Alex, like the Script
-- tab's comments. A thread start can be pinned to a moment in the audio (at_ms).
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run). Needs 0003_teacher.sql (can_view).

create table if not exists public.recording_comments (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,  -- whose recording
  recording_id uuid not null references public.recordings (id) on delete cascade,
  author_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id    uuid references public.recording_comments (id) on delete cascade,
  at_ms        integer,                     -- moment in the recording, or null for the whole thing
  body         text not null,
  resolved     boolean not null default false,
  created_at   timestamptz not null default now()
);

create index if not exists recording_comments_owner on public.recording_comments (owner_id, created_at);

alter table public.recording_comments enable row level security;

-- Read: the recording's owner and their teacher.
drop policy if exists "rec comments: read" on public.recording_comments;
create policy "rec comments: read" on public.recording_comments
  for select to authenticated
  using ((select auth.uid()) = owner_id or public.can_view(owner_id::text));

-- Write: as yourself, on a recording that really belongs to owner_id, if it's yours or you can view it.
drop policy if exists "rec comments: add" on public.recording_comments;
create policy "rec comments: add" on public.recording_comments
  for insert to authenticated
  with check ((select auth.uid()) = author_id
    and ((select auth.uid()) = owner_id or public.can_view(owner_id::text))
    and exists (select 1 from public.recordings r where r.id = recording_id and r.user_id = owner_id));

-- Edit/resolve/delete: the author, or the recording's owner.
drop policy if exists "rec comments: edit" on public.recording_comments;
create policy "rec comments: edit" on public.recording_comments
  for update to authenticated
  using ((select auth.uid()) in (author_id, owner_id))
  with check ((select auth.uid()) in (author_id, owner_id));

drop policy if exists "rec comments: delete" on public.recording_comments;
create policy "rec comments: delete" on public.recording_comments
  for delete to authenticated
  using ((select auth.uid()) in (author_id, owner_id));
