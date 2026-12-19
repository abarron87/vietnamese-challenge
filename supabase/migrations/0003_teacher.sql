-- Teacher access: a "viewer" account (the teacher) can see the owner's (Alex's) days,
-- settings and recordings, and write the corrections box. Nothing else.
-- Shares are created only by `node scripts/teacher.mjs` (admin), never from the app.
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run).

create table if not exists public.shares (
  owner_id  uuid not null references auth.users (id) on delete cascade,
  viewer_id uuid not null references auth.users (id) on delete cascade,
  primary key (owner_id, viewer_id)
);

alter table public.shares enable row level security;

-- Each account can see the shares it's part of (the app uses this to know it's the teacher).
-- No insert/update/delete policies: only the admin script changes shares.
drop policy if exists "see own shares" on public.shares;
create policy "see own shares" on public.shares
  for select to authenticated
  using ((select auth.uid()) in (owner_id, viewer_id));

-- True when the signed-in user is a viewer of this owner. Takes text so it also works
-- on Storage folder names.
create or replace function public.can_view(owner text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.shares s
    where s.owner_id::text = owner and s.viewer_id = (select auth.uid())
  );
$$;

revoke execute on function public.can_view(text) from public, anon;
grant execute on function public.can_view(text) to authenticated;

-- Read access for the viewer (added to the existing "own ..." policies; either one is enough).
drop policy if exists "viewer reads days" on public.days;
create policy "viewer reads days" on public.days
  for select to authenticated using (public.can_view(user_id::text));

drop policy if exists "viewer reads settings" on public.settings;
create policy "viewer reads settings" on public.settings
  for select to authenticated using (public.can_view(user_id::text));

drop policy if exists "viewer reads recordings" on public.recordings;
create policy "viewer reads recordings" on public.recordings
  for select to authenticated using (public.can_view(user_id::text));

drop policy if exists "recordings: viewer reads" on storage.objects;
create policy "recordings: viewer reads" on storage.objects
  for select to authenticated
  using (bucket_id = 'recordings' and public.can_view((storage.foldername(name))[1]));

-- The viewer's only write: the corrections box of one day. Creates the day if needed
-- and never touches the other fields.
create or replace function public.set_corrections(p_date date, p_text text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  o uuid;
begin
  select owner_id into o from public.shares where viewer_id = (select auth.uid()) limit 1;
  if o is null then
    raise exception 'This account can''t write corrections.';
  end if;
  insert into public.days (user_id, date, corrections, updated_at)
  values (o, p_date, coalesce(p_text, ''), now())
  on conflict (user_id, date)
  do update set corrections = excluded.corrections, updated_at = now();
end;
$$;

revoke execute on function public.set_corrections(date, text) from public, anon;
grant execute on function public.set_corrections(date, text) to authenticated;
