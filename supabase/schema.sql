-- =====================================================================
--  목표 · 할 일 · 습관  —  Supabase schema
--  Run this whole file once in Supabase Dashboard → SQL Editor → Run.
--  Safe to re-run (idempotent).
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Goals
-- ---------------------------------------------------------------------
create table if not exists public.goals (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  description text,
  color       text not null default '#6366f1',
  target_date date,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists goals_user_idx on public.goals (user_id);
-- 결과 지표 ({label, unit, start, target, current, updated}) and 중간 목표 ([{id, title, due, value, done}]).
alter table public.goals add column if not exists metric jsonb;
alter table public.goals add column if not exists milestones jsonb not null default '[]'::jsonb;
-- 목표 순서 (순서 바꾸기); null = by created_at.
alter table public.goals add column if not exists position int;

-- ---------------------------------------------------------------------
-- Items (Todos & Habits share one table; `kind` tells them apart)
-- ---------------------------------------------------------------------
create table if not exists public.items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('todo', 'habit')),
  title         text not null check (char_length(title) between 1 and 300),
  note          text,
  goal_id       uuid references public.goals (id) on delete set null, -- first of goal_ids
  goal_ids      uuid[] not null default '{}',             -- all goals this item belongs to
  date          date not null default current_date,      -- due date / recurrence start
  recurrence    text not null default 'none'
                check (recurrence in ('none', 'daily', 'weekdays', 'custom', 'weekly', 'monthly', 'interval', 'weeks', 'months')),
  recur_days    smallint[] not null default '{}',         -- 0=Sun … 6=Sat (for 'custom')
  recur_interval smallint check (recur_interval between 1 and 365), -- N for 'interval' / 'weeks' / 'months'
  recur_month_mode text check (recur_month_mode in ('day', 'nth', 'last')), -- 'months': date / nth weekday / last weekday
  end_date      date,                                     -- optional end of recurrence
  start_time    time,                                     -- optional time span
  end_time      time,
  target_count  smallint check (target_count between 1 and 9999), -- optional: amount needed per day / target_period
  target_period text check (target_period in ('week', 'month', 'year')), -- null = per day
  priority      smallint check (priority between 1 and 3),  -- 1 높음, 2 보통, 3 낮음
  reminder_time time,                                     -- earliest reminder (kept for older clients)
  reminder_times time[] not null default '{}',            -- all reminder times
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint items_time_span check (end_time is null or start_time is null or end_time > start_time)
);
create index if not exists items_user_idx on public.items (user_id);

-- Upgrades for databases created with an earlier version of this file.
alter table public.items add column if not exists recur_interval smallint
  check (recur_interval between 1 and 365);
alter table public.items drop constraint if exists items_recurrence_check;
alter table public.items add constraint items_recurrence_check
  check (recurrence in ('none', 'daily', 'weekdays', 'custom', 'weekly', 'monthly', 'interval', 'weeks', 'months'));
create index if not exists items_goal_idx on public.items (goal_id);
alter table public.items add column if not exists reminder_times time[] not null default '{}';
alter table public.items add column if not exists target_count smallint
  check (target_count between 2 and 99);
alter table public.items drop constraint if exists items_target_count_check;
alter table public.items add constraint items_target_count_check check (target_count between 1 and 9999);
-- Undated todos ("언젠가"): date then holds the day it got done.
alter table public.items add column if not exists no_date boolean not null default false;
-- 세부 할 일: [{ id, title, done }] where done is the date it was ticked for.
-- Earlier time spans of a repeating item ([{until, start_time, end_time}]): past occurrences keep their time.
alter table public.items add column if not exists time_history jsonb not null default '[]'::jsonb;
-- 세부 할 일: a todo can belong to a parent todo (deleted with it).
alter table public.items add column if not exists parent_id uuid references public.items (id) on delete cascade;
create index if not exists items_parent_idx on public.items (parent_id);
-- 공휴일 제외: a repeating item skips Korean public holidays.
alter table public.items add column if not exists skip_holidays boolean not null default false;
-- 사용자 정의 order of todos and habits (new items last).
alter table public.items add column if not exists position double precision;
-- Earlier checklist steps (subtasks jsonb) become real child todos, once.
do $$
declare p record; st jsonb; new_id uuid;
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'items' and column_name = 'subtasks') then
    for p in execute 'select id, user_id, goal_ids, goal_id, date, no_date, subtasks from public.items
                      where jsonb_typeof(subtasks) = ''array'' and jsonb_array_length(subtasks) > 0' loop
      for st in select * from jsonb_array_elements(p.subtasks) loop
        continue when coalesce(btrim(st->>'title'), '') = '';
        insert into public.items (user_id, kind, title, goal_ids, goal_id, date, no_date, parent_id)
        values (p.user_id, 'todo', left(btrim(st->>'title'), 300), p.goal_ids, p.goal_id,
                coalesce((st->>'done')::date, p.date), p.no_date and st->>'done' is null, p.id)
        returning id into new_id;
        if st->>'done' is not null then
          insert into public.completions (user_id, item_id, date, status)
          values (p.user_id, new_id, (st->>'done')::date, 'done') on conflict do nothing;
        end if;
      end loop;
    end loop;
    alter table public.items drop column subtasks;
  end if;
