-- DMs, amizades e enquetes: fecha brechas de RLS. Idempotente.
-- Rode depois de supabase-voice-hardening.sql.
--
-- 1) dm_messages: a policy "for all" deixava um participante editar/apagar a
--    mensagem do OUTRO e enviar mensagem com sender_id de outra pessoa.
-- 2) dm_conversations: qualquer participante podia apagar a conversa inteira
--    (para os dois). O app cria conversas só via get_or_create_dm (RPC).
-- 3) friend_requests: dava para inserir já com status 'accepted' e virar
--    "amigo" de alguém à força.
-- 4) poll_votes: votos eram visíveis para qualquer logado (de qualquer
--    servidor) e dava para votar em opção de outra enquete.

-- Quem pode ver um canal de texto/voz (membro do servidor)
create or replace function public.can_see_channel(p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from channels c
    where c.id = p_channel
      and (not server_has_members(c.server_id) or is_server_member(c.server_id))
  );
$$;
revoke all on function public.can_see_channel(uuid) from public;
grant execute on function public.can_see_channel(uuid) to authenticated;

-- 1) dm_messages
drop policy if exists "dm_messages para participantes" on dm_messages;
drop policy if exists "dm_messages select" on dm_messages;
drop policy if exists "dm_messages insert" on dm_messages;
drop policy if exists "dm_messages update" on dm_messages;
drop policy if exists "dm_messages delete" on dm_messages;

create policy "dm_messages select" on dm_messages for select
  using (is_dm_participant(conversation_id));
create policy "dm_messages insert" on dm_messages for insert
  with check (sender_id = auth.uid() and is_dm_participant(conversation_id));
create policy "dm_messages update" on dm_messages for update
  using (sender_id = auth.uid() and is_dm_participant(conversation_id))
  with check (sender_id = auth.uid() and is_dm_participant(conversation_id));
create policy "dm_messages delete" on dm_messages for delete
  using (sender_id = auth.uid() and is_dm_participant(conversation_id));

-- Edição não pode mover a mensagem de conversa nem mudar data/remetente
create or replace function public.dm_messages_guard()
returns trigger
language plpgsql
as $$
begin
  new.conversation_id := old.conversation_id;
  new.sender_id := old.sender_id;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists dm_messages_guard on dm_messages;
create trigger dm_messages_guard before update on dm_messages
  for each row execute function public.dm_messages_guard();

-- 2) dm_conversations: só leitura pelo cliente
drop policy if exists "criar dm_conversations" on dm_conversations;
drop policy if exists "dm_conversations update" on dm_conversations;
drop policy if exists "dm_conversations delete" on dm_conversations;

-- 3) friend_requests: pedido nasce pendente
drop policy if exists "friends insert" on friend_requests;
create policy "friends insert" on friend_requests for insert
  with check (auth.uid() = from_user and status = 'pending');
drop policy if exists "friends update" on friend_requests;
create policy "friends update" on friend_requests for update
  using (auth.uid() = to_user)
  with check (auth.uid() = to_user and status in ('pending', 'accepted'));

-- 4) poll_votes
drop policy if exists "poll_votes select" on poll_votes;
drop policy if exists "poll_votes insert" on poll_votes;
drop policy if exists "poll_votes update" on poll_votes;

create policy "poll_votes select" on poll_votes for select
  using (exists (select 1 from polls p where p.id = poll_votes.poll_id and can_see_channel(p.channel_id)));
create policy "poll_votes insert" on poll_votes for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from poll_options o join polls p on p.id = o.poll_id
      where o.id = poll_votes.option_id and o.poll_id = poll_votes.poll_id and can_see_channel(p.channel_id)
    )
  );
create policy "poll_votes update" on poll_votes for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from poll_options o join polls p on p.id = o.poll_id
      where o.id = poll_votes.option_id and o.poll_id = poll_votes.poll_id and can_see_channel(p.channel_id)
    )
  );
