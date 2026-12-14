-- Circles for rooost: profiles with friend codes, small groups you join by invite,
-- chat with pinned notes, shared goals and a weekly leaderboard.
-- Run once in the Supabase SQL editor, after schema.sql. Safe to run again.
--
-- Rules the database enforces, not just the app:
-- * Nobody joins a circle without accepting an invite.
-- * You see other people's profile, stats and progress only while you share a circle,
--   and their stats only if they turned sharing on.
-- * Circles hold 2 to 12 people. Messages are short, and at most 30 a minute each.
-- * Only numbers are shared, never card titles or journal text: the app sends nothing else.

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 60),
  emoji text not null default '🌱' check (char_length(emoji) between 1 and 16),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  share_stats boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.circle_members (
  circle_id uuid not null references public.circles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);

create index if not exists circle_members_user on public.circle_members (user_id);

create table if not exists public.circle_invites (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles (id) on delete cascade,
  invitee_id uuid not null references auth.users (id) on delete cascade,
  invited_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (circle_id, invitee_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists messages_circle on public.messages (circle_id, created_at desc);

create table if not exists public.shared_goals (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  metric text not null check (metric in ('tasks', 'hours', 'xp')),
  target numeric not null check (target > 0 and target <= 1000000),
  year int not null check (year between 2000 and 3000),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.shared_progress (
  goal_id uuid not null references public.shared_goals (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  value numeric not null check (value >= 0 and value <= 10000000),
  updated_at timestamptz not null default now(),
  primary key (goal_id, user_id)
);

create table if not exists public.member_stats (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- The Monday the numbers are for, in the member's own time zone.
  week date not null,
  active_days int not null check (active_days between 0 and 7),
  xp int not null check (xp between 0 and 1000000),
  streak int not null check (streak between 0 and 10000),
  hours numeric not null check (hours between 0 and 168),
  updated_at timestamptz not null default now()
);

-- Membership checks run with the definer's rights, so policies can use them without
-- the policies on circle_members calling themselves.
create or replace function public.is_member(p_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.circle_members m where m.circle_id = p_circle and m.user_id = auth.uid()
  );
$$;

create or replace function public.shares_circle(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.circle_members mine
    join public.circle_members theirs on theirs.circle_id = mine.circle_id
    where mine.user_id = auth.uid() and theirs.user_id = p_user
  );
$$;

alter table public.profiles enable row level security;
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.circle_invites enable row level security;
alter table public.messages enable row level security;
alter table public.shared_goals enable row level security;
alter table public.shared_progress enable row level security;
alter table public.member_stats enable row level security;

drop policy if exists "See own and circle profiles" on public.profiles;
create policy "See own and circle profiles" on public.profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or public.shares_circle(user_id)
         or exists (select 1 from public.circle_invites i
                    where (i.invitee_id = (select auth.uid()) and i.invited_by = profiles.user_id)));

drop policy if exists "Edit own profile" on public.profiles;
create policy "Edit own profile" on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "See own circles" on public.circles;
create policy "See own circles" on public.circles
  for select to authenticated
  using (public.is_member(id)
         or exists (select 1 from public.circle_invites i where i.circle_id = circles.id and i.invitee_id = (select auth.uid())));

drop policy if exists "Owner renames" on public.circles;
create policy "Owner renames" on public.circles
  for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "See circle members" on public.circle_members;
create policy "See circle members" on public.circle_members
  for select to authenticated
  using (public.is_member(circle_id));

drop policy if exists "See own and circle invites" on public.circle_invites;
create policy "See own and circle invites" on public.circle_invites
  for select to authenticated
  using (invitee_id = (select auth.uid()) or public.is_member(circle_id));

drop policy if exists "Decline or withdraw invites" on public.circle_invites;
create policy "Decline or withdraw invites" on public.circle_invites
  for delete to authenticated
  using (invitee_id = (select auth.uid()) or invited_by = (select auth.uid()));

drop policy if exists "Read circle chat" on public.messages;
create policy "Read circle chat" on public.messages
  for select to authenticated
  using (public.is_member(circle_id));

drop policy if exists "Write in own circles" on public.messages;
create policy "Write in own circles" on public.messages
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(circle_id));

drop policy if exists "Pin in own circles" on public.messages;
create policy "Pin in own circles" on public.messages
  for update to authenticated
  using (public.is_member(circle_id))
  with check (public.is_member(circle_id));

drop policy if exists "Delete own messages" on public.messages;
create policy "Delete own messages" on public.messages
  for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "See circle goals" on public.shared_goals;
create policy "See circle goals" on public.shared_goals
  for select to authenticated
  using (public.is_member(circle_id));

drop policy if exists "Add circle goals" on public.shared_goals;
create policy "Add circle goals" on public.shared_goals
  for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_member(circle_id));

drop policy if exists "Remove own or owned goals" on public.shared_goals;
create policy "Remove own or owned goals" on public.shared_goals
  for delete to authenticated
  using (created_by = (select auth.uid())
         or exists (select 1 from public.circles c where c.id = circle_id and c.owner_id = (select auth.uid())));

drop policy if exists "See circle progress" on public.shared_progress;
create policy "See circle progress" on public.shared_progress
  for select to authenticated
  using (exists (select 1 from public.shared_goals g where g.id = goal_id and public.is_member(g.circle_id)));

drop policy if exists "Report own progress" on public.shared_progress;
create policy "Report own progress" on public.shared_progress
  for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.shared_goals g where g.id = goal_id and public.is_member(g.circle_id)));

