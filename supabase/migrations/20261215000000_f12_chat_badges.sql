-- Badges de autor en el chat (admin / pro) sin exponer la tabla profiles.

alter table public.profiles
  add column if not exists role text not null default 'user' check (role in ('user', 'admin'));

alter table public.chat_messages
  add column if not exists author_apodo text not null default 'anon',
  add column if not exists author_badge text not null default '';

create or replace function public.chat_message_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_apodo text;
  v_role text;
  v_badge text := '';
begin
  select apodo, role into v_apodo, v_role from public.profiles where id = new.user_id;
  new.author_apodo := coalesce(v_apodo, 'anon');
  if v_role = 'admin' then
    v_badge := 'admin';
  elsif exists (
    select 1
    from public.subscriptions s
    join public.plans p on p.slug = s.plan_slug
    where s.user_id = new.user_id
      and s.status = 'active'
      and (s.expires_at is null or s.expires_at > now())
      and p.position >= 1
  ) then
    v_badge := 'pro';
  end if;
  new.author_badge := v_badge;
  return new;
end;
$$;

drop trigger if exists chat_message_author on public.chat_messages;
create trigger chat_message_author
before insert on public.chat_messages
for each row execute function public.chat_message_author();

-- backfill de mensajes existentes
update public.chat_messages m
set author_apodo = coalesce(p.apodo, 'anon'),
    author_badge = case when p.role = 'admin' then 'admin' else m.author_badge end
from public.profiles p
where p.id = m.user_id and (m.author_apodo = 'anon' or m.author_badge = '');
