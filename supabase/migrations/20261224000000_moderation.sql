-- Moderación: sanciones (mute/kick/ban) y avisos globales (/aviso).

create table if not exists public.user_sanctions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('mute', 'kick', 'ban')),
  reason text not null default '' check (char_length(reason) <= 300),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  delivered_at timestamptz,
  revoked_at timestamptz
);

create table if not exists public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 3 and 500),
  kind text not null default 'info' check (kind in ('info', 'alerta', 'mantenimiento')),
  created_by uuid references public.profiles(id) on delete set null,
  author_apodo text not null default 'staff',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);

alter table public.user_sanctions enable row level security;
alter table public.broadcasts enable row level security;

drop policy if exists sanctions_select_own_or_staff on public.user_sanctions;
create policy sanctions_select_own_or_staff on public.user_sanctions
for select to authenticated using (auth.uid() = user_id or public.is_staff());

drop policy if exists broadcasts_select_auth on public.broadcasts;
create policy broadcasts_select_auth on public.broadcasts
for select to authenticated using (expires_at > now());

create index if not exists sanctions_user_idx on public.user_sanctions (user_id, created_at desc);
create index if not exists broadcasts_created_idx on public.broadcasts (created_at desc);

-- ¿La cuenta está silenciada / baneada ahora?
create or replace function public.is_muted(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_sanctions
    where user_id = p_uid and kind = 'mute' and revoked_at is null
      and (expires_at is null or expires_at > now())
  );
$$;

create or replace function public.is_banned(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_sanctions
    where user_id = p_uid and kind = 'ban' and revoked_at is null
      and (expires_at is null or expires_at > now())
  );
$$;

revoke all on function public.is_muted(uuid) from public;
revoke all on function public.is_banned(uuid) from public;
grant execute on function public.is_muted(uuid) to authenticated;
grant execute on function public.is_banned(uuid) to authenticated;

-- El chat no acepta mensajes de cuentas silenciadas o baneadas.
drop policy if exists messages_insert_own on public.chat_messages;
create policy messages_insert_own on public.chat_messages for insert to authenticated with check (
  auth.uid() = user_id
  and not public.is_muted(auth.uid())
  and not public.is_banned(auth.uid())
  and exists (
    select 1 from public.chat_channels c
    where c.id = channel_id and (c.min_plan is null or public.has_plan(c.min_plan))
  )
);

-- Sanción activa del usuario (la más severa) para mostrar en la app.
create or replace function public.my_active_sanction()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select to_jsonb(r) from (
    select s.id, s.kind, s.reason, s.expires_at, s.created_at,
           coalesce(p.apodo, 'staff') as author_apodo
    from public.user_sanctions s
    left join public.profiles p on p.id = s.created_by
    where s.user_id = auth.uid()
      and s.revoked_at is null
      and (s.expires_at is null or s.expires_at > now())
      and (s.kind <> 'kick' or s.delivered_at is null)
    order by case s.kind when 'ban' then 3 when 'kick' then 2 else 1 end desc, s.created_at desc
    limit 1
  ) r;
$$;