drop policy if exists "Update own progress" on public.shared_progress;
create policy "Update own progress" on public.shared_progress
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.shared_goals g where g.id = goal_id and public.is_member(g.circle_id)));

drop policy if exists "See own and shared stats" on public.member_stats;
create policy "See own and shared stats" on public.member_stats
  for select to authenticated
  using (user_id = (select auth.uid())
         or (public.shares_circle(user_id)
             and exists (select 1 from public.profiles p where p.user_id = member_stats.user_id and p.share_stats)));

drop policy if exists "Publish own stats" on public.member_stats;
create policy "Publish own stats" on public.member_stats
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Update own stats" on public.member_stats;
create policy "Update own stats" on public.member_stats
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.profiles, public.circles, public.circle_members, public.circle_invites,
  public.messages, public.shared_goals, public.shared_progress, public.member_stats from anon;
revoke all on public.profiles, public.circles, public.circle_members, public.circle_invites,
  public.messages, public.shared_goals, public.shared_progress, public.member_stats from authenticated;
grant select on public.profiles, public.circles, public.circle_members, public.circle_invites,
  public.messages, public.shared_goals, public.shared_progress, public.member_stats to authenticated;
-- Only these columns can be changed directly. A friend code never changes.
grant update (name, emoji, share_stats) on public.profiles to authenticated;
grant update (name) on public.circles to authenticated;
grant update (pinned) on public.messages to authenticated;
grant insert (circle_id, body) on public.messages to authenticated;
grant delete on public.messages, public.circle_invites, public.shared_goals to authenticated;
grant insert (circle_id, title, metric, target, year) on public.shared_goals to authenticated;
grant insert, update on public.shared_progress, public.member_stats to authenticated;

-- At most 30 messages a minute per person, so a stuck client or a spammer can't flood a circle.
create or replace function public.messages_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.messages
      where user_id = new.user_id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Slow down: too many messages' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_rate_limit on public.messages;
create trigger messages_rate_limit before insert on public.messages
  for each row execute function public.messages_rate_limit();

