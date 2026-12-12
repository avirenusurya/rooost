-- Widgets for rooost: secret widget links, a summary for widgets to read, and an inbox for
-- the changes widgets ask for. Run this once in the Supabase SQL editor, after schema.sql.
-- Safe to run again.
--
-- How it fits together:
-- * The app (signed in) writes a small summary of the workspace to widget_summaries.
--   All the maths stays in the app, so widgets never need to understand the workspace.
-- * A widget holds a secret link. Only a SHA-256 hash of its token is stored here.
-- * Widgets call widget_feed(token) to read, and widget_submit(token, action) to ask for
--   a change. Changes wait in widget_inbox until the app applies them, through the same
--   code as a click, the next time it's open. Widgets never write the workspace itself.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.widget_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  token_hash text not null unique,
  name text not null default 'Widget' check (char_length(name) between 1 and 60),
  can_write boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists widget_links_user on public.widget_links (user_id);

create table if not exists public.widget_summaries (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  summary jsonb not null,
  updated_at timestamptz not null default now(),
  constraint widget_summaries_size check (pg_column_size(summary) < 200000)
);

create table if not exists public.widget_inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  link_id uuid references public.widget_links (id) on delete set null,
  action jsonb not null,
  created_at timestamptz not null default now(),
  constraint widget_inbox_size check (pg_column_size(action) < 4000)
);

create index if not exists widget_inbox_user on public.widget_inbox (user_id, created_at);

alter table public.widget_links enable row level security;
alter table public.widget_summaries enable row level security;
alter table public.widget_inbox enable row level security;

-- Links: you manage your own. The token itself never reaches the database.
drop policy if exists "Own widget links" on public.widget_links;
create policy "Own widget links" on public.widget_links
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Summary: you write and read your own.
drop policy if exists "Own widget summary" on public.widget_summaries;
create policy "Own widget summary" on public.widget_summaries
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Inbox: you read and clear your own. Only widget_submit adds to it.
drop policy if exists "Read own widget inbox" on public.widget_inbox;
create policy "Read own widget inbox" on public.widget_inbox
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Clear own widget inbox" on public.widget_inbox;
create policy "Clear own widget inbox" on public.widget_inbox
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.widget_links, public.widget_summaries, public.widget_inbox from anon;
grant select, insert, update, delete on public.widget_links to authenticated;
grant select, insert, update on public.widget_summaries to authenticated;
grant select, delete on public.widget_inbox to authenticated;

-- The live link for a token, or null. Revoked links stop working at once.
create or replace function public.widget_link_for(p_token text)
returns public.widget_links
language sql
stable
security definer
set search_path = ''
as $$
  select l.*
  from public.widget_links l
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and l.revoked_at is null
  limit 1;
$$;

revoke all on function public.widget_link_for(text) from public, anon, authenticated;

-- What a widget shows: the summary plus changes still waiting in the inbox.
create or replace function public.widget_feed(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.widget_links;
begin
  if p_token is null or char_length(p_token) < 32 or char_length(p_token) > 200 then
    return jsonb_build_object('error', 'bad-link');
  end if;
  link := public.widget_link_for(p_token);
  if link.id is null then
    return jsonb_build_object('error', 'bad-link');
  end if;
  update public.widget_links set last_used_at = now()
  where id = link.id and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  return jsonb_build_object(
    'name', link.name,
    'canWrite', link.can_write,
    'summary', (select s.summary from public.widget_summaries s where s.user_id = link.user_id),
    'updatedAt', (select s.updated_at from public.widget_summaries s where s.user_id = link.user_id),
    'pending', coalesce(
      (select jsonb_agg(i.action order by i.created_at)
       from public.widget_inbox i where i.user_id = link.user_id),
      '[]'::jsonb
    )
  );
end;
$$;

-- Asks for a change. Only links allowed to make changes, only known kinds of change,
-- and at most 200 waiting at once, so a leaked link can't flood the inbox.
create or replace function public.widget_submit(p_token text, p_action jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  link public.widget_links;
  waiting int;
begin
  if p_token is null or char_length(p_token) < 32 or char_length(p_token) > 200 then
    return jsonb_build_object('error', 'bad-link');
  end if;
  link := public.widget_link_for(p_token);
  if link.id is null then
    return jsonb_build_object('error', 'bad-link');
  end if;
  if not link.can_write then
    return jsonb_build_object('error', 'read-only');
  end if;
  if jsonb_typeof(p_action) <> 'object'
     or not (p_action ->> 'type') = any (array['addCard', 'addNote', 'setDue', 'markDone', 'startTimer', 'stopTimer', 'checkIn'])
     or pg_column_size(p_action) >= 4000 then
    return jsonb_build_object('error', 'bad-action');
  end if;
  select count(*) into waiting from public.widget_inbox where user_id = link.user_id;
  if waiting >= 200 then
    return jsonb_build_object('error', 'inbox-full');
  end if;
  insert into public.widget_inbox (user_id, link_id, action) values (link.user_id, link.id, p_action);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.widget_feed(text) from public;
revoke all on function public.widget_submit(text, jsonb) from public;
grant execute on function public.widget_feed(text) to anon, authenticated;
grant execute on function public.widget_submit(text, jsonb) to anon, authenticated;
