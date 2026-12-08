-- Intensidad ajustable del nombre neon (1 suave, 2 normal, 3 fuerte).

alter table public.profiles
  add column if not exists name_glow smallint not null default 2
  check (name_glow between 1 and 3);

alter table public.chat_messages
  add column if not exists author_name_glow smallint not null default 2;

create or replace function public.chat_message_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_apodo text;
  v_role text;
  v_effect text;
  v_glow smallint;
  v_badge text := '';
begin
  select apodo, role, name_effect, name_glow into v_apodo, v_role, v_effect, v_glow
  from public.profiles where id = new.user_id;

  new.author_apodo := coalesce(v_apodo, 'anon');

  if v_role = 'admin' then
    v_badge := 'admin';
  elsif v_role = 'mod' then
    v_badge := 'mod';
  elsif public.has_active_paid_plan(new.user_id) then
    v_badge := 'pro';
  end if;

  if public.has_active_paid_plan(new.user_id) or v_role = 'admin' then
    new.author_name_effect := coalesce(v_effect, 'none');
    new.author_name_glow := coalesce(v_glow, 2);
  else
    new.author_name_effect := 'none';
    new.author_name_glow := 2;
  end if;

  new.author_badge := v_badge;
  return new;
end;
$$;

drop trigger if exists chat_message_author on public.chat_messages;
create trigger chat_message_author
before insert on public.chat_messages
for each row execute function public.chat_message_author();

-- Intensidad del neon; solo PRO (o admin para probar).
create or replace function public.set_name_glow(p_glow integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  if p_glow is null or p_glow < 1 or p_glow > 3 then
    raise exception 'intensidad inválida (1 a 3)';
  end if;
  if not public.has_active_paid_plan(v_uid) and not public.is_admin() then
    raise exception 'la intensidad del neon requiere plan pro';
  end if;
  update public.profiles set name_glow = p_glow where id = v_uid;
  return jsonb_build_object('name_glow', p_glow);
end;
$$;

create or replace function public.my_name_glow()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select name_glow::integer from public.profiles where id = auth.uid()), 2);
$$;

revoke all on function public.set_name_glow(integer) from public;
revoke all on function public.my_name_glow() from public;
grant execute on function public.set_name_glow(integer) to authenticated;
grant execute on function public.my_name_glow() to authenticated;
