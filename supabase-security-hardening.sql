-- SECURITY HARDENING: fecha brechas de permissão encontradas na auditoria
-- das políticas RLS em produção, e faz as permissões de CARGO valerem no banco
-- (antes só existiam na interface). Idempotente.
-- Rode DEPOIS de supabase-roles.sql, supabase-bans.sql e supabase-dm*.sql.

-- ============================================================
-- 1. MENSAGENS: ninguém posta/edita em nome de outro usuário
-- ============================================================
-- Antes o INSERT não exigia user_id = auth.uid(): qualquer membro podia
-- publicar mensagens com o id e o nome de outra pessoa.
DROP POLICY IF EXISTS "messages insert" ON messages;
CREATE POLICY "messages insert" ON messages FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM channels c
      WHERE c.id = messages.channel_id
      AND ((NOT server_has_members(c.server_id)) OR is_server_member(c.server_id))
    )
  );

-- Autor, dono do servidor ou cargo com manage_messages
DROP POLICY IF EXISTS "messages update" ON messages;
CREATE POLICY "messages update" ON messages FOR UPDATE
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM channels c JOIN servers s ON s.id = c.server_id
      WHERE c.id = messages.channel_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_messages'))
    )
  );

DROP POLICY IF EXISTS "messages delete" ON messages;
CREATE POLICY "messages delete" ON messages FOR DELETE
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM channels c JOIN servers s ON s.id = c.server_id
      WHERE c.id = messages.channel_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_messages'))
    )
  );

-- Nome/avatar vêm do perfil (não do que o cliente manda) e, numa edição,
-- só o conteúdo muda: autor, canal, nome e data ficam como estavam.
CREATE OR REPLACE FUNCTION messages_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p_username text;
  p_avatar text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.user_id IS NOT NULL THEN
      SELECT username, avatar INTO p_username, p_avatar FROM profiles WHERE id = NEW.user_id;
      IF p_username IS NOT NULL THEN NEW.username := p_username; END IF;
      IF p_avatar IS NOT NULL THEN NEW.avatar := p_avatar; END IF;
    END IF;
    RETURN NEW;
  END IF;
  NEW.user_id := OLD.user_id;
  NEW.channel_id := OLD.channel_id;
  NEW.username := OLD.username;
  NEW.avatar := OLD.avatar;
  NEW.created_at := OLD.created_at;
  NEW.metadata := OLD.metadata;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS messages_guard_ins ON messages;
CREATE TRIGGER messages_guard_ins BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_guard();
DROP TRIGGER IF EXISTS messages_guard_upd ON messages;
CREATE TRIGGER messages_guard_upd BEFORE UPDATE ON messages
  FOR EACH ROW EXECUTE FUNCTION messages_guard();

-- ============================================================
-- 2. MEMBROS: entrar só por convite; kick/ban respeitam cargos
-- ============================================================
-- "members join" deixava qualquer usuário se inserir em QUALQUER servidor
-- sem convite. A entrada agora é só via redeem_invite (SECURITY DEFINER).
DROP POLICY IF EXISTS "members join" ON server_members;

DROP POLICY IF EXISTS "members kick" ON server_members;
CREATE POLICY "members kick" ON server_members FOR DELETE
  USING (
    auth.uid() = user_id
    OR EXISTS (SELECT 1 FROM servers s WHERE s.id = server_members.server_id AND s.owner_id = auth.uid())
    OR (
      has_permission(server_members.server_id, auth.uid(), 'kick')
      AND NOT EXISTS (SELECT 1 FROM servers s WHERE s.id = server_members.server_id AND s.owner_id = server_members.user_id)
    )
  );

DROP POLICY IF EXISTS "bans insert" ON server_bans;
CREATE POLICY "bans insert" ON server_bans FOR INSERT
  WITH CHECK (
    auth.role() = 'authenticated'
    AND EXISTS (
      SELECT 1 FROM servers s WHERE s.id = server_bans.server_id
      AND s.owner_id IS DISTINCT FROM server_bans.user_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'ban'))
    )
  );

DROP POLICY IF EXISTS "bans delete" ON server_bans;
CREATE POLICY "bans delete" ON server_bans FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM servers s WHERE s.id = server_bans.server_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'ban'))
    )
  );

