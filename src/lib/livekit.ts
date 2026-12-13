// Transmissão de tela via servidor de mídia (LiveKit / SFU): quem compartilha
// codifica a tela uma vez só e o servidor repassa para todos os espectadores.
// Sem as variáveis de ambiente, o app continua no P2P de sempre.

export const LIVEKIT_URL = process.env.NEXT_PUBLIC_LIVEKIT_URL || "";

export function sfuEnabled(): boolean {
  return /^wss?:\/\//.test(LIVEKIT_URL);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

export function sfuRoomName(channelId: string): string {
  return `voice-${channelId.toLowerCase()}`;
}

// Id da sessão de voz (gerado no cliente: "<nome>-xxxxx"). Só caracteres
// seguros, para virar parte da identidade no LiveKit.
export function sanitizeSessionId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 64) return null;
  return /^[\p{L}\p{N}_.\- ]+$/u.test(s) ? s : null;
}

// A identidade começa pelo id do usuário (definido pelo servidor), para que
// ninguém publique se passando por outra conta.
export function sfuIdentity(userId: string, sessionId: string): string {
  return `${userId}:${sessionId}`;
}