end $$;
-- Time targets ("주에 6시간"): count / hour / minute; null = check-ins. Time is logged in minutes.
alter table public.items add column if not exists target_unit text
  check (target_unit in ('count', 'hour', 'minute'));
alter table public.items add column if not exists target_period text
  check (target_period in ('week', 'month', 'year'));
alter table public.items add column if not exists priority smallint
  check (priority between 1 and 3);
-- 우선순위 4단계(아이젠하워) → 3단계: 중요·긴급→높음, 중요·긴급 아님 둘→보통, 낮음→낮음.
-- Runs only while a check still allows 4, so re-running never maps twice.
do $$
declare c text;
begin
  if exists (select 1 from pg_constraint
             where conrelid = 'public.items'::regclass and contype = 'c'
               and pg_get_constraintdef(oid) ilike '%priority%' and pg_get_constraintdef(oid) like '%4%') then
    for c in select conname from pg_constraint
             where conrelid = 'public.items'::regclass and contype = 'c'
               and pg_get_constraintdef(oid) ilike '%priority%'
    loop
      execute format('alter table public.items drop constraint %I', c);
    end loop;
    update public.items set priority = case priority when 3 then 2 when 4 then 3 else priority end
      where priority in (3, 4);
    alter table public.items add constraint items_priority_check check (priority between 1 and 3);
  end if;
end $$;
alter table public.items add column if not exists recur_month_mode text
  check (recur_month_mode in ('day', 'nth', 'last'));
alter table public.items add column if not exists goal_ids uuid[] not null default '{}';
update public.items set goal_ids = array[goal_id]
  where goal_id is not null and cardinality(goal_ids) = 0;
create index if not exists items_goal_ids_idx on public.items using gin (goal_ids);
update public.items set reminder_times = array[reminder_time]
  where reminder_time is not null and cardinality(reminder_times) = 0;

