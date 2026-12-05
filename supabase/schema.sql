-- NEONARENA by GamerDAC: Supabase foundation schema
-- Run once in Supabase Dashboard > SQL Editor > New query.
-- IMPORTANT: RLS is enabled and there are intentionally NO client write policies.
-- The game server will access these tables with a server-only Supabase secret key.

create extension if not exists pgcrypto;

create table if not exists public.player_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint player_profiles_username_length check (
    username is null or (char_length(username) between 3 and 16)
  ),
  constraint player_profiles_username_chars check (
    username is null or username ~ '^[A-Za-z0-9 _-]+$'
  )
);

create unique index if not exists player_profiles_username_ci_unique
  on public.player_profiles (lower(username))
  where username is not null;

create table if not exists public.player_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins bigint not null default 0 check (coins >= 0),
  total_xp bigint not null default 0 check (total_xp >= 0),
  career_profile jsonb not null default '{}'::jsonb,
  world_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.monthly_playtime (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  minutes_used integer not null default 0 check (minutes_used between 0 and 30000),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_start)
);

create table if not exists public.player_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'Policy violation',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by text not null default 'system'
);

create index if not exists player_bans_user_expiry_idx
  on public.player_bans (user_id, expires_at desc);

create table if not exists public.security_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists security_events_user_created_idx
  on public.security_events (user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists player_profiles_set_updated_at on public.player_profiles;
create trigger player_profiles_set_updated_at
before update on public.player_profiles
for each row execute function public.set_updated_at();

drop trigger if exists player_saves_set_updated_at on public.player_saves;
create trigger player_saves_set_updated_at
before update on public.player_saves
for each row execute function public.set_updated_at();

drop trigger if exists monthly_playtime_set_updated_at on public.monthly_playtime;
create trigger monthly_playtime_set_updated_at
before update on public.monthly_playtime
for each row execute function public.set_updated_at();

-- Create a blank profile and save row automatically for every new Supabase Auth user.
create or replace function public.handle_new_neonarena_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.player_profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.player_saves (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_neonarena on auth.users;
create trigger on_auth_user_created_neonarena
after insert on auth.users
for each row execute function public.handle_new_neonarena_user();

-- Lock all tables away from browser-side reads/writes by default.
-- The Node game server will use the Supabase secret key stored only in Render Environment.
alter table public.player_profiles enable row level security;
alter table public.player_saves enable row level security;
alter table public.monthly_playtime enable row level security;
alter table public.player_bans enable row level security;
alter table public.security_events enable row level security;

revoke all on public.player_profiles from anon, authenticated;
revoke all on public.player_saves from anon, authenticated;
revoke all on public.monthly_playtime from anon, authenticated;
revoke all on public.player_bans from anon, authenticated;
revoke all on public.security_events from anon, authenticated;

-- No client policies are created intentionally. Never expose the service/secret key in the browser.


-- NEONARENA Friends and private messages. Run this updated schema in Supabase SQL Editor.
create table if not exists public.player_friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  constraint player_friendships_not_self check (requester_id <> addressee_id),
  constraint player_friendships_pair_unique unique (requester_id,addressee_id)
);
create index if not exists player_friendships_addressee_idx on public.player_friendships(addressee_id,status);
create table if not exists public.player_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists player_messages_pair_created_idx on public.player_messages(sender_id,recipient_id,created_at desc);
create index if not exists player_messages_recipient_created_idx on public.player_messages(recipient_id,created_at desc);
alter table public.player_friendships enable row level security;
alter table public.player_messages enable row level security;
revoke all on public.player_friendships from anon,authenticated;
revoke all on public.player_messages from anon,authenticated;


-- NEONARENA daily login streaks. Server-only access via the Supabase secret key.
create table if not exists public.player_daily_streaks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  current_streak integer not null default 0 check (current_streak >= 0),
  best_streak integer not null default 0 check (best_streak >= 0),
  last_claim_date date,
  updated_at timestamptz not null default now()
);
alter table public.player_daily_streaks enable row level security;
revoke all on public.player_daily_streaks from anon, authenticated;
grant all privileges on table public.player_daily_streaks to service_role;