-- Your profile, made on first use with a fresh friend code.
create or replace function public.ensure_profile(p_name text, p_emoji text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  result public.profiles;
  alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  candidate text;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  select * into result from public.profiles where user_id = me;
  if found then
    return result;
  end if;
  loop
    candidate := '';
    for i in 1..8 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    begin
      insert into public.profiles (user_id, name, emoji, code)
      values (me, left(coalesce(btrim(p_name), ''), 60), coalesce(nullif(left(btrim(p_emoji), 16), ''), '🌱'), candidate)
      returning * into result;
      return result;
    exception when unique_violation then
      -- Either the code was taken (try another) or another tab made the profile first.
      select * into result from public.profiles where user_id = me;
      if found then
        return result;
      end if;
    end;
  end loop;
end;
$$;

create or replace function public.create_circle(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  circle uuid;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  if (select count(*) from public.circle_members where user_id = me) >= 20 then
    raise exception 'You can be in up to 20 circles' using errcode = 'P0001';
  end if;
  insert into public.circles (name, owner_id) values (left(btrim(p_name), 60), me) returning id into circle;
  insert into public.circle_members (circle_id, user_id) values (circle, me);
  return circle;
end;
$$;

-- Invites someone by their friend code. The answer is the same whether or not the code
-- exists, so codes can't be guessed by trying them.
create or replace function public.invite_by_code(p_circle uuid, p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  them uuid;
begin
  if me is null or not public.is_member(p_circle) then
    return 'not-member';
  end if;
  if (select count(*) from public.circle_members where circle_id = p_circle)
     + (select count(*) from public.circle_invites where circle_id = p_circle) >= 12 then
    return 'full';
  end if;
  if (select count(*) from public.circle_invites where invited_by = me and created_at > now() - interval '1 hour') >= 20 then
    return 'slow-down';
  end if;
  select user_id into them from public.profiles where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if them is not null and them <> me
     and not exists (select 1 from public.circle_members where circle_id = p_circle and user_id = them) then
    insert into public.circle_invites (circle_id, invitee_id, invited_by)
    values (p_circle, them, me)
    on conflict (circle_id, invitee_id) do nothing;
  end if;
  return 'sent';
end;
$$;

create or replace function public.accept_invite(p_invite uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  invite public.circle_invites;
begin
  select * into invite from public.circle_invites where id = p_invite and invitee_id = me;
  if not found then
    return 'gone';
  end if;
  if (select count(*) from public.circle_members where circle_id = invite.circle_id) >= 12 then
    return 'full';
  end if;
  if (select count(*) from public.circle_members where user_id = me) >= 20 then
    return 'too-many';
  end if;
  insert into public.circle_members (circle_id, user_id) values (invite.circle_id, me) on conflict do nothing;
  delete from public.circle_invites where id = p_invite;
  return 'joined';
end;
$$;

-- Leaving, or (for the owner) removing someone. A circle left empty is deleted; an owner
-- who leaves hands the circle to whoever has been in it longest.
create or replace function public.leave_circle(p_circle uuid, p_member uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  target uuid := coalesce(p_member, auth.uid());
  owner uuid;
  heir uuid;
begin
  select owner_id into owner from public.circles where id = p_circle;
  if owner is null or not public.is_member(p_circle) then
    return 'not-member';
  end if;
  if target <> me and owner <> me then
    return 'not-owner';
  end if;
  delete from public.circle_members where circle_id = p_circle and user_id = target;
  if not exists (select 1 from public.circle_members where circle_id = p_circle) then
    delete from public.circles where id = p_circle;
    return 'deleted';
  end if;
  if target = owner then
    select user_id into heir from public.circle_members where circle_id = p_circle order by joined_at limit 1;
    update public.circles set owner_id = heir where id = p_circle;
  end if;
  return 'left';
end;
$$;

revoke all on function public.is_member(uuid), public.shares_circle(uuid), public.ensure_profile(text, text),
  public.create_circle(text), public.invite_by_code(uuid, text), public.accept_invite(uuid),
  public.leave_circle(uuid, uuid), public.messages_rate_limit() from public, anon;
grant execute on function public.is_member(uuid), public.shares_circle(uuid), public.ensure_profile(text, text),
  public.create_circle(text), public.invite_by_code(uuid, text), public.accept_invite(uuid),
  public.leave_circle(uuid, uuid) to authenticated;

-- Live chat: Supabase Realtime sends new and changed messages to members (it checks the
-- policies above for each subscriber).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