-- Un kick se muestra una sola vez.
create or replace function public.ack_sanction(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'sesión requerida';
  end if;
  update public.user_sanctions
  set delivered_at = now()
  where id = p_id and user_id = auth.uid() and delivered_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- Aplicar una sanción. Mod: mute/kick. Admin: además ban.
create or replace function public.moderate_user(p_apodo text, p_kind text, p_minutes integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.my_role();
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_target public.profiles;
  v_reason text := left(trim(coalesce(p_reason, '')), 300);
  v_minutes integer;
  v_expires timestamptz;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sesión requerida';
  end if;
  if v_role not in ('mod', 'admin') then
    raise exception 'solo moderadores o admin';
  end if;
  if v_kind not in ('mute', 'kick', 'ban') then
    raise exception 'acción inválida (mute, kick o ban)';
  end if;
  if v_kind = 'ban' and v_role <> 'admin' then
    raise exception 'solo admin puede banear';
  end if;
  select * into v_target from public.profiles where apodo = lower(trim(p_apodo)) limit 1;
  if v_target.id is null then
    raise exception 'usuario no encontrado';
  end if;
  if v_target.id = v_uid then
    raise exception 'no puedes sancionarte a ti mismo';
  end if;
  if v_target.role in ('mod', 'admin') and v_role <> 'admin' then
    raise exception 'solo admin puede sancionar al staff';
  end if;

  v_minutes := coalesce(p_minutes, 0);
  if v_kind = 'mute' then
    if v_minutes <= 0 then v_minutes := 30; end if;
    if v_minutes > 10080 then
      raise exception 'el mute máximo es 10080 minutos (7 días)';
    end if;
    v_expires := now() + make_interval(mins => v_minutes);
  elsif v_kind = 'kick' then
    v_expires := now() + interval '5 minutes';
  else
    v_expires := case when v_minutes > 0 then now() + make_interval(mins => v_minutes) else null end;
  end if;

  -- una sanción nueva reemplaza a las anteriores del mismo tipo
  update public.user_sanctions
  set revoked_at = now()
  where user_id = v_target.id and kind = v_kind and revoked_at is null;

  insert into public.user_sanctions(user_id, kind, reason, created_by, expires_at)
  values (v_target.id, v_kind, v_reason, v_uid, v_expires)
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id, 'apodo', v_target.apodo, 'kind', v_kind,
    'reason', v_reason, 'expires_at', v_expires
  );
end;
$$;

-- Quitar una sanción (staff).
create or replace function public.revoke_sanction(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_staff() then
    raise exception 'solo moderadores o admin';
  end if;
  update public.user_sanctions
  set revoked_at = now()
  where id = p_id and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- Vaciar un canal de chat (staff). Devuelve cuántos mensajes borró.
create or replace function public.purge_channel(p_channel_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if not public.is_staff() then
    raise exception 'solo moderadores o admin';
  end if;
  if p_channel_id is null then
    raise exception 'canal requerido';
  end if;
  delete from public.chat_messages where channel_id = p_channel_id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Aviso a todos los usuarios conectados (staff, 1 cada 15 s).
create or replace function public.broadcast_send(p_message text, p_kind text default 'info')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_msg text := trim(coalesce(p_message, ''));
  v_kind text := lower(trim(coalesce(p_kind, 'info')));
  v_apodo text;
  v_row public.broadcasts;
begin
  if not public.is_staff() then
    raise exception 'solo moderadores o admin';
  end if;
  if char_length(v_msg) < 3 or char_length(v_msg) > 500 then
    raise exception 'el aviso debe tener entre 3 y 500 caracteres';
  end if;
  if v_kind not in ('info', 'alerta', 'mantenimiento') then
    raise exception 'tipo de aviso inválido (info, alerta, mantenimiento)';
  end if;
  if exists (
    select 1 from public.broadcasts
    where created_by = v_uid and created_at > now() - interval '15 seconds'
  ) then
    raise exception 'espera unos segundos antes de enviar otro aviso';
  end if;
  select coalesce(apodo, 'staff') into v_apodo from public.profiles where id = v_uid;
  insert into public.broadcasts(message, kind, created_by, author_apodo)
  values (v_msg, v_kind, v_uid, coalesce(v_apodo, 'staff'))
  returning * into v_row;
  return jsonb_build_object(
    'id', v_row.id, 'message', v_row.message, 'kind', v_row.kind,
    'author_apodo', v_row.author_apodo, 'created_at', v_row.created_at
  );
end;
$$;

-- Avisos vigentes para el polling del cliente.
create or replace function public.list_broadcasts(p_limit integer default 5)
returns table (id uuid, message text, kind text, author_apodo text, created_at timestamptz, expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select b.id, b.message, b.kind, b.author_apodo, b.created_at, b.expires_at
  from public.broadcasts b
  where auth.uid() is not null and b.expires_at > now()
  order by b.created_at desc
  limit greatest(1, least(coalesce(p_limit, 5), 20));
$$;

revoke all on function public.my_active_sanction() from public;
revoke all on function public.ack_sanction(uuid) from public;
revoke all on function public.moderate_user(text, text, integer, text) from public;
revoke all on function public.revoke_sanction(uuid) from public;
revoke all on function public.purge_channel(uuid) from public;
revoke all on function public.broadcast_send(text, text) from public;
revoke all on function public.list_broadcasts(integer) from public;
grant execute on function public.my_active_sanction() to authenticated;
grant execute on function public.ack_sanction(uuid) to authenticated;
grant execute on function public.moderate_user(text, text, integer, text) to authenticated;
grant execute on function public.revoke_sanction(uuid) to authenticated;
grant execute on function public.purge_channel(uuid) to authenticated;
grant execute on function public.broadcast_send(text, text) to authenticated;
grant execute on function public.list_broadcasts(integer) to authenticated;
