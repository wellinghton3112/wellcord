"use client";
import { useEffect, useMemo, useCallback } from "react";
import { create } from "zustand";
import { Bookmark, X, Trash2, ExternalLink } from "lucide-react";
import { ModalShell } from "@/components/ModalShell";
import { useAppStore } from "@/stores/useAppStore";
import { toast } from "@/lib/ui";
import { MarkdownText } from "@/lib/markdown";

export type BookmarkEntry = {
  id: string;
  messageId: string;
  content: string;
  username: string;
  channelName: string;
  channelId: string;
  serverId?: string;
  createdAt: number;
};

const STORAGE_KEY = "wellcord-bookmarks";

function loadBookmarks(): BookmarkEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function saveBookmarks(entries: BookmarkEntry[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); } catch {}
}

type BookmarkState = {
  bookmarks: BookmarkEntry[];
  hydrated: boolean;
  hydrate: () => void;
  toggle: (msg: { id: string; content: string; user: string; channelId: string; serverId?: string }, channelName: string) => void;
  remove: (id: string) => void;
};

// Store ÚNICO compartilhado: antes cada componente tinha sua própria cópia
// (page.tsx e ChatArea), então o modal não via favoritos novos até recarregar.
const useBookmarkStore = create<BookmarkState>((set, get) => ({
  bookmarks: [],
  hydrated: false,
  hydrate: () => { if (!get().hydrated) set({ bookmarks: loadBookmarks(), hydrated: true }); },
  toggle: (msg, channelName) => {
    const prev = get().bookmarks;
    const exists = prev.some((b) => b.messageId === msg.id);
    const next = exists
      ? prev.filter((b) => b.messageId !== msg.id)
      : [{ id: crypto.randomUUID(), messageId: msg.id, content: msg.content, username: msg.user, channelName, channelId: msg.channelId, serverId: msg.serverId, createdAt: Date.now() }, ...prev];
    saveBookmarks(next);
    set({ bookmarks: next });
  },
  remove: (id) => {
    const next = get().bookmarks.filter((b) => b.id !== id);
    saveBookmarks(next);
    set({ bookmarks: next });
  },
}));

// Sincroniza entre abas/janelas
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) useBookmarkStore.setState({ bookmarks: loadBookmarks(), hydrated: true });
  });
}

export function useBookmarks() {
  const bookmarks = useBookmarkStore((s) => s.bookmarks);
  const toggle = useBookmarkStore((s) => s.toggle);
  const remove = useBookmarkStore((s) => s.remove);
  const hydrate = useBookmarkStore((s) => s.hydrate);
  // Hidrata no cliente após montar (evita divergência de SSR)
  useEffect(() => { hydrate(); }, [hydrate]);
  const ids = useMemo(() => new Set(bookmarks.map((b) => b.messageId)), [bookmarks]);
  const isBookmarked = useCallback((messageId: string) => ids.has(messageId), [ids]);
  return { bookmarks, toggle, remove, isBookmarked };
}

type Props = {
  bookmarks: BookmarkEntry[];
  onRemove: (id: string) => void;
  onClose: () => void;
  /** Abre o servidor/canal do favorito e rola até a mensagem */
  onJump?: (serverId: string, channelId: string, messageId: string) => void;
};

export function BookmarksModal({ bookmarks, onRemove, onClose, onJump }: Props) {
  const { servers, setSelectedServer, setSelectedChannel, setViewMode } = useAppStore();
  const go = (b: BookmarkEntry) => {
    const serverId = b.serverId || servers.find((s) => s.channels.some((c) => c.id === b.channelId))?.id;
    if (!serverId) { toast("Canal não encontrado — você saiu do servidor ou ele foi excluído."); return; }
    onClose();
    if (onJump) { onJump(serverId, b.channelId, b.messageId); return; }
    setViewMode("server");
    setSelectedServer(serverId);
    setSelectedChannel(b.channelId);
  };

  return (
    <ModalShell onClose={onClose} maxWidth="max-w-lg">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border">
        <h2 className="text-xl font-bold flex items-center gap-2"><Bookmark className="w-5 h-5 text-yellow-400" /> Mensagens Favoritas</h2>
        <button onClick={onClose} className="p-1 hover:bg-surface-hover rounded"><X className="w-5 h-5 text-zinc-400" /></button>
      </div>
      <div className="p-4 max-h-[60vh] overflow-y-auto space-y-2">
        {bookmarks.length === 0 ? (
          <div className="text-center py-12">
            <Bookmark className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
            <p className="text-sm text-zinc-400">Nenhuma mensagem favoritada</p>
            <p className="text-xs text-zinc-600 mt-1">Clique no ícone de bookmark em qualquer mensagem</p>
          </div>
        ) : bookmarks.map((b) => (
          <div key={b.id} className="bg-surface rounded-lg p-3 group hover:bg-surface-hover transition-colors">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-foreground">{b.username}</span>
                <span className="text-[10px] text-zinc-400">em #{b.channelName}</span>
                <span className="text-[10px] text-zinc-600">{new Date(b.createdAt).toLocaleDateString("pt-BR")}</span>
              </div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => go(b)} className="p-1 hover:bg-surface rounded" title="Ir para a mensagem"><ExternalLink className="w-3.5 h-3.5 text-zinc-400" /></button>
                <button onClick={() => onRemove(b.id)} className="p-1 hover:bg-danger/20 rounded" title="Remover"><Trash2 className="w-3.5 h-3.5 text-red-400" /></button>
              </div>
            </div>
            <p className="text-sm text-zinc-300"><MarkdownText text={b.content} /></p>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}
