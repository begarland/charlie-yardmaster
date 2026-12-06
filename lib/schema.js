// Raise SCHEMA_VERSION whenever SCHEMA changes, so a running server applies it.
export const SCHEMA_VERSION = 2;

export const SCHEMA = `
-- One household. The parent password and the letter-car setting live here.
create table if not exists settings (key text primary key, value jsonb not null);
create table if not exists kids (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  avatar text not null default '🚂',
  link_token text unique,
  prefs jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists sessions (
  token_hash text primary key,
  role text not null,                 -- 'parent' or 'kid'
  kid_id uuid references kids(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists attempts (key text not null, at timestamptz not null default now());
create index if not exists attempts_key_at on attempts (key, at);
-- Pictures of the family's own engines and cars, shrunk on the device before upload.
create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create table if not exists engines (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  photo_id uuid references photos(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
-- Kinds of cars (box car, log car...). count = how many the family owns; cargo = [{name, emoji}]; prep = 'in' or 'on'.
create table if not exists car_types (
  id text primary key,
  name text not null,
  emoji text not null default '🚃',
  count integer not null default 1,
  cargo jsonb not null default '[]',
  prep text not null default 'in',
  photo_id uuid references photos(id) on delete set null,
  active boolean not null default true,
  sort integer not null default 0
);
-- Stops on the map. places = named spots in that city, like "Grammy's Bakery".
create table if not exists cities (
  id serial primary key,
  name text not null unique,
  places jsonb not null default '[]',
  active boolean not null default true
);
-- Every job a kid is given. status: open, done or skipped.
create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  kid_id uuid not null references kids(id) on delete cascade,
  status text not null default 'open',
  engine_id uuid references engines(id) on delete set null,
  engine_name text,
  from_city text not null, from_place text,
  to_city text not null, to_place text,
  cars jsonb not null,
  word text,
  words jsonb not null,               -- the instructions as tokens, for reading aloud word by word
  text text not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists jobs_kid_time on jobs (kid_id, created_at desc);

-- Version 2: plane mode. Planes sit beside engines, airports beside train cities, and each job has a mode.
alter table engines add column if not exists kind text not null default 'train';
alter table cities add column if not exists kind text not null default 'train';
alter table cities add column if not exists code text;
alter table cities drop constraint if exists cities_name_key;
create unique index if not exists cities_kind_name on cities (kind, name);
alter table jobs add column if not exists mode text not null default 'train';
alter table jobs add column if not exists flight jsonb;
`;
