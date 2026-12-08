-- Anuncios de la comunidad (hackathons, eventos, noticias). Los publica el admin.

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) between 3 and 4000),
  kind text not null default 'noticia' check (kind in ('hackathon', 'evento', 'noticia', 'comunidad')),
  url text not null default '' check (url = '' or url ~* '^https?://'),
  created_by uuid references auth.users(id) on delete set null,
  author_apodo text not null default 'equipo',
  created_at timestamptz not null default now()
);

alter table public.announcements enable row level security;

drop policy if exists announcements_select_auth on public.announcements;
create policy announcements_select_auth on public.announcements
for select to authenticated using (true);

drop policy if exists announcements_insert_admin on public.announcements;
create policy announcements_insert_admin on public.announcements
for insert to authenticated with check (public.is_admin());

drop policy if exists announcements_delete_admin on public.announcements;
create policy announcements_delete_admin on public.announcements
for delete to authenticated using (public.is_admin());

create or replace function public.announcement_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.created_by := auth.uid();
  select coalesce(apodo, 'equipo') into new.author_apodo
  from public.profiles where id = auth.uid();
  return new;
end;
$$;

drop trigger if exists announcement_author on public.announcements;
create trigger announcement_author
before insert on public.announcements
for each row execute function public.announcement_author();

create index if not exists announcements_created_idx on public.announcements (created_at desc);
