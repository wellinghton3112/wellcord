import { Circle, Moon, MinusCircle, EyeOff } from "lucide-react";

export type Message = {
  id: string;
  user: string;
  user_id?: string;
  avatar: string;
  color: string;
  content: string;
  timestamp: string;
  channelId: string;
  created_at?: string;
  edited_at?: string | null;
  reply_to?: string | null;
  reply_user?: string | null;
  reply_content?: string | null;
  file_url?: string | null;
  file_name?: string | null;
  file_type?: string | null;
  mentions?: string[];
  metadata?: Record<string, any> | null;
  embeds?: WebhookEmbed[] | null;
};

// Embed estilo Discord (usado por webhooks/integrações externas)
export type EmbedField = {
  name: string;
  value: string;
  inline?: boolean;
};

export type WebhookEmbed = {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  author?: { name?: string; url?: string };
  fields?: EmbedField[];
  footer?: { text?: string };
  timestamp?: string;
};

export type Channel = {
  id: string;
  server_id?: string;
  name: string;
  type: "text" | "voice";
  icon?: string;
  image_url?: string;
  slow_mode_seconds?: number;
};

export type Server = {
  id: string;
  name: string;
  icon: string;
  image_url?: string;
  owner_id?: string | null;
  channels: Channel[];
};

export type DMConversation = {
  id: string;
  participants: { id: string; username: string; avatar: string }[];
  otherUser?: { id: string; username: string; avatar: string };
  lastMessage?: { created_at: string } | null;
};

export type DMMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  username: string;
  content: string;
  created_at: string;
  edited_at?: string | null;
  reply_to?: string | null;
  reply_user?: string | null;
  reply_content?: string | null;
  file_url?: string | null;
  file_name?: string | null;
  file_type?: string | null;
  mentions?: string[];
};

export type ReplyTarget = { id: string; user: string; content: string };

export type PendingFile = { url: string; name: string; type: string };

export const MAX_FILE_MB = 10;
// Mesmo limite do banco (supabase-uploads-hardening.sql)
export const MAX_MESSAGE_CHARS = 4000;

export type PollOption = { id: string; label: string; position: number; votes: number; mine: boolean; voters: { id: string; username: string; avatar: string }[] };
export type Poll = {
  id: string;
  question: string;
  username: string;
  user_id?: string | null;
  created_at: string;
  options: PollOption[];
  totalVotes: number;
};

export type PresenceStatus = "online" | "idle" | "dnd" | "invisible";

export type PresenceUser = {
  id: string;
  username: string;
  avatar: string;
  status: PresenceStatus | "offline";
  email?: string;
};

export const statusConfig = {
  online: { label: "Online", color: "bg-[#23A559]", icon: Circle },
  idle: { label: "Ausente", color: "bg-[#F0B132]", icon: Moon },
  dnd: { label: "Não perturbe", color: "bg-[#DA373C]", icon: MinusCircle },
  invisible: { label: "Invisível", color: "bg-zinc-500", icon: EyeOff },
};

export function formatTime(dateStr: string) {
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) return "Hoje às " + time;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return "Ontem às " + time;
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }) + " às " + time;
  } catch { return dateStr; }
}

export type Reaction = { emoji: string; count: number; mine: boolean };
export type ReactionMap = Record<string, Reaction[]>;

export const QUICK_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🔥"];

export function groupReactions(
  rows: { message_id: string; user_id: string; emoji: string }[],
  myId?: string
): ReactionMap {
  const map: ReactionMap = {};
  for (const r of rows) {
    const list = (map[r.message_id] ||= []);
    let g = list.find((x) => x.emoji === r.emoji);
    if (!g) { g = { emoji: r.emoji, count: 0, mine: false }; list.push(g); }
    g.count++;
    if (myId && r.user_id === myId) g.mine = true;
  }
  return map;
}