-- ---------------------------------------------------------------------
-- Completions: one row per (item, date) that was checked off
-- ---------------------------------------------------------------------
create table if not exists public.completions (
  item_id    uuid not null references public.items (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date       date not null,
  status     text not null default 'done' check (status in ('done', 'failed')),
  count      smallint check (count between 1 and 1440),   -- check-ins so far, or minutes for time targets
  created_at timestamptz not null default now(),
  primary key (item_id, date)
);
alter table public.completions add column if not exists status text not null default 'done'
  check (status in ('done', 'failed'));
alter table public.completions add column if not exists count smallint
  check (count between 1 and 99);
-- Time targets log minutes (up to a full day), so widen the old 1~99 check.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.completions'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) ilike '%count%'
  loop
    execute format('alter table public.completions drop constraint %I', c);
  end loop;
end $$;
alter table public.completions add constraint completions_count_check check (count between 1 and 1440);
create index if not exists completions_user_date_idx on public.completions (user_id, date);

-- ---------------------------------------------------------------------
-- Overrides: postponing a single occurrence of a recurring item
-- ---------------------------------------------------------------------
create table if not exists public.overrides (
  item_id    uuid not null references public.items (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  created_at timestamptz not null default now(),
  primary key (item_id, from_date)
);
create index if not exists overrides_user_idx on public.overrides (user_id);
-- One occurrence of a repeating item can have its own time (moved in the calendar).
alter table public.overrides add column if not exists start_time time;
alter table public.overrides add column if not exists end_time time;

-- ---------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists goals_updated_at on public.goals;
create trigger goals_updated_at before update on public.goals
  for each row execute function public.set_updated_at();

drop trigger if exists items_updated_at on public.items;
create trigger items_updated_at before update on public.items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Table privileges for signed-in users (newer Supabase projects don't
-- grant these automatically). RLS below still limits rows to their owner.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
-- The server (reminder push, calendar feed) uses the service role, which also needs grants.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
grant select, insert, update, delete
  on public.goals, public.items, public.completions, public.overrides
  to authenticated;

-- ---------------------------------------------------------------------
-- Row Level Security: every user only sees their own rows
-- ---------------------------------------------------------------------
alter table public.goals       enable row level security;
alter table public.items       enable row level security;
alter table public.completions enable row level security;
alter table public.overrides   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['goals', 'items', 'completions', 'overrides'] loop
    execute format('drop policy if exists "own rows select" on public.%I', t);
    execute format('drop policy if exists "own rows insert" on public.%I', t);
    execute format('drop policy if exists "own rows update" on public.%I', t);
    execute format('drop policy if exists "own rows delete" on public.%I', t);
    execute format('create policy "own rows select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own rows delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Every goal newly linked to an item must belong to the same user.
-- (Only additions are checked, so deleting a goal can clear it from its items.)
create or replace function public.check_item_goal_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from unnest(array_append(new.goal_ids, new.goal_id)) as x(id)
    where x.id is not null
      and (tg_op = 'INSERT' or not x.id = any(array_append(old.goal_ids, old.goal_id)))
      and not exists (select 1 from public.goals g where g.id = x.id and g.user_id = new.user_id)
  ) then
    raise exception 'goal does not belong to user';
  end if;
  return new;
end $$;

drop trigger if exists items_goal_owner on public.items;
create trigger items_goal_owner before insert or update of goal_id, goal_ids on public.items
  for each row execute function public.check_item_goal_owner();

-- Deleting a goal removes it from every item's goal list (the items stay).
create or replace function public.unlink_deleted_goal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.items
    set goal_ids = array_remove(goal_ids, old.id),
        goal_id = (array_remove(goal_ids, old.id))[1]
    where user_id = old.user_id and old.id = any(goal_ids);
  return old;
end $$;

drop trigger if exists goals_unlink_items on public.goals;
create trigger goals_unlink_items after delete on public.goals
  for each row execute function public.unlink_deleted_goal();

-- ---------------------------------------------------------------------
-- Realtime: broadcast row changes so phone & PC stay in sync
-- ---------------------------------------------------------------------
alter table public.goals       replica identity full;
alter table public.items       replica identity full;
alter table public.completions replica identity full;
alter table public.overrides   replica identity full;

do $$
declare t text;
begin
  foreach t in array array['goals', 'items', 'completions', 'overrides'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- =====================================================================
-- Calendar subscription feed (iCal) — lets Google Calendar (and its
-- Android widget) show your todos & habits. Each user may create one
-- secret token; the feed URL is /api/calendar/<token>.ics
-- =====================================================================
create table if not exists public.calendar_feeds (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token      text not null unique check (char_length(token) >= 32),
  timezone   text not null default 'Asia/Seoul',
  created_at timestamptz not null default now()
);

alter table public.calendar_feeds enable row level security;
drop policy if exists "own feed select" on public.calendar_feeds;
drop policy if exists "own feed insert" on public.calendar_feeds;
drop policy if exists "own feed update" on public.calendar_feeds;
drop policy if exists "own feed delete" on public.calendar_feeds;
create policy "own feed select" on public.calendar_feeds for select to authenticated using ((select auth.uid()) = user_id);
create policy "own feed insert" on public.calendar_feeds for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own feed update" on public.calendar_feeds for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own feed delete" on public.calendar_feeds for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.calendar_feeds to authenticated;

-- Returns one user's data for a valid feed token (null otherwise).
-- SECURITY DEFINER so the public feed URL works without a login, but it
-- only ever reveals the rows of the user who owns that exact token.
create or replace function public.calendar_feed(p_token text) returns json
language sql stable security definer set search_path = public as $$
  with f as (
    select user_id, timezone from public.calendar_feeds
    where token = p_token and char_length(p_token) >= 32
  )
  select case when not exists (select 1 from f) then null else json_build_object(
    'timezone', (select timezone from f),
    'goals', coalesce((
      select json_agg(json_build_object('id', g.id, 'title', g.title, 'color', g.color))
      from public.goals g where g.user_id = (select user_id from f)), '[]'::json),
    'items', coalesce((
      select json_agg(i) from public.items i where i.user_id = (select user_id from f)), '[]'::json),
    'completions', coalesce((
      select json_agg(json_build_object('item_id', c.item_id, 'date', c.date, 'status', c.status, 'count', c.count))
      from public.completions c
      where c.user_id = (select user_id from f) and c.date >= current_date - 366), '[]'::json),
    'overrides', coalesce((
      select json_agg(json_build_object('item_id', o.item_id, 'from_date', o.from_date, 'to_date', o.to_date,
                                       'start_time', o.start_time, 'end_time', o.end_time))
      from public.overrides o where o.user_id = (select user_id from f)), '[]'::json)
  ) end;
$$;

revoke all on function public.calendar_feed(text) from public;
grant execute on function public.calendar_feed(text) to anon, authenticated;

-- =====================================================================
-- AI read-only feed: a secret URL (/api/ai/<token>) that returns the
-- user's goals, todos, habits and recent records as JSON, without a login,
-- so another AI can read them. Read only; a new token cuts off the old one.
-- =====================================================================
create table if not exists public.ai_feeds (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token      text not null unique check (char_length(token) >= 32),
  timezone   text not null default 'Asia/Seoul',
  created_at timestamptz not null default now()
);

alter table public.ai_feeds enable row level security;
drop policy if exists "own ai feed select" on public.ai_feeds;
drop policy if exists "own ai feed insert" on public.ai_feeds;
drop policy if exists "own ai feed update" on public.ai_feeds;
drop policy if exists "own ai feed delete" on public.ai_feeds;
create policy "own ai feed select" on public.ai_feeds for select to authenticated using ((select auth.uid()) = user_id);
create policy "own ai feed insert" on public.ai_feeds for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own ai feed update" on public.ai_feeds for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own ai feed delete" on public.ai_feeds for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.ai_feeds to authenticated;

-- One user's data for a valid AI feed token (null otherwise). Like
-- calendar_feed: SECURITY DEFINER, and only the token owner's rows.
create or replace function public.ai_feed(p_token text) returns json
language sql stable security definer set search_path = public as $$
  with f as (
    select user_id, timezone from public.ai_feeds
    where token = p_token and char_length(p_token) >= 32
  )
  select case when not exists (select 1 from f) then null else json_build_object(
    'timezone', (select timezone from f),
    'goals', coalesce((
      select json_agg(g) from public.goals g where g.user_id = (select user_id from f)), '[]'::json),
    'items', coalesce((
      select json_agg(i) from public.items i where i.user_id = (select user_id from f)), '[]'::json),
    'completions', coalesce((
      select json_agg(json_build_object('item_id', c.item_id, 'date', c.date, 'status', c.status, 'count', c.count))
      from public.completions c
      where c.user_id = (select user_id from f) and c.date >= current_date - 400), '[]'::json),
    'overrides', coalesce((
      select json_agg(json_build_object('item_id', o.item_id, 'from_date', o.from_date, 'to_date', o.to_date,
                                       'start_time', o.start_time, 'end_time', o.end_time))
      from public.overrides o where o.user_id = (select user_id from f)), '[]'::json)
  ) end;
$$;

revoke all on function public.ai_feed(text) from public;
grant execute on function public.ai_feed(text) to anon, authenticated;

-- =====================================================================
-- Push reminders: notifications even when the app is closed.
-- A scheduler (pg_cron below, set up separately) calls /api/cron/reminders
-- every minute; it sends Web Push messages with the service-role key.
-- =====================================================================
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  timezone   text not null default 'Asia/Seoul',
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own push select" on public.push_subscriptions;
drop policy if exists "own push insert" on public.push_subscriptions;
drop policy if exists "own push update" on public.push_subscriptions;
drop policy if exists "own push delete" on public.push_subscriptions;
create policy "own push select" on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy "own push insert" on public.push_subscriptions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own push update" on public.push_subscriptions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own push delete" on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Reminders already pushed (so each one is sent once). Only the server (service role) uses it.
create table if not exists public.reminder_pushes (
  key     text primary key, -- item_id|date|HH:MM
  sent_at timestamptz not null default now()
);
alter table public.reminder_pushes enable row level security;

-- Per-user preferences the server needs: when to send the evening 하루 요약 (null = off).
create table if not exists public.user_prefs (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  summary_time text check (summary_time ~ '^\d{2}:\d{2}$'),
  updated_at   timestamptz not null default now()
);
-- Screen settings (tabs, theme, font size, sort choices…), the same on every device.
alter table public.user_prefs add column if not exists ui jsonb;
alter table public.user_prefs enable row level security;
drop policy if exists "own prefs" on public.user_prefs;
create policy "own prefs" on public.user_prefs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.user_prefs to authenticated;
grant all on public.user_prefs to service_role;

-- ---------------------------------------------------------------------
-- 회고 리포트 (주간·월간·분기·연간): rule-based snapshot + rendered insights, one row per period.
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period_type   text not null check (period_type in ('weekly', 'monthly', 'quarterly', 'yearly')),
  period_key    text not null,
  auto_snapshot jsonb not null,
  insights      jsonb not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (user_id, period_type, period_key)
);
alter table public.reviews enable row level security;
drop policy if exists "own reviews" on public.reviews;
create policy "own reviews" on public.reviews for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.reviews to authenticated;
grant all on public.reviews to service_role;
