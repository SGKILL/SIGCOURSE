-- SIGCOURSE schema (reconstrucción mínima para F1/F2)
-- Aplicar en Supabase SQL Editor.

create extension if not exists pgcrypto;
create extension if not exists citext;

-- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  apellido text not null,
  pais char(2) not null,
  apodo citext not null unique,
  email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- terms
create table if not exists public.terms_versions (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  body_md text not null,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  version_id uuid not null references public.terms_versions(id) on delete cascade,
  accepted_at timestamptz not null default now(),
  app_version text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, version_id)
);

-- catalog
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null default 'General',
  difficulty text not null default 'beginner',
  lang text not null default 'ES',
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  position integer not null default 0,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid not null references public.modules(id) on delete cascade,
  position integer not null default 0,
  title text not null,
  kind text not null default 'video',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lesson_sources (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons(id) on delete cascade,
  source_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  started_at timestamptz not null default now(),
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, course_id)
);

create table if not exists public.progress_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete cascade,
  lesson_id uuid references public.lessons(id) on delete cascade,
  kind text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  granted boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, kind)
);

create table if not exists public.session_heartbeats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  meta jsonb not null default '{}'::jsonb
);

create table if not exists public.apodo_lookup_events (
  id uuid primary key default gen_random_uuid(),
  apodo citext not null,
  found boolean not null default false,
  created_at timestamptz not null default now()
);

-- RLS
alter table public.profiles enable row level security;
alter table public.terms_versions enable row level security;
alter table public.terms_acceptances enable row level security;
alter table public.courses enable row level security;
alter table public.modules enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_sources enable row level security;
alter table public.enrollments enable row level security;
alter table public.progress_events enable row level security;
alter table public.consents enable row level security;
alter table public.session_heartbeats enable row level security;
alter table public.apodo_lookup_events enable row level security;

-- profiles: owner only
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select using (auth.uid() = id);
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert with check (auth.uid() = id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update using (auth.uid() = id);

-- terms: readable by authenticated, acceptances owner only
drop policy if exists terms_versions_read on public.terms_versions;
create policy terms_versions_read on public.terms_versions for select to anon, authenticated using (true);
drop policy if exists terms_acceptances_select_own on public.terms_acceptances;
create policy terms_acceptances_select_own on public.terms_acceptances for select using (auth.uid() = user_id);
drop policy if exists terms_acceptances_insert_own on public.terms_acceptances;
create policy terms_acceptances_insert_own on public.terms_acceptances for insert with check (auth.uid() = user_id);

-- catalog: readable by authenticated
drop policy if exists courses_read_auth on public.courses;
create policy courses_read_auth on public.courses for select to authenticated using (true);
drop policy if exists modules_read_auth on public.modules;
create policy modules_read_auth on public.modules for select to authenticated using (true);
drop policy if exists lessons_read_auth on public.lessons;
create policy lessons_read_auth on public.lessons for select to authenticated using (true);

-- lesson_sources: NO direct client access
-- (no select policy)

-- enrollments: owner only
drop policy if exists enrollments_select_own on public.enrollments;
create policy enrollments_select_own on public.enrollments for select using (auth.uid() = user_id);
drop policy if exists enrollments_insert_own on public.enrollments;
create policy enrollments_insert_own on public.enrollments for insert with check (auth.uid() = user_id);
drop policy if exists enrollments_update_own on public.enrollments;
create policy enrollments_update_own on public.enrollments for update using (auth.uid() = user_id);

-- progress/consents/heartbeats: owner only
drop policy if exists progress_select_own on public.progress_events;
create policy progress_select_own on public.progress_events for select using (auth.uid() = user_id);
drop policy if exists progress_insert_own on public.progress_events;
create policy progress_insert_own on public.progress_events for insert with check (auth.uid() = user_id);

drop policy if exists consents_select_own on public.consents;
create policy consents_select_own on public.consents for select using (auth.uid() = user_id);
drop policy if exists consents_insert_own on public.consents;
create policy consents_insert_own on public.consents for insert with check (auth.uid() = user_id);
drop policy if exists consents_update_own on public.consents;
create policy consents_update_own on public.consents for update using (auth.uid() = user_id);

drop policy if exists heartbeats_select_own on public.session_heartbeats;
create policy heartbeats_select_own on public.session_heartbeats for select using (auth.uid() = user_id);
drop policy if exists heartbeats_insert_own on public.session_heartbeats;
create policy heartbeats_insert_own on public.session_heartbeats for insert with check (auth.uid() = user_id);

-- apodo lookup events: insert only (no select policy)
drop policy if exists apodo_lookup_insert on public.apodo_lookup_events;
create policy apodo_lookup_insert on public.apodo_lookup_events for insert to anon, authenticated with check (true);

-- RPC: resolve_apodo (returns email for login; callable by anon)
create or replace function public.resolve_apodo(p_apodo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  select email into v_email from public.profiles where apodo = lower(trim(p_apodo));
  insert into public.apodo_lookup_events(apodo, found) values (lower(trim(p_apodo)), v_email is not null);
  return v_email;
end;
$$;

revoke all on function public.resolve_apodo(text) from public;
grant execute on function public.resolve_apodo(text) to anon, authenticated;

-- seed terms v1
insert into public.terms_versions(version, body_md)
values (1, '# Términos y Condiciones SIGCOURSE

Al usar SIGCOURSE aceptás usar la plataforma de forma ética y legal, solo en entornos autorizados.
El contenido es educativo. No está permitido usar lo aprendido para actividades no autorizadas.')
on conflict (version) do nothing;
