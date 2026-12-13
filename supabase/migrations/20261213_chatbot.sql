-- =====================================================================
-- VoiceCare · In-app Chatbot Migration
-- Tables: conversations, messages, bug_reports
-- Storage: bug-screenshots (private, owner-only)
-- Run in Supabase → SQL Editor. Safe to run multiple times (idempotent).
-- =====================================================================

-- 1. Conversations
create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  title       text not null default 'New chat',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

alter table public.conversations enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'conversations'
  loop
    execute format('drop policy %I on public.conversations', pol.policyname);
  end loop;
end $$;

create policy "conversations_select_own"
  on public.conversations for select
  to authenticated
  using (auth.uid() = user_id);

create policy "conversations_insert_own"
  on public.conversations for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "conversations_update_own"
  on public.conversations for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "conversations_delete_own"
  on public.conversations for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists conversations_touch_updated_at on public.conversations;
create trigger conversations_touch_updated_at
  before update on public.conversations
  for each row execute function public.voicecare_touch_updated_at();

-- 2. Messages
create table if not exists public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  role             text not null check (role in ('user', 'assistant', 'tool')),
  content          text not null default '',
  metadata         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at asc);

create index if not exists messages_user_idx
  on public.messages (user_id, created_at desc);

alter table public.messages enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'messages'
  loop
    execute format('drop policy %I on public.messages', pol.policyname);
  end loop;
end $$;

create policy "messages_select_own"
  on public.messages for select
  to authenticated
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
       where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

create policy "messages_insert_own"
  on public.messages for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
       where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

create policy "messages_update_own"
  on public.messages for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "messages_delete_own"
  on public.messages for delete
  to authenticated
  using (auth.uid() = user_id);

-- 3. Bug Reports
create table if not exists public.bug_reports (
  id               uuid primary key default gen_random_uuid(),
  ticket_id        text not null unique,
  idempotency_key  text unique,
  user_id          uuid not null references auth.users (id) on delete cascade,
  conversation_id  uuid references public.conversations (id) on delete set null,
  what_happened    text not null check (char_length(what_happened) between 1 and 4000),
  expected_result  text not null default 'Not provided' check (char_length(expected_result) <= 2000),
  steps            text not null default 'Not provided' check (char_length(steps) <= 3000),
  frequency        text not null default 'Unknown' check (char_length(frequency) <= 200),
  screenshot_path  text,
  device_info      jsonb not null default '{}'::jsonb,
  severity         text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  status           text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'closed')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists bug_reports_user_created_idx
  on public.bug_reports (user_id, created_at desc);

create index if not exists bug_reports_ticket_user_idx
  on public.bug_reports (ticket_id, user_id);

alter table public.bug_reports enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname from pg_policies
     where schemaname = 'public' and tablename = 'bug_reports'
  loop
    execute format('drop policy %I on public.bug_reports', pol.policyname);
  end loop;
end $$;

create policy "bug_reports_select_own"
  on public.bug_reports for select
  to authenticated
  using (auth.uid() = user_id);

create policy "bug_reports_insert_own"
  on public.bug_reports for insert
  to authenticated
  with check (auth.uid() = user_id);

create policy "bug_reports_update_own"
  on public.bug_reports for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "bug_reports_delete_own"
  on public.bug_reports for delete
  to authenticated
  using (auth.uid() = user_id);

drop trigger if exists bug_reports_touch_updated_at on public.bug_reports;
create trigger bug_reports_touch_updated_at
  before update on public.bug_reports
  for each row execute function public.voicecare_touch_updated_at();

-- 4. Private Storage bucket for optional bug screenshots (5 MB max, images only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'bug-screenshots',
  'bug-screenshots',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- Storage policies: path must start with "<auth.uid()>/"
drop policy if exists "bug_screenshots_select_own" on storage.objects;
create policy "bug_screenshots_select_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'bug-screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "bug_screenshots_insert_own" on storage.objects;
create policy "bug_screenshots_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'bug-screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "bug_screenshots_delete_own" on storage.objects;
create policy "bug_screenshots_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'bug-screenshots'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Refresh PostgREST schema cache
notify pgrst, 'reload schema';
