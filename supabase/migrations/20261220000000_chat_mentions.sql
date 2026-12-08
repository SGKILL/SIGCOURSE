-- Menciones @usuario en el chat: notificación in-app con el canal donde ocurrió.

create table if not exists public.chat_mentions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  channel_id uuid not null references public.chat_channels(id) on delete cascade,
  mentioned_user_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (message_id, mentioned_user_id)
);

alter table public.chat_mentions enable row level security;
-- Sin políticas: solo el trigger y las RPC (security definer) tocan la tabla.
revoke all on public.chat_mentions from anon, authenticated;

create or replace function public.chat_message_mentions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
  v_uid uuid;
begin
  if position('@' in new.body) = 0 then
    return new;
  end if;
  for v_token in
    select distinct lower(m[1])
    from regexp_matches(new.body, '@([a-zA-Z0-9_-]{3,20})', 'g') as m
  loop
    select id into v_uid from public.profiles where apodo = v_token limit 1;
    if v_uid is not null and v_uid <> new.user_id then
      insert into public.chat_mentions(message_id, channel_id, mentioned_user_id, created_by)
      values (new.id, new.channel_id, v_uid, new.user_id)
      on conflict do nothing;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists chat_message_mentions on public.chat_messages;
create trigger chat_message_mentions
after insert on public.chat_messages
for each row execute function public.chat_message_mentions();

create or replace function public.list_my_mentions(p_limit integer default 20)
returns table (
  id uuid,
  message_id uuid,
  channel_id uuid,
  channel_slug text,
  channel_name text,
  author_apodo text,
  body text,
  created_at timestamptz,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, m.message_id, m.channel_id, c.slug, c.name,
         coalesce(msg.author_apodo, 'anon'), left(msg.body, 240),
         m.created_at, m.read_at
  from public.chat_mentions m
  join public.chat_messages msg on msg.id = m.message_id
  join public.chat_channels c on c.id = m.channel_id
  where m.mentioned_user_id = auth.uid()
  order by m.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.mark_mentions_read(p_ids uuid[])
returns integer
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
  update public.chat_mentions
  set read_at = now()
  where mentioned_user_id = auth.uid()
    and id = any(p_ids)
    and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.list_my_mentions(integer) from public;
revoke all on function public.mark_mentions_read(uuid[]) from public;
grant execute on function public.list_my_mentions(integer) to authenticated;
grant execute on function public.mark_mentions_read(uuid[]) to authenticated;

create index if not exists chat_mentions_user_idx on public.chat_mentions (mentioned_user_id, created_at desc);
