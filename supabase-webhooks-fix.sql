-- WEBHOOKS FIX: mensagens de webhook não têm usuário real.
-- Antes, a rota inseria user_id = 00000000-... que viola a FK para auth.users,
-- então todo POST em /api/webhooks/[token] falhava. Idempotente.
-- Rode DEPOIS de supabase-webhooks.sql.

ALTER TABLE messages ALTER COLUMN user_id DROP NOT NULL;

-- Só o dono do servidor ou quem tem manage_channels vê o token do webhook
-- (antes qualquer membro conseguia ler o token e postar como o bot).
DROP POLICY IF EXISTS "webhooks select" ON channel_webhooks;
CREATE POLICY "webhooks select" ON channel_webhooks FOR SELECT
  USING (
    auth.role() = 'authenticated'
    AND EXISTS (
      SELECT 1 FROM channels c
      JOIN servers s ON s.id = c.server_id
      WHERE c.id = channel_webhooks.channel_id
      AND (s.owner_id = auth.uid() OR has_permission(s.id, auth.uid(), 'manage_channels'))
    )
  );
