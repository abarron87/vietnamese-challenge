-- Dialogue tab: questions (recorded by the teacher or generated) that Alex answers out loud.
--  - dialogue_questions: one row per question. Its audio clip lives in the existing private
--    `recordings` bucket at <owner id>/dialogue/<file>, so the existing Storage policies
--    already let the owner read it and the teacher (viewer) read it too.
--  - Alex's answers are ordinary rows in public.recordings with question_id set.
-- Questions are added by `node scripts/dialogue.mjs` (admin), never from the app.
-- Applied by `node scripts/supabase-setup.mjs` (safe to re-run).

create table if not exists public.dialogue_questions (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  key         text not null,                 -- stable name from the manifest, e.g. 'hoa-01'
  sort        integer not null default 0,    -- order within the pool
  text        text not null default '',      -- what is said, in Vietnamese
  path        text not null,                 -- clip in the recordings bucket
  duration_ms integer not null default 0,
  source      text not null default '',      -- where it came from (file name)
  added_on    date not null default current_date, -- not shown on days before this
  created_at  timestamptz not null default now(),
  unique (owner_id, key)
);

alter table public.dialogue_questions enable row level security;

drop policy if exists "own questions" on public.dialogue_questions;
create policy "own questions" on public.dialogue_questions
  for select to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists "viewer reads questions" on public.dialogue_questions;
create policy "viewer reads questions" on public.dialogue_questions
  for select to authenticated using (public.can_view(owner_id::text));

-- An answer is a recording linked to a question.
alter table public.recordings add column if not exists question_id uuid
  references public.dialogue_questions (id) on delete set null;