-- Convite: banido não entra de novo (antes o SECURITY DEFINER ignorava o ban)
-- e o uso só conta quando a pessoa realmente entrou.
CREATE OR REPLACE FUNCTION public.redeem_invite(p_code text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_server uuid; v_uses int; v_max int; v_exp timestamptz; v_rows int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Faça login para usar o convite'; END IF;
  SELECT server_id, uses, max_uses, expires_at INTO v_server, v_uses, v_max, v_exp
    FROM server_invites WHERE code = p_code FOR UPDATE;
  IF v_server IS NULL THEN RAISE EXCEPTION 'Convite inválido'; END IF;
  IF v_exp IS NOT NULL AND v_exp < now() THEN RAISE EXCEPTION 'Convite expirado'; END IF;
  IF EXISTS (SELECT 1 FROM server_members WHERE server_id = v_server AND user_id = auth.uid()) THEN
    RETURN v_server; -- já é membro: não gasta uso
  END IF;
  IF v_max IS NOT NULL AND v_uses >= v_max THEN RAISE EXCEPTION 'Convite esgotado'; END IF;
  IF is_user_banned(v_server, auth.uid()) THEN RAISE EXCEPTION 'Você foi banido deste servidor'; END IF;
  INSERT INTO server_members (server_id, user_id, role) VALUES (v_server, auth.uid(), 'member')
    ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows > 0 THEN UPDATE server_invites SET uses = uses + 1 WHERE code = p_code; END IF;
  RETURN v_server;
END;
$function$;

-- ============================================================
-- 3. SERVIDORES/CANAIS: sem dono não significa "de todos"
-- ============================================================
-- Antes, servidores com owner_id nulo podiam ser editados/excluídos por
-- QUALQUER usuário logado (inclusive seus canais).
DROP POLICY IF EXISTS "servers update" ON servers;
CREATE POLICY "servers update" ON servers FOR UPDATE
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "servers delete" ON servers;
CREATE POLICY "servers delete" ON servers FOR DELETE USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "servers insert" ON servers;
CREATE POLICY "servers insert" ON servers FOR INSERT
  WITH CHECK (auth.role() = 'authenticated' AND owner_id = auth.uid());

-- Canais: dono ou manage_channels (antes qualquer membro criava canais)
DROP POLICY IF EXISTS "channels insert" ON channels;
CREATE POLICY "channels insert" ON channels FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM servers s WHERE s.id = channels.server_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_channels'))
    )
  );

DROP POLICY IF EXISTS "channels update" ON channels;
CREATE POLICY "channels update" ON channels FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM servers s WHERE s.id = channels.server_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_channels'))
    )
  );

DROP POLICY IF EXISTS "channels delete" ON channels;
CREATE POLICY "channels delete" ON channels FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM servers s WHERE s.id = channels.server_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_channels'))
    )
  );

-- ============================================================
-- 4. FIXADOS e ENQUETES respeitam manage_messages
-- ============================================================
DROP POLICY IF EXISTS "pins write" ON pinned_messages;
CREATE POLICY "pins write" ON pinned_messages FOR ALL
  USING (
    auth.role() = 'authenticated' AND (
      auth.uid() = pinned_by
      OR EXISTS (
        SELECT 1 FROM servers s JOIN channels c ON c.server_id = s.id
        WHERE c.id = pinned_messages.channel_id
        AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_messages'))
      )
      OR EXISTS (SELECT 1 FROM messages m WHERE m.id = pinned_messages.message_id AND m.user_id = auth.uid())
    )
  )
  WITH CHECK (
    auth.role() = 'authenticated' AND (
      EXISTS (
        SELECT 1 FROM servers s JOIN channels c ON c.server_id = s.id
        WHERE c.id = pinned_messages.channel_id
        AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_messages'))
      )
      OR EXISTS (SELECT 1 FROM messages m WHERE m.id = pinned_messages.message_id AND m.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "polls delete" ON polls;
CREATE POLICY "polls delete" ON polls FOR DELETE
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM channels c JOIN servers s ON s.id = c.server_id
      WHERE c.id = polls.channel_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_messages'))
    )
  );

-- Opções só pelo autor da enquete (antes qualquer um adicionava opções)
DROP POLICY IF EXISTS "poll_options insert" ON poll_options;
CREATE POLICY "poll_options insert" ON poll_options FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM polls p WHERE p.id = poll_options.poll_id AND p.user_id = auth.uid()));

