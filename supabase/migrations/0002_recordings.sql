-- Recordings: audio files in a private Storage bucket, plus a table listing them.
-- Files live at recordings/<user id>/<date>/<timestamp>.<ext>; each user can only touch their own folder.
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 26214400, array['audio/mp4', 'audio/webm', 'audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "recordings: read own" on storage.objects;
create policy "recordings: read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "recordings: upload own" on storage.objects;
create policy "recordings: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "recordings: delete own" on storage.objects;
create policy "recordings: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table if not exists public.recordings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date        date not null,
  path        text not null unique,
  duration_ms integer not null default 0,
  mime        text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists recordings_user_date on public.recordings (user_id, date);

alter table public.recordings enable row level security;

drop policy if exists "own recordings" on public.recordings;
create policy "own recordings" on public.recordings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
