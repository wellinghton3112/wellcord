"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { NotifyPayload } from "@/lib/notify";
import { playPop, unlockAudio } from "@/lib/sound";

export type Toast = NotifyPayload & { key: number; notifId: string };

function getSettings() {
  if (typeof window === "undefined") return { notifications: true, sounds: true };
  try {
    const raw = localStorage.getItem("wellcord-settings");
    if (!raw) return { notifications: true, sounds: true };
    const parsed = JSON.parse(raw);
    return {
      notifications: parsed.notifications ?? true,
      sounds: parsed.sounds ?? true,
    };
  } catch {
    return { notifications: true, sounds: true };
  }
}

// Pedir permissão do browser (uma vez)
function requestBrowserPermission() {
  if (typeof window === "undefined") return;
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

// Fire browser Notification (fallback quando não tem Electron)
function fireBrowserNotification(opts: { title: string; body: string; onClick?: () => void }) {
  if (typeof window === "undefined") return;
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    const n = new Notification(opts.title, {
      body: opts.body,
      icon: "/favicon.ico",
      tag: "wellcord-notif",
    });
    if (opts.onClick) {
      n.onclick = () => {
        window.focus();
        opts.onClick!();
        n.close();
      };
    }
  } catch {}
}

export type NotifyRef = { kind: string; serverId?: string; channelId?: string; conversationId?: string };

function fireNative(t: { kind: string; from: string; snippet: string; serverId?: string; channelId?: string; conversationId?: string }, onOpen?: (ref: NotifyRef) => void) {
  // Electron native notification
  try {
    window.wellcord?.notify.show({
      title: t.kind === "dm" ? `DM de ${t.from}` : `${t.from} mencionou você`,
      body: t.snippet || "Nova mensagem",
      ref: { kind: t.kind, serverId: t.serverId, channelId: t.channelId, conversationId: t.conversationId },
    });
  } catch {}

  // Browser notification (quando não está no Electron)
  if (!window.wellcord) {
    const title = t.kind === "dm" ? `DM de ${t.from}` : `${t.from} mencionou você`;
    const body = t.snippet || "Nova mensagem";
    fireBrowserNotification({
      title,
      body,
      // Navega pro canal/DM ao clicar (antes só mudava o #hash, que ninguém escutava)
      onClick: () => onOpen?.({ kind: t.kind, serverId: t.serverId, channelId: t.channelId, conversationId: t.conversationId }),
    });
  }
}

// Escuta minhas notificações (tabela + realtime) e toca som.
// Dispensar apaga a linha (não volta no próximo login).
export function useNotify(supabase: any, user: any, onOpen?: (ref: NotifyRef) => void) {
  const [toast, setToast] = useState<Toast | null>(null);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const open = (ref: NotifyRef) => onOpenRef.current?.(ref);

  useEffect(() => {
    unlockAudio();
    requestBrowserPermission();
    if (!user) return;
    // Pendentes que chegaram com o app fechado — só se forem recentes (<2min),
    // resto é passado e apaga silencioso para não ressuscitar
    supabase
      .from("notifications")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data }: any) => {
        if (!data) return;
        const ageMs = Date.now() - new Date(data.created_at).getTime();
        if (ageMs > 2 * 60 * 1000) {
          supabase.from("notifications").delete().eq("user_id", user.id).then(() => {});
          return;
        }
        const st = getSettings();
        if (st.sounds) playPop();
        if (st.notifications) {
          fireNative({
            kind: data.kind,
            from: data.sender,
            snippet: data.snippet,
            serverId: data.server_id || undefined,
            channelId: data.channel_id || undefined,
            conversationId: data.conversation_id || undefined,
          }, open);
        }
        if (st.notifications) {
          setToast({
            key: Date.now(),
            notifId: data.id,
            kind: data.kind,
            from: data.sender,
            snippet: data.snippet,
            serverId: data.server_id || undefined,
            channelId: data.channel_id || undefined,
            conversationId: data.conversation_id || undefined,
          });
        }
      });
    const ch = supabase
      .channel(`notifications-${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` },
        (payload: any) => {
          const r = payload.new;
          if (!r) return;
          const st = getSettings();
          if (st.sounds) playPop();
          if (st.notifications) {
            fireNative({
              kind: r.kind,
              from: r.sender,
              snippet: r.snippet,
              serverId: r.server_id || undefined,
              channelId: r.channel_id || undefined,
              conversationId: r.conversation_id || undefined,
            }, open);
          }
          if (st.notifications) {
            setToast({
              key: Date.now(),
              notifId: r.id,
              kind: r.kind,
              from: r.sender,
              snippet: r.snippet,
              serverId: r.server_id || undefined,
              channelId: r.channel_id || undefined,
              conversationId: r.conversation_id || undefined,
            });
          }
        }
      )
      .subscribe((status: string) => {
        if (status !== "SUBSCRIBED") console.warn("[notify] canal status:", status);
      });
    return () => { supabase.removeChannel(ch); };
  }, [user, supabase]);

  const dismiss = useCallback(() => {
    setToast((cur) => {
      if (cur) supabase.from("notifications").delete().eq("id", cur.notifId).then(() => {});
      return null;
    });
  }, [supabase]);

  // Sumir sozinho também apaga (senão volta no próximo login)
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => dismiss(), 12000);
    return () => clearTimeout(t);
  }, [toast, dismiss]);

  return { toast, dismiss };
}