-- ============================================================
-- 5. DMs: ninguém se coloca em conversa alheia
-- ============================================================
-- A política antiga (FOR ALL com CHECK = "está logado") deixava qualquer um
-- se inserir em qualquer conversa e ler as mensagens, ou mexer nas linhas
-- dos outros participantes. Criação agora só pela função abaixo.
DROP POLICY IF EXISTS "dm_participants visível" ON dm_participants;
DROP POLICY IF EXISTS "dm_participants select" ON dm_participants;
CREATE POLICY "dm_participants select" ON dm_participants FOR SELECT
  USING (auth.uid() = user_id OR is_dm_participant(conversation_id));
DROP POLICY IF EXISTS "dm_participants leave" ON dm_participants;
CREATE POLICY "dm_participants leave" ON dm_participants FOR DELETE
  USING (auth.uid() = user_id);

-- Abre a DM existente entre mim e outro usuário, ou cria uma nova.
CREATE OR REPLACE FUNCTION public.get_or_create_dm(p_other uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_conv uuid;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Faça login'; END IF;
  IF p_other IS NULL OR p_other = v_me THEN RAISE EXCEPTION 'Não pode criar DM consigo mesmo'; END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_other) THEN RAISE EXCEPTION 'Usuário não encontrado'; END IF;
  SELECT a.conversation_id INTO v_conv
    FROM dm_participants a
    JOIN dm_participants b ON b.conversation_id = a.conversation_id AND b.user_id = p_other
    WHERE a.user_id = v_me
      AND (SELECT count(*) FROM dm_participants c WHERE c.conversation_id = a.conversation_id) = 2
    LIMIT 1;
  IF v_conv IS NOT NULL THEN RETURN v_conv; END IF;
  INSERT INTO dm_conversations DEFAULT VALUES RETURNING id INTO v_conv;
  INSERT INTO dm_participants (conversation_id, user_id) VALUES (v_conv, v_me), (v_conv, p_other);
  RETURN v_conv;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.get_or_create_dm(uuid) TO authenticated;

-- ============================================================
-- 6. NOTIFICAÇÕES: só para quem divide servidor ou DM comigo
-- ============================================================
CREATE OR REPLACE FUNCTION public.shares_space_with(p_other uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1 FROM server_members a JOIN server_members b ON b.server_id = a.server_id
    WHERE a.user_id = auth.uid() AND b.user_id = p_other
  ) OR EXISTS (
    SELECT 1 FROM dm_participants a JOIN dm_participants b ON b.conversation_id = a.conversation_id
    WHERE a.user_id = auth.uid() AND b.user_id = p_other
  ) OR EXISTS (
    -- servidores legados abertos (sem membros): vale se o destinatário participa dele
    SELECT 1 FROM messages m
    JOIN channels c ON c.id = m.channel_id
    JOIN servers s ON s.id = c.server_id
    WHERE m.user_id = p_other AND NOT server_has_members(s.id)
  )
$$;

DROP POLICY IF EXISTS "notifications insert" ON notifications;
CREATE POLICY "notifications insert" ON notifications FOR INSERT
  WITH CHECK (auth.role() = 'authenticated' AND user_id <> auth.uid() AND shares_space_with(user_id));

-- ============================================================
-- 7. PERFIS: nome de usuário único (sem diferenciar maiúsculas)
-- ============================================================
-- Nomes repetidos permitiam se passar por outra pessoa e deixavam
-- @menções e "nova DM" ambíguas.
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_key ON profiles (lower(username));

-- Cadastro com nome já usado ganha um sufixo em vez de quebrar o signup
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  base text := left(coalesce(nullif(trim(new.raw_user_meta_data->>'username'), ''), split_part(new.email, '@', 1)), 28);
  candidate text := base;
  n int := 0;
BEGIN
  WHILE EXISTS (SELECT 1 FROM profiles WHERE lower(username) = lower(candidate)) LOOP
    n := n + 1;
    candidate := base || floor(random() * 9000 + 1000)::int::text;
    EXIT WHEN n > 20;
  END LOOP;
  INSERT INTO public.profiles (id, username, avatar) VALUES (new.id, candidate, '😎');
  RETURN new;
END;
$function$;
