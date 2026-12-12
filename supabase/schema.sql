-- =====================================================================
-- VoiceCare · Supabase setup for the summaries table
-- Run this whole file once in Supabase → SQL Editor → New query → Run.
-- Safe to run again: every statement is idempotent.
-- =====================================================================

-- 1. The table the app syncs each visit into.
create table if not exists public.summaries (
  -- The app creates ids like "vc_1764300000000", so this must be text.
  id                  text primary key,
  user_id             uuid not null references auth.users (id) on delete cascade,
  patient_name        text not null default '',
  patient_text        text not null default '',
  language            text not null default 'en',
  language_label      text not null default 'English',
  -- The eight summary sections in the patient's own language.
  summary             jsonb not null default '{}'::jsonb,
  -- The same eight sections translated into English for the doctor.
  english_summary     jsonb,
  -- Patient's own red-flag words (never invented by the AI).
  urgent_flags        jsonb not null default '[]'::jsonb,
  -- What the AI still did not know at the time.
  missing_info        jsonb not null default '[]'::jsonb,
  -- Answers the patient gave to the follow-up questions.
  follow_up_answers   jsonb not null default '[]'::jsonb,
  -- Snapshot of the Quick-Info Card used for this visit.
  quick_info          jsonb not null default '{}'::jsonb,
  metadata            jsonb not null default '{}'::jsonb,
  confirmed           boolean not null default false,
  -- Doctor view: review state and visit notes.
  reviewed_at         timestamptz,
  doctor_note         text not null default '',
  prescribed_medicines text not null default '',
  next_visit_at       date,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- 2. Add anything missing to a table created by an older version of the app.
alter table public.summaries add column if not exists patient_name         text not null default '';
alter table public.summaries add column if not exists patient_text         text not null default '';
alter table public.summaries add column if not exists language             text not null default 'en';
alter table public.summaries add column if not exists language_label       text not null default 'English';
alter table public.summaries add column if not exists summary              jsonb not null default '{}'::jsonb;
alter table public.summaries add column if not exists english_summary      jsonb;
alter table public.summaries add column if not exists urgent_flags         jsonb not null default '[]'::jsonb;
alter table public.summaries add column if not exists missing_info         jsonb not null default '[]'::jsonb;
alter table public.summaries add column if not exists follow_up_answers    jsonb not null default '[]'::jsonb;
alter table public.summaries add column if not exists quick_info           jsonb not null default '{}'::jsonb;
alter table public.summaries add column if not exists metadata             jsonb not null default '{}'::jsonb;
alter table public.summaries add column if not exists confirmed            boolean not null default false;
alter table public.summaries add column if not exists reviewed_at          timestamptz;
alter table public.summaries add column if not exists doctor_note          text not null default '';
alter table public.summaries add column if not exists prescribed_medicines text not null default '';
alter table public.summaries add column if not exists next_visit_at        date;
alter table public.summaries add column if not exists created_at           timestamptz not null default now();
alter table public.summaries add column if not exists updated_at           timestamptz not null default now();

-- user_id must never be empty: an orphan row is invisible to every user.
-- Guarded so a leftover orphan row cannot abort the whole script.
do $$
begin
  if not exists (select 1 from public.summaries where user_id is null) then
    alter table public.summaries alter column user_id set not null;
  else
    raise notice 'Some summaries rows have no user_id; user_id stays nullable.';
  end if;
end $$;

-- 3. Fast "my visits, newest first" and search/filter queries.
create index if not exists summaries_user_updated_idx
  on public.summaries (user_id, updated_at desc);

create index if not exists summaries_user_created_idx
  on public.summaries (user_id, created_at desc);

create index if not exists summaries_user_reviewed_idx
  on public.summaries (user_id, reviewed_at);

create index if not exists summaries_user_patient_name_idx
  on public.summaries (user_id, patient_name);

create index if not exists summaries_english_summary_gin_idx
  on public.summaries using gin (english_summary);

-- 4. Row Level Security: a patient can only ever touch their own rows.
--    This is what makes the public anon key in the app safe.
alter table public.summaries enable row level security;

-- Remove EVERY policy on this table first. Old projects contain policies with
-- many different names ("Users can insert their own summaries"
-- "Users read own summaries", …); Postgres allows several permissive policies
-- per command and ORs them, so leftovers silently weaken the rules. Dropping by
-- name is not enough, so this loops over whatever is actually there.
do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'summaries'
  loop
    execute format('drop policy %I on public.summaries', pol.policyname);
  end loop;
end $$;

create policy "summaries_select_own"
  on public.summaries for select
  to authenticated
  using (auth.uid() = user_id);

create policy "summaries_insert_own"
  on public.summaries for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "summaries_update_own"
  on public.summaries for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "summaries_delete_own"
  on public.summaries for delete
  to authenticated
  using (auth.uid() = user_id);

-- 5. Keep updated_at honest even if a row is edited from the Supabase table UI.
create or replace function public.voicecare_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists summaries_touch_updated_at on public.summaries;
create trigger summaries_touch_updated_at
  before update on public.summaries
  for each row execute function public.voicecare_touch_updated_at();

-- =====================================================================
-- 6. PATIENTS — one row per patient, so a corrected name never splits the
--    visit history and two patients with the same name stay separate.
--    A row in `summaries` is one VISIT; it points at its patient.
-- =====================================================================
create table if not exists public.patients (
  id          text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  name        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists patients_user_name_idx
  on public.patients (user_id, name);
create index if not exists patients_user_updated_idx
  on public.patients (user_id, updated_at desc);

alter table public.patients enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'patients'
  loop
    execute format('drop policy %I on public.patients', pol.policyname);
  end loop;
end $$;

create policy "patients_select_own"
  on public.patients for select
  to authenticated
  using (auth.uid() = user_id);

create policy "patients_insert_own"
  on public.patients for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "patients_update_own"
  on public.patients for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "patients_delete_own"
  on public.patients for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists patients_touch_updated_at on public.patients;
create trigger patients_touch_updated_at
  before update on public.patients
  for each row execute function public.voicecare_touch_updated_at();

-- =====================================================================
-- 7. VISIT LINK + VERSION
--    patient_id: which patient this visit belongs to (null for a demo visit).
--    version:    bumped on every write, so a phone holding an old copy cannot
--                overwrite a newer visit from another device.
-- =====================================================================
alter table public.summaries add column if not exists patient_id text;
alter table public.summaries add column if not exists version integer not null default 1;

-- A deleted patient keeps their visits; only the link is cleared.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'summaries_patient_fk'
  ) then
    alter table public.summaries
      add constraint summaries_patient_fk
      foreign key (patient_id) references public.patients (id) on delete set null;
  end if;
end $$;

create index if not exists summaries_user_patient_idx
  on public.summaries (user_id, patient_id, created_at desc);

-- =====================================================================
-- VERIFY (paste in the SQL editor after running the file above):
--
--   select column_name, data_type
--     from information_schema.columns
--    where table_schema = 'public' and table_name = 'summaries'
--    order by ordinal_position;
--
--   select policyname, cmd from pg_policies where tablename = 'summaries';
--
--   select indexname from pg_indexes where tablename = 'summaries'
--     and indexname = 'summaries_user_symptom_idx';
--
-- Expected: 23 columns including english_summary, urgent_flags, quick_info,
-- patient_id, version and symptom_tags (text[]); the GIN index
-- reviewed_at, doctor_note, next_visit_at; and exactly four policies
-- (select, insert, update, delete) all named summaries_*_own.
-- =====================================================================

-- =====================================================================
-- OPTIONAL RESET (only if your old table used a uuid id column and the app
-- cannot save). This deletes every stored summary for every user:
--
--   drop table if exists public.summaries cascade;
--
-- then run this whole file again from the top.
-- =====================================================================

-- =====================================================================
-- 8. SYMPTOM TAGS
--    Fixed English symptom names for the History tabs. The app writes them
--    from the patient's own words, so a denied symptom is never stored.
--    text[] keeps one tag list per visit; a GIN index serves tab filters.
-- =====================================================================
alter table public.summaries add column if not exists symptom_tags text[] not null default '{}';
create index if not exists summaries_user_symptom_idx
  on public.summaries using gin (symptom_tags);

-- PostgREST keeps its own copy of the column list. Without this line the app
-- can still see "Could not find the 'symptom_tags' column ... schema cache"
-- even after the column exists. Safe to run many times.
notify pgrst, 'reload schema';

