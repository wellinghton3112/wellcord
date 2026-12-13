-- VOZ: sessões abandonadas + permissões de voice_calls. Idempotente.
-- Rode depois de supabase-voice.sql, supabase-voice-call.sql e supabase-security-hardening.sql.
--
-- 1) voice_sessions.last_seen: o app manda um "batimento" a cada 45s enquanto
--    está na chamada. Sessão sem batimento há mais de 2 min (aba fechada à
--    força, queda de energia) é removida por voice_prune() e some das listas.
-- 2) voice_calls: antes qualquer usuário logado podia criar/alterar o início
--    da chamada de qualquer canal. Agora só quem pode ver o canal.

alter table voice_sessions add column if not exists last_seen timestamptz not null default now();
create index if not exists voice_sessions_last_seen_idx on voice_sessions (last_seen);

-- Quem pode ver/usar a voz de um canal: membro do servidor (ou servidor sem
-- membros registrados, mesmo critério das demais policies).
create or replace function public.can_use_voice_channel(p_channel uuid)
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
revoke all on function public.can_use_voice_channel(uuid) from public;
grant execute on function public.can_use_voice_channel(uuid) to authenticated;

drop policy if exists "voice_calls select" on voice_calls;
drop policy if exists "voice_calls insert" on voice_calls;
drop policy if exists "voice_calls update" on voice_calls;
drop policy if exists "voice_calls delete" on voice_calls;

create policy "voice_calls select" on voice_calls for select
  using (auth.role() = 'authenticated' and can_use_voice_channel(channel_id));
create policy "voice_calls insert" on voice_calls for insert
  with check (auth.role() = 'authenticated' and can_use_voice_channel(channel_id));
create policy "voice_calls update" on voice_calls for update
  using (auth.role() = 'authenticated' and can_use_voice_channel(channel_id))
  with check (auth.role() = 'authenticated' and can_use_voice_channel(channel_id));
-- Apagar a chamada só quando não resta ninguém nela
create policy "voice_calls delete" on voice_calls for delete
  using (
    auth.role() = 'authenticated'
    and can_use_voice_channel(channel_id)
    and not exists (select 1 from voice_sessions vs where vs.channel_id = voice_calls.channel_id)
  );

-- Remove sessões sem batimento (de um canal, ou de todos com p_channel nulo)
-- e encerra chamadas que ficaram vazias.
create or replace function public.voice_prune(p_channel uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  if p_channel is not null and not can_use_voice_channel(p_channel) then
    return 0;
  end if;

  delete from voice_sessions
  where last_seen < now() - interval '2 minutes'
    and (p_channel is null or channel_id = p_channel);
  get diagnostics n = row_count;

  delete from voice_calls vc
  where (p_channel is null or vc.channel_id = p_channel)
    and not exists (select 1 from voice_sessions vs where vs.channel_id = vc.channel_id);

  return n;
end;
$$;
revoke all on function public.voice_prune(uuid) from public;
grant execute on function public.voice_prune(uuid) to authenticated;
