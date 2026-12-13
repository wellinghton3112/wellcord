"use client";
import { useEffect, useRef, useState } from "react";
import type { Message, PendingFile, ReactionMap, ReplyTarget } from "@/lib/chat-types";
import { formatTime, groupReactions, MAX_FILE_MB } from "@/lib/chat-types";
import { extractMentions, sendNotify } from "@/lib/notify";
import { toast, confirmDialog } from "@/lib/ui";
import { logger } from "@/lib/logger";
import { parseSlashCommand, SLASH_COMMANDS } from "@/lib/slash-commands";

const PAGE = 100;

const USER_COLORS = ["var(--accent)","#EB459E","#57F287","#FEE75C","#ED4245","#F47B67","#E8A12F","#45DDC0","#9B59B6","#3498DB"];
function userColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) - h + id.charCodeAt(i)) | 0;
  return USER_COLORS[Math.abs(h) % USER_COLORS.length];
}

function toMessage(r: any): Message {
  return {
    id: r.id,
    user: r.username,
    user_id: r.user_id,
    avatar: r.avatar || "😎",
    color: r.color || userColor(r.user_id || ""),
    content: r.content,
    timestamp: formatTime(r.created_at),
    channelId: r.channel_id,
    created_at: r.created_at,
    edited_at: r.edited_at || null,
    reply_to: r.reply_to || null,
    reply_user: r.reply_user || null,
    reply_content: r.reply_content || null,
    mentions: r.mentions || [],
    file_url: r.file_url || null,
    file_name: r.file_name || null,
    file_type: r.file_type || null,
    metadata: r.metadata || null,
    embeds: r.embeds || null,
  };
}

