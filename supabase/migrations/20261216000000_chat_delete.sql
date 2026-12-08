-- Los usuarios pueden borrar sus propios mensajes del chat.

drop policy if exists messages_delete_own on public.chat_messages;
create policy messages_delete_own on public.chat_messages
for delete to authenticated using (auth.uid() = user_id);
