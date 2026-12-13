"use client";
import { useEffect, useRef, useState } from "react";

// Não-lidas de canais: listener global + última leitura persistida (channel_reads).
// textChannelIds: canais de texto visíveis, usados para calcular as não-lidas
// acumuladas enquanto o app estava fechado.
export function useChannelUnread(
  supabase: any,
  user: any,
  selectedChannel: string,
  viewMode: "server" | "dm",
  textChannelIds: string[] = [],
) {
  const [unread, setUnread] = useState<Record<string, number>>({});
  const selectedRef = useRef(selectedChannel);
  const modeRef = useRef(viewMode);
  selectedRef.current = selectedChannel;
  modeRef.current = viewMode;

  // Marca leitura ao abrir o canal E ao sair dele (senão o que chegou enquanto
  // eu lia voltava como não-lido no próximo login)
  useEffect(() => {
    if (!user || !selectedChannel || selectedChannel.startsWith("fallback")) return;
    const markRead = () =>
      supabase
        .from("channel_reads")
        .upsert({ channel_id: selectedChannel, user_id: user.id, last_read_at: new Date().toISOString() }, { onConflict: "channel_id,user_id" })
        .then(() => {});
    setUnread((prev) => {
      if (!prev[selectedChannel]) return prev;
      const next = { ...prev };
      delete next[selectedChannel];
      return next;
    });
    markRead();
    return () => { markRead(); };
  }, [user, selectedChannel, supabase]);

  // Carga inicial: conta mensagens posteriores à última leitura de cada canal
  const channelsKey = [...textChannelIds].sort().join(",");
  const computedKey = useRef("");
  useEffect(() => {
    if (!user || !channelsKey || computedKey.current === channelsKey) return;
    computedKey.current = channelsKey;
    let cancelled = false;
    (async () => {
      const ids = channelsKey.split(",");
      const { data: reads, error } = await supabase
        .from("channel_reads")
        .select("channel_id, last_read_at")
        .eq("user_id", user.id)
        .in("channel_id", ids);
      if (error || !reads || cancelled) return;
      const lastRead = new Map<string, string>(reads.map((r: any) => [r.channel_id, r.last_read_at]));
      // Canais nunca abertos não contam (senão todo o histórico viraria "não-lido")
      const targets = ids.filter((id) => lastRead.has(id));
      const counts = await Promise.all(
        targets.map(async (id) => {
          const { count } = await supabase
            .from("messages")
            .select("id", { count: "exact", head: true })
            .eq("channel_id", id)
            .gt("created_at", lastRead.get(id))
            .or(`user_id.is.null,user_id.neq.${user.id}`);
          return [id, count || 0] as const;
        })
      );
      if (cancelled) return;
      setUnread((prev) => {
        const next = { ...prev };
        for (const [id, n] of counts) {
          if (n <= 0) continue;
          if (modeRef.current === "server" && selectedRef.current === id) continue;
          next[id] = Math.max(next[id] || 0, n);
        }
        return next;
      });
    })();
    return () => { cancelled = true; };
  }, [user, channelsKey, supabase]);

  // Inbox global de canais (RLS entrega só o que posso ver)
  useEffect(() => {
    if (!user) return;
    const inbox = supabase
      .channel("channels-inbox")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload: any) => {
        const r = payload.new;
        if (!r?.channel_id || r.user_id === user.id) return;
        // Só pula se estou OLHANDO o canal (modo server + canal atual)
        if (modeRef.current === "server" && selectedRef.current === r.channel_id) return;
        setUnread((prev) => ({ ...prev, [r.channel_id]: (prev[r.channel_id] || 0) + 1 }));
      })
      .subscribe((status: string) => {
        if (status !== "SUBSCRIBED") console.warn("[ch] inbox status:", status);
      });
    return () => { supabase.removeChannel(inbox); };
  }, [user, supabase]);

  return { channelUnread: unread };
}