// Mensagens do canal: carga, histórico infinito, realtime, envio, reações, respostas e anexos.
export function useChannelMessages(supabase: any, user: any, username: string, selectedChannel: string, serverId?: string, avatar: string = "😎", slowModeSeconds: number = 0) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [reactions, setReactions] = useState<ReactionMap>({});
  const lastSendRef = useRef<number>(0);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [pendingFile, setPendingFile] = useState<PendingFile | null>(null);
  const [uploading, setUploading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Canal cuja carga inicial já terminou (evita usar estado do canal anterior)
  const [loadedChannel, setLoadedChannel] = useState<string | null>(null);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;

  // Carregar mensagens do canal selecionado + Realtime
  useEffect(() => {
    if (!selectedChannel || selectedChannel.startsWith("fallback")) return;
    let cancelled = false;
    setPendingFile(null);
    setReplyTo(null);
    setHasMore(true);

    async function loadMessages() {
      // Últimas 100 (desc + inverte): antes pegava as 100 MAIS ANTIGAS
      const { data } = await supabase.from("messages").select("*").eq("channel_id", selectedChannel).order("created_at", { ascending: false }).limit(PAGE);
      if (cancelled) return;
      setLoadedChannel(selectedChannel); // mesmo em erro: não deixa o skeleton eterno
      if (data) {
        const asc = [...data].reverse();
        setMessages((prev) => {
          const others = prev.filter((m) => m.channelId !== selectedChannel);
          return [...others, ...asc.map(toMessage)];
        });
        setHasMore(data.length === PAGE);
        const ids = asc.map((r: any) => r.id);
        if (ids.length > 0) {
          const { data: reacts } = await supabase.from("message_reactions").select("message_id, user_id, emoji").in("message_id", ids);
          if (!cancelled) setReactions(groupReactions((reacts || []) as any[], user?.id));
        } else {
          setReactions({});
        }
      }
    }
    loadMessages();

    const channelSub = supabase
      .channel(`messages-${selectedChannel}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `channel_id=eq.${selectedChannel}` }, (payload: any) => {
        const r = payload.new;
        // toMessage preserva metadata/embeds (webhooks) que antes só apareciam após recarregar
        setMessages((prev) => (prev.some((m) => m.id === r.id) ? prev : [...prev, toMessage(r)]));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, (payload: any) => {
        const r = payload.new;
        if (!r || r.channel_id !== selectedChannel) return;
        setMessages((prev) => prev.map((m) => (m.id === r.id ? { ...m, content: r.content, edited_at: r.edited_at || m.edited_at || null } : m)));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "messages" }, (payload: any) => {
        const old = payload.old;
        if (!old?.id) return;
        setMessages((prev) => prev.filter((m) => m.id !== old.id));
      })
      .subscribe();

    return () => { cancelled = true; if (channelSub) supabase.removeChannel(channelSub); };
  }, [selectedChannel, supabase]);

  // Histórico: busca 100 anteriores à mais antiga carregada. Retorna quantas vieram.
  const loadOlder = async (): Promise<number> => {
    const mine = messagesRef.current.filter((m) => m.channelId === selectedChannel);
    if (loadingOlder || !hasMore || mine.length === 0) return 0;
    setLoadingOlder(true);
    try {
      const oldest = mine[0].created_at || "";
      const { data } = await supabase
        .from("messages")
        .select("*")
        .eq("channel_id", selectedChannel)
        .lt("created_at", oldest)
        .order("created_at", { ascending: false })
        .limit(PAGE);
      const rows = (data || []).filter((r: any) => !mine.some((m) => m.id === r.id));
      if (rows.length === 0) {
        if ((data || []).length < PAGE) setHasMore(false);
        return 0;
      }
      const asc = [...rows].reverse().map(toMessage);
      setMessages((prev) => {
        const others = prev.filter((m) => m.channelId !== selectedChannel);
        const cur = prev.filter((m) => m.channelId === selectedChannel);
        const known = new Set(cur.map((m) => m.id));
        return [...others, ...asc.filter((m) => !known.has(m.id)), ...cur];
      });
      const ids = asc.map((m) => m.id);
      const { data: reacts } = await supabase.from("message_reactions").select("message_id, user_id, emoji").in("message_id", ids);
      setReactions((prev) => ({ ...prev, ...groupReactions((reacts || []) as any[], user?.id) }));
      if ((data || []).length < PAGE) setHasMore(false);
      return asc.length;
    } finally {
      setLoadingOlder(false);
    }
  };

  // Recarrega reações só da mensagem afetada. Antes buscava 100 ids arbitrários
  // do canal e SUBSTITUÍA o mapa inteiro: reações de mensagens antigas sumiam.
  const refreshReactions = async (messageId?: string) => {
    if (!messageId) return;
    if (!messagesRef.current.some((m) => m.id === messageId && m.channelId === selectedChannel)) return;
    const { data: reacts } = await supabase.from("message_reactions").select("message_id, user_id, emoji").eq("message_id", messageId);
    const grouped = groupReactions((reacts || []) as any[], user?.id);
    setReactions((prev) => {
      const next = { ...prev };
      if (grouped[messageId]) next[messageId] = grouped[messageId];
      else delete next[messageId];
      return next;
    });
  };

  // Reações em canal separado: se a tabela não existir (migration pendente),
  // só esse canal falha — as mensagens seguem vivas
  useEffect(() => {
    if (!selectedChannel || selectedChannel.startsWith("fallback")) return;
    const reactSub = supabase
      .channel(`reactions-${selectedChannel}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "message_reactions" }, (p: any) => refreshReactions(p.new?.message_id))
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "message_reactions" }, (p: any) => refreshReactions(p.old?.message_id))
      .subscribe();
    return () => { if (reactSub) supabase.removeChannel(reactSub); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedChannel, supabase]);

  const channelMessages = messages.filter((m) => m.channelId === selectedChannel);
  const loadingMessages = !!selectedChannel && loadedChannel !== selectedChannel;

  const attachFile = async (file: File) => {
    if (!user || !serverId) return;
    if (file.size > MAX_FILE_MB * 1024 * 1024) { toast(`Arquivo maior que ${MAX_FILE_MB}MB.`); return; }
    setUploading(true);
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `ch/${serverId}/${selectedChannel}/${user.id}/${Date.now()}-${safe}`;
      const { error: upErr } = await supabase.storage.from("chat-files").upload(path, file);
      if (upErr) throw upErr;
      const { data } = supabase.storage.from("chat-files").getPublicUrl(path);
      setPendingFile({ url: data.publicUrl, name: file.name, type: file.type });
    } catch (e: any) {
      toast("Falha no upload: " + (e?.message || e));
    } finally {
      setUploading(false);
    }
  };

  const handleSend = async () => {
    if ((!input.trim() && !pendingFile) || !selectedChannel || !user || uploading) return;
    // Slow mode
    if (slowModeSeconds > 0) {
      const now = Date.now();
      const diff = (now - lastSendRef.current) / 1000;
      if (lastSendRef.current > 0 && diff < slowModeSeconds) {
        const wait = Math.ceil(slowModeSeconds - diff);
        toast(`Aguarde ${wait}s para enviar novamente (slow mode)`);
        return;
      }
    }
    // Slash commands
    let content = input;
    if (content.trim().startsWith("/")) {
      const { isCommand, content: cmdContent, showHelp } = parseSlashCommand(content, user);
      if (isCommand) {
        if (showHelp) {
          const helpText = SLASH_COMMANDS.map((c) => `\`/${c.name}\` — ${c.description}`).join("\n");
          toast(helpText, "info");
          setInput("");
          return;
        }
        if (cmdContent === null) {
          toast("Comando inválido ou sem argumentos. Use /help para ver os comandos.");
          return;
        }
        content = cmdContent;
      }
    }
    const reply = replyTo;
    const file = pendingFile;
    setInput("");
    setReplyTo(null);
    setPendingFile(null);
    // @menções -> ids (para notificar)
    const names = extractMentions(content);
    let mentionIds: string[] = [];
    if (names.length > 0) {
      const { data: profs } = await supabase.from("profiles").select("id, username").in("username", names);
      mentionIds = (profs || []).map((p: any) => p.id).filter((id: string) => id !== user.id);
    }
    const { error } = await supabase.from("messages").insert({
      channel_id: selectedChannel,
      user_id: user.id,
      username,
      content,
      avatar,
      color: userColor(user.id),
      reply_to: reply?.id || null,
      reply_user: reply?.user || null,
      reply_content: reply?.content || null,
      mentions: mentionIds,
      file_url: file?.url || null,
      file_name: file?.name?.slice(0, 255) || null,
      file_type: file?.type || null,
    });
    if (error) {
      logger.error("Falha ao enviar mensagem", "useChannelMessages", { error: error.message, channelId: selectedChannel });
      toast("Erro ao enviar: " + error.message);
      setInput(content);
      setReplyTo(reply);
      setPendingFile(file);
      return;
    }
    lastSendRef.current = Date.now();
    // Notifica mencionados (fire-and-forget)
    if (mentionIds.length > 0) {
      const snippet = content.slice(0, 80);
      mentionIds.forEach((id) => {
        sendNotify(supabase, id, {
          kind: "channel", from: username, snippet,
          serverId: serverId, channelId: selectedChannel,
        }).catch(() => {});
      });
    }
  };

  const editMessage = async (id: string, content: string) => {
    if (!content.trim()) return;
    // .select() revela quando a RLS negou (sem erro, 0 linhas afetadas)
    const { data, error } = await supabase.from("messages").update({ content, edited_at: new Date().toISOString() }).eq("id", id).select("id");
    if (error) { logger.error("Falha ao editar mensagem", "useChannelMessages", { error: error.message }); toast("Erro ao editar: " + error.message); }
    else if (!data?.length) toast("Sem permissão para isso (ou já foi removido).");
  };

  const deleteMessage = async (id: string) => {
    if (!(await confirmDialog("Excluir esta mensagem?", { confirmLabel: "Excluir" }))) return;
    const { data, error } = await supabase.from("messages").delete().eq("id", id).select("id");
    if (error) { logger.error("Falha ao excluir mensagem", "useChannelMessages", { error: error.message }); toast("Erro ao excluir: " + error.message); }
    else if (!data?.length) toast("Sem permissão para isso (ou já foi removido).");
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!user) return;
    const mine = reactions[messageId]?.find((r) => r.emoji === emoji)?.mine;
    if (mine) {
      const { error } = await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", user.id).eq("emoji", emoji);
      if (error) toast("Erro ao remover reação: " + error.message);
    } else {
      const { error } = await supabase.from("message_reactions").insert({ message_id: messageId, user_id: user.id, emoji });
      if (error) toast("Erro ao reagir: " + error.message);
    }
  };

  return { messages, channelMessages, input, setInput, handleSend, editMessage, deleteMessage, reactions, toggleReaction, replyTo, setReplyTo, pendingFile, setPendingFile, uploading, attachFile, hasMore, loadingOlder, loadOlder, loadingMessages };
}
