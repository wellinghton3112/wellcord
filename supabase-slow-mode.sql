-- SLOW MODE: intervalo mínimo entre mensagens do mesmo usuário num canal.
-- O app já lia channels.slow_mode_seconds, mas a coluna não existia. Idempotente.
-- Rode DEPOIS de supabase-roles.sql (usa has_permission).

ALTER TABLE channels ADD COLUMN IF NOT EXISTS slow_mode_seconds integer NOT NULL DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE channels ADD CONSTRAINT channels_slow_mode_range CHECK (slow_mode_seconds BETWEEN 0 AND 21600);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Garante no banco (o cliente também avisa, mas pode ser burlado).
-- Dono do servidor, quem tem manage_messages e webhooks (user_id nulo) ficam isentos.
CREATE OR REPLACE FUNCTION enforce_slow_mode() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  secs integer;
  sid uuid;
  last_at timestamptz;
BEGIN
  IF NEW.user_id IS NULL THEN RETURN NEW; END IF;
  SELECT c.slow_mode_seconds, c.server_id INTO secs, sid FROM channels c WHERE c.id = NEW.channel_id;
  IF COALESCE(secs, 0) <= 0 THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM servers s WHERE s.id = sid AND s.owner_id = NEW.user_id)
     OR has_permission(sid, NEW.user_id, 'manage_messages') THEN
    RETURN NEW;
  END IF;
  SELECT max(m.created_at) INTO last_at FROM messages m
    WHERE m.channel_id = NEW.channel_id AND m.user_id = NEW.user_id;
  IF last_at IS NOT NULL AND last_at > now() - make_interval(secs => secs) THEN
    RAISE EXCEPTION 'Slow mode ativo: aguarde % s para enviar novamente',
      ceil(extract(epoch FROM (last_at + make_interval(secs => secs) - now())))::int
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS messages_slow_mode ON messages;
CREATE TRIGGER messages_slow_mode BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION enforce_slow_mode();

CREATE INDEX IF NOT EXISTS messages_channel_user_created_idx ON messages (channel_id, user_id, created_at DESC);
