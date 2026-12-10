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

-- ---------------------------------------------------------------------
-- Items (Todos & Habits share one table; `kind` tells them apart)
-- ---------------------------------------------------------------------
create table if not exists public.items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('todo', 'habit')),
  title         text not null check (char_length(title) between 1 and 300),
  note          text,
  goal_id       uuid references public.goals (id) on delete set null,
  date          date not null default current_date,      -- due date / recurrence start
  recurrence    text not null default 'none'
                check (recurrence in ('none', 'daily', 'weekdays', 'custom', 'weekly', 'monthly')),
  recur_days    smallint[] not null default '{}',         -- 0=Sun … 6=Sat (for 'custom')
  end_date      date,                                     -- optional end of recurrence
  start_time    time,                                     -- optional time span
  end_time      time,
  reminder_time time,                                     -- optional reminder
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint items_time_span check (end_time is null or start_time is null or end_time > start_time)
);
create index if not exists items_user_idx on public.items (user_id);
create index if not exists items_goal_idx on public.items (goal_id);

-- ---------------------------------------------------------------------
-- Completions: one row per (item, date) that was checked off
-- ---------------------------------------------------------------------
create table if not exists public.completions (
  item_id    uuid not null references public.items (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date       date not null,
  created_at timestamptz not null default now(),
  primary key (item_id, date)
);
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

-- A goal linked to an item must belong to the same user.
create or replace function public.check_item_goal_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.goal_id is not null and not exists (
    select 1 from public.goals g where g.id = new.goal_id and g.user_id = new.user_id
  ) then
    raise exception 'goal does not belong to user';
  end if;
  return new;
end $$;

drop trigger if exists items_goal_owner on public.items;
create trigger items_goal_owner before insert or update of goal_id on public.items
  for each row execute function public.check_item_goal_owner();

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
