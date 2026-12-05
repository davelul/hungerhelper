-- Hunger Helper shared storage.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Everyone can read. Only signed-in users can add, change or delete.

create table if not exists public.markers (
  id uuid primary key default gen_random_uuid(),
  map_id text not null,
  x double precision not null,
  y double precision not null,
  category_id text not null,
  title text not null default '',
  spawn_chance numeric,
  notes text not null default '',
  loot jsonb not null default '[]'::jsonb,
  media jsonb not null default '[]'::jsonb,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists markers_map_id_idx on public.markers (map_id);

create table if not exists public.category_loot (
  category_id text primary key,
  loot jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists markers_touch on public.markers;
create trigger markers_touch before update on public.markers
  for each row execute function public.touch_updated_at();

drop trigger if exists category_loot_touch on public.category_loot;
create trigger category_loot_touch before update on public.category_loot
  for each row execute function public.touch_updated_at();

-- New Supabase projects do not open tables to the API by default, so grant access here.
-- Row level security below still decides what each role may actually do.
grant usage on schema public to anon, authenticated;
grant select on public.markers, public.category_loot to anon, authenticated;
grant insert, update, delete on public.markers to authenticated;
grant insert, update on public.category_loot to authenticated;

alter table public.markers enable row level security;
alter table public.category_loot enable row level security;

drop policy if exists "markers are public" on public.markers;
create policy "markers are public" on public.markers
  for select to anon, authenticated using (true);

drop policy if exists "members add markers" on public.markers;
create policy "members add markers" on public.markers
  for insert to authenticated with check (true);

drop policy if exists "members change markers" on public.markers;
create policy "members change markers" on public.markers
  for update to authenticated using (true) with check (true);

drop policy if exists "members delete markers" on public.markers;
create policy "members delete markers" on public.markers
  for delete to authenticated using (true);

drop policy if exists "loot is public" on public.category_loot;
create policy "loot is public" on public.category_loot
  for select to anon, authenticated using (true);

drop policy if exists "members add loot" on public.category_loot;
create policy "members add loot" on public.category_loot
  for insert to authenticated with check (true);

drop policy if exists "members change loot" on public.category_loot;
create policy "members change loot" on public.category_loot
  for update to authenticated using (true) with check (true);

-- Live updates, so friends see new points without reloading.
do $$
begin
  alter publication supabase_realtime add table public.markers;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.category_loot;
exception when duplicate_object then null;
end $$;

-- Public bucket for screenshots and clips (50 MB per file).
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists "media is public" on storage.objects;
create policy "media is public" on storage.objects
  for select to anon, authenticated using (bucket_id = 'media');

drop policy if exists "members upload media" on storage.objects;
create policy "members upload media" on storage.objects
  for insert to authenticated with check (bucket_id = 'media');

drop policy if exists "members delete media" on storage.objects;
create policy "members delete media" on storage.objects
  for delete to authenticated using (bucket_id = 'media');
