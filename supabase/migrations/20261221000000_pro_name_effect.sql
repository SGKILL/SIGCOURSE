-- Efecto neon en el nombre para usuarios PRO y badges de moderador.

alter table public.profiles
  add column if not exists name_effect text not null default 'none'
  check (name_effect in ('none', 'neon'));

alter table public.chat_messages
  add column if not exists author_name_effect text not null default 'none';

create or replace function public.has_active_paid_plan(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.subscriptions s
    join public.plans p on p.slug = s.plan_slug
    where s.user_id = p_uid
      and s.status = 'active'
      and (s.expires_at is null or s.expires_at > now())
      and p.price_cents > 0
  );
$$;

revoke all on function public.has_active_paid_plan(uuid) from public;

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
  v_badge text := '';
begin
  select apodo, role, name_effect into v_apodo, v_role, v_effect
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
  else
    new.author_name_effect := 'none';
  end if;

  new.author_badge := v_badge;
  return new;
end;
$$;

-- El trigger ya se recrea en esta migración con el soporte de mod/neon.
drop trigger if exists chat_message_author on public.chat_messages;
create trigger chat_message_author
before insert on public.chat_messages
for each row execute function public.chat_message_author();

-- Preferencia del nombre neon; solo PRO (o admin para probar).
create or replace function public.set_name_effect(p_effect text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_effect text := lower(trim(coalesce(p_effect, '')));
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  if v_effect not in ('none', 'neon') then
    raise exception 'efecto inválido';
  end if;
  if v_effect = 'neon'
     and not public.has_active_paid_plan(v_uid)
     and not public.is_admin() then
    raise exception 'el nombre neon requiere plan pro';
  end if;
  update public.profiles set name_effect = v_effect where id = v_uid;
  return jsonb_build_object('name_effect', v_effect);
end;
$$;

create or replace function public.my_name_effect()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select name_effect from public.profiles where id = auth.uid()), 'none');
$$;

revoke all on function public.set_name_effect(text) from public;
revoke all on function public.my_name_effect() from public;
grant execute on function public.set_name_effect(text) to authenticated;
grant execute on function public.my_name_effect() to authenticated;
