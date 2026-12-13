-- Anexos e uploads: validação no servidor. Idempotente.
-- Rode depois de supabase-dm-friends-polls-hardening.sql.
--
-- 1) file_url de mensagens/DMs vinha direto do cliente: dava para gravar
--    "javascript:..." pela API e quem clicasse no anexo executava código no
--    WellCORD. Agora só URLs do Storage do próprio Supabase.
-- 2) Buckets sem limite: o limite de 10MB existia só no app, e avatar/ícone
--    aceitava qualquer tipo de arquivo (html, svg...).

alter table messages drop constraint if exists messages_file_url_storage;
alter table messages add constraint messages_file_url_storage
  check (file_url is null or file_url ~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/chat-files/');

alter table dm_messages drop constraint if exists dm_messages_file_url_storage;
alter table dm_messages add constraint dm_messages_file_url_storage
  check (file_url is null or file_url ~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/chat-files/');

-- Anexos do chat: até 10MB (mesmo limite do app), qualquer tipo
update storage.buckets set file_size_limit = 10 * 1024 * 1024 where id = 'chat-files';

-- Imagens: até 5MB, só formatos de imagem comuns (sem SVG, que pode ter script)
update storage.buckets
set file_size_limit = 5 * 1024 * 1024,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']
where id in ('avatars', 'server-icons', 'channel-icons');

-- 3) Tamanho máximo de texto: sem limite, uma mensagem de vários MB enviada
--    pela API travava o app de todo mundo no canal.
create or replace function pg_temp.add_len_check(t text, c text, maxlen int, minlen int default 0)
returns void language plpgsql as $$
begin
  execute format('alter table %I drop constraint if exists %I', t, t || '_' || c || '_len');
  execute format('alter table %I add constraint %I check (%I is null or char_length(%I) between %s and %s)',
                 t, t || '_' || c || '_len', c, c, minlen, maxlen);
end $$;

select pg_temp.add_len_check('messages', 'content', 4000);
select pg_temp.add_len_check('messages', 'reply_content', 4000);
select pg_temp.add_len_check('messages', 'file_name', 255);
select pg_temp.add_len_check('dm_messages', 'content', 4000);
select pg_temp.add_len_check('dm_messages', 'reply_content', 4000);
select pg_temp.add_len_check('dm_messages', 'file_name', 255);
select pg_temp.add_len_check('profiles', 'username', 32, 1);
select pg_temp.add_len_check('profiles', 'bio', 300);
select pg_temp.add_len_check('profiles', 'status_text', 60);
select pg_temp.add_len_check('profiles', 'avatar', 1000);
select pg_temp.add_len_check('servers', 'name', 100, 1);
select pg_temp.add_len_check('channels', 'name', 100, 1);
select pg_temp.add_len_check('server_roles', 'name', 100, 1);
select pg_temp.add_len_check('polls', 'question', 300, 1);
select pg_temp.add_len_check('poll_options', 'label', 200, 1);
