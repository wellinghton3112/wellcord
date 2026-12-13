// Helpers puros da chamada de voz/vídeo (testáveis sem navegador).

// Trilhas da transmissão de tela (vídeo + áudio do sistema). Ficam fora do
// stream do microfone/câmera para que mutar, trocar o RNNoise ou desligar a
// câmera nunca mexa nelas.
const screenTracks = new WeakSet<MediaStreamTrack>();
export function markScreenTrack(t: MediaStreamTrack) { screenTracks.add(t); }
export function isScreenTrack(t: MediaStreamTrack | null | undefined) { return !!t && screenTracks.has(t); }

// Sessão de voz sem sinal de vida (heartbeat) há mais que isso é considerada
// abandonada (aba fechada à força, queda de energia, etc.).
export const VOICE_STALE_MS = 2 * 60 * 1000;
export const VOICE_HEARTBEAT_MS = 45 * 1000;

export function isFreshSession(lastSeen: string | null | undefined, now = Date.now()) {
  if (!lastSeen) return true; // banco antigo, sem a coluna
  const t = new Date(lastSeen).getTime();
  if (Number.isNaN(t)) return true;
  return now - t < VOICE_STALE_MS;
}

// Só um dos lados inicia a conexão (evita "glare" com os dois mandando
// oferta ao mesmo tempo). Quem inicia é o lado "impolite"; o outro cede.
export function shouldInitiate(myId: string, peerId: string) { return myId > peerId; }
export function isPolite(myId: string, peerId: string) { return myId < peerId; }

type TrackLike = { kind: string; readyState: string; enabled?: boolean };
type StreamLike = { id: string; getVideoTracks: () => TrackLike[] };

// Não usamos track.muted: o Chrome às vezes deixa a trilha remota marcada como
// muda mesmo recebendo quadros (após negociação simultânea). Quem diz se a
// câmera/tela está ligada é o estado anunciado na presença.
export function hasLiveVideo(stream: StreamLike | null | undefined) {
  return !!stream && stream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled !== false);
}

// Um par pode mandar câmera e tela ao mesmo tempo (streams diferentes).
// Tela vira o vídeo principal e a câmera vai para o canto (PiP).
// screenId/cameraId vêm da presença; `undefined` = cliente antigo que não
// anuncia, então vale qualquer vídeo vivo.
export function pickPeerVideos<S extends StreamLike>(
  streams: Record<string, S> | undefined,
  screenId?: string | null,
  cameraId?: string | null,
) {
  const none = { main: null as S | null, pip: null as S | null };
  const all = streams || {};
  if (screenId === undefined && cameraId === undefined) {
    const live = Object.values(all).filter((s) => hasLiveVideo(s));
    return live.length ? { main: live[live.length - 1], pip: null as S | null } : none;
  }
  const screen = screenId && hasLiveVideo(all[screenId]) ? all[screenId] : null;
  const cam = cameraId && hasLiveVideo(all[cameraId]) ? all[cameraId] : null;
  if (screen) return { main: screen, pip: cam };
  return { main: cam, pip: null as S | null };
}

// Tela vinda do servidor de mídia (LiveKit) tem prioridade; a câmera do P2P
// vira o quadrinho no canto.
export function pickPeerVideosWithSfu<S extends StreamLike>(
  streams: Record<string, S> | undefined,
  screenId: string | null | undefined,
  cameraId: string | null | undefined,
  sfuScreen: S | null | undefined,
) {
  if (sfuScreen && hasLiveVideo(sfuScreen)) {
    const cam = cameraId && streams && hasLiveVideo(streams[cameraId]) ? streams[cameraId] : null;
    return { main: sfuScreen as S | null, pip: cam as S | null };
  }
  return pickPeerVideos(streams, screenId, cameraId);
}
