-- Roles de staff (moderador / admin) y permisos de moderación.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('user', 'mod', 'admin'));

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('mod', 'admin')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'user');
$$;

revoke all on function public.is_staff() from public;
revoke all on function public.is_admin() from public;
revoke all on function public.my_role() from public;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_role() to authenticated;

-- Moderadores y admins pueden borrar cualquier mensaje del chat.
drop policy if exists messages_delete_own on public.chat_messages;
drop policy if exists messages_delete_staff on public.chat_messages;
create policy messages_delete_staff on public.chat_messages
for delete to authenticated using (auth.uid() = user_id or public.is_staff());

-- El staff puede leer los reportes de la comunidad.
drop policy if exists reports_select_staff on public.reports;
create policy reports_select_staff on public.reports
for select to authenticated using (public.is_staff());

-- Nadie puede autoasignarse un rol desde el cliente.
create or replace function public.profiles_guard_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and coalesce(auth.uid()::text, '') <> ''
     and not public.is_admin() then
    raise exception 'no autorizado para cambiar el rol';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role
before update on public.profiles
for each row execute function public.profiles_guard_role();
