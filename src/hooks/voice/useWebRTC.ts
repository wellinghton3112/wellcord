"use client";
import { useRef, useCallback, useEffect } from "react";
import { buildIceServers, hasTurnConfigured } from "@/lib/ice";
import { tuneVideoSender, videoBitrateFor, qualityDims, VIDEO_BITRATE } from "@/lib/video";
import type { ScreenQuality, CodecMode } from "@/lib/video";
import { isPolite, isScreenTrack, shouldInitiate } from "@/lib/voice-tracks";

// peerId -> streamId -> stream (câmera e tela chegam em streams separados)
export type RemoteVideos = Record<string, Record<string, MediaStream>>;

type WebRTCOptions = {
  myIdRef: React.MutableRefObject<string>;
  localStreamRef: React.MutableRefObject<MediaStream | null>;
  screenStreamRef: React.MutableRefObject<MediaStream | null>;
  screenQualityRef: React.MutableRefObject<ScreenQuality>;
  codecModeRef: React.MutableRefObject<CodecMode>;
  // Tela publicada no servidor de mídia: não vai pelo P2P
  screenViaSfuRef?: React.MutableRefObject<string | null>;
  mutedRef: React.MutableRefObject<boolean>;
  deafenedRef: React.MutableRefObject<boolean>;
  channelRef: React.MutableRefObject<any>;
  analysersRef: React.MutableRefObject<Map<string, AnalyserNode>>;
  audioContextRef: React.MutableRefObject<AudioContext | null>;
  setError: (msg: string) => void;
  setRemoteVideos: React.Dispatch<React.SetStateAction<RemoteVideos>>;
  setupAnalyser: (id: string, stream: MediaStream) => void;
  peersRef: React.MutableRefObject<Map<string, RTCPeerConnection>>;
  onPeerFailed?: (peerId: string) => void;
};

const FALLBACK_INITIATE_MS = 4000;

export function useWebRTC(options: WebRTCOptions) {
  const opts = useRef(options);
  useEffect(() => { opts.current = options; });
  const { peersRef } = options;

  const remoteAudiosRef = useRef(new Map<string, HTMLAudioElement>()); // `${peerId}|${streamId}`
  const pendingIceRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const pendingNegRef = useRef(new Map<string, boolean>()); // peerId -> iceRestart
  const makingOfferRef = useRef(new Set<string>());
  const presentRef = useRef(new Set<string>());
  const fallbackTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const send = (event: string, payload: Record<string, unknown>) => {
    opts.current.channelRef.current?.send({ type: "broadcast", event, payload: { from: opts.current.myIdRef.current, ...payload } });
  };

  const negotiate = useCallback(async (peerId: string, iceRestart = false) => {
    const pc = peersRef.current.get(peerId);
    if (!pc || pc.signalingState === "closed") return;
    if (pc.signalingState !== "stable" || makingOfferRef.current.has(peerId)) {
      // Renegocia assim que a troca atual terminar (onsignalingstatechange)
      pendingNegRef.current.set(peerId, iceRestart || !!pendingNegRef.current.get(peerId));
      return;
    }
    makingOfferRef.current.add(peerId);
    try {
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (pc.signalingState !== "stable") { // chegou oferta do outro lado no meio
        pendingNegRef.current.set(peerId, iceRestart);
        return;
      }
      await pc.setLocalDescription(offer);
      send("offer", { to: peerId, sdp: pc.localDescription });
    } catch (e) {
      console.warn(`[voz] falha ao negociar com ${peerId}:`, e);
    } finally {
      makingOfferRef.current.delete(peerId);
    }
  }, [peersRef]);

  const flushIce = async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued?.length) return;
    pendingIceRef.current.delete(peerId);
    for (const c of queued) {
      try { await pc.addIceCandidate(c); } catch {}
    }
  };

  const removePeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) { try { pc.close(); } catch {} }
    peersRef.current.delete(peerId);
    for (const [key, el] of remoteAudiosRef.current) {
      if (key.startsWith(`${peerId}|`)) { el.srcObject = null; el.remove(); remoteAudiosRef.current.delete(key); }
    }
    opts.current.analysersRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
    pendingNegRef.current.delete(peerId);
    makingOfferRef.current.delete(peerId);
    const t = fallbackTimersRef.current.get(peerId);
    if (t) { clearTimeout(t); fallbackTimersRef.current.delete(peerId); }
    opts.current.setRemoteVideos((prev) => {
      if (!prev[peerId]) return prev;
      const n = { ...prev };
      delete n[peerId];
      return n;
    });
  }, [peersRef]);

  const createPeer = useCallback((peerId: string, isInitiator: boolean) => {
    const existing = peersRef.current.get(peerId);
    if (existing) return existing;
    const o = opts.current;
    const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
    peersRef.current.set(peerId, pc);
    const t = fallbackTimersRef.current.get(peerId);
    if (t) { clearTimeout(t); fallbackTimersRef.current.delete(peerId); }

    const local = o.localStreamRef.current;
    let hasAudio = false;
    local?.getTracks().forEach((track) => {
      try { pc.addTrack(track, local); } catch {}
      if (track.kind === "audio") hasAudio = true;
      if (track.kind === "video") tuneVideoSender(pc, track, { screen: false, maxBitrate: VIDEO_BITRATE.camera }).catch(() => {});
    });
    const screen = o.screenViaSfuRef?.current ? null : o.screenStreamRef.current;
    screen?.getTracks().forEach((track) => {
      try { pc.addTrack(track, screen); } catch {}
      if (track.kind === "video") {
        const q = o.screenQualityRef.current;
        tuneVideoSender(pc, track, { screen: true, maxBitrate: videoBitrateFor(q), codec: o.codecModeRef.current, fps: qualityDims(q)?.[2] }).catch(() => {});
      }
    });
    // Ouvinte sem microfone: pede o áudio do outro lado mesmo sem enviar nada
    if (!hasAudio && isInitiator) { try { pc.addTransceiver("audio", { direction: "recvonly" }); } catch {} }

    pc.onicecandidate = (e) => {
      if (e.candidate) send("ice", { to: peerId, candidate: e.candidate.toJSON() });
    };

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === "stable" && pendingNegRef.current.has(peerId)) {
        const restart = !!pendingNegRef.current.get(peerId);
        pendingNegRef.current.delete(peerId);
        negotiate(peerId, restart);
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (e.track.kind === "audio") {
        const key = `${peerId}|${stream.id}`;
        let audio = remoteAudiosRef.current.get(key);
        if (!audio) {
          audio = document.createElement("audio");
          audio.autoplay = true;
          (audio as any).playsInline = true;
          document.body.appendChild(audio);
          remoteAudiosRef.current.set(key, audio);
        }
        audio.srcObject = stream;
        audio.muted = opts.current.deafenedRef.current;
        audio.play().catch(() => opts.current.setError("Clique em qualquer lugar para ativar o áudio"));
        // Indicador "falando" só pelo microfone (primeiro áudio do par)
        if (!opts.current.analysersRef.current.has(peerId)) opts.current.setupAnalyser(peerId, stream);
        e.track.addEventListener("ended", () => {
          if (stream.getAudioTracks().every((t) => t.readyState === "ended")) {
            audio!.srcObject = null; audio!.remove(); remoteAudiosRef.current.delete(key);
          }
        });
        return;
      }
      // Vídeo: re-renderiza quando a trilha liga/desliga (câmera desligada
      // do outro lado vira "muted"/removida, sem isso ficava o último quadro).
      const bump = () => opts.current.setRemoteVideos((prev) => {
        if (!peersRef.current.has(peerId)) return prev;
        return { ...prev, [peerId]: { ...(prev[peerId] || {}), [stream.id]: stream } };
      });
      e.track.addEventListener("mute", bump);
      e.track.addEventListener("unmute", bump);
      e.track.addEventListener("ended", bump);
      stream.addEventListener("removetrack", bump);
      bump();
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        (pc as any).__iceRestarts = 0;
        return;
      }
      if (pc.connectionState === "failed") {
        const retries = Number((pc as any).__iceRestarts || 0);
        if (retries < 2) {
          (pc as any).__iceRestarts = retries + 1;
          // Só um lado reinicia, para não cruzar ofertas
          if (shouldInitiate(opts.current.myIdRef.current, peerId)) negotiate(peerId, true);
          return;
        }
        if (!hasTurnConfigured()) {
          opts.current.setError("Conexão de voz falhou (NAT restrito?). Sem TURN configurado, alguns pares não conectam — avise o admin.");
        }
        removePeer(peerId);
        opts.current.onPeerFailed?.(peerId);
      }
    };

    if (isInitiator) negotiate(peerId);
    return pc;
  }, [peersRef, negotiate, removePeer]);

  // ---- Sinalização ----
  const handleOffer = useCallback(async (from: string, sdp: RTCSessionDescriptionInit) => {
    const pc = createPeer(from, false);
    const polite = isPolite(opts.current.myIdRef.current, from);
    const collision = makingOfferRef.current.has(from) || pc.signalingState !== "stable";
    if (collision && !polite) return; // o outro lado (polite) vai ceder
    try {
      if (collision) {
        await pc.setLocalDescription({ type: "rollback" });
        pendingNegRef.current.set(from, !!pendingNegRef.current.get(from)); // refaz nossa oferta depois
      }
      await pc.setRemoteDescription(sdp);
      await flushIce(from, pc);
      await pc.setLocalDescription(await pc.createAnswer());
      send("answer", { to: from, sdp: pc.localDescription });
    } catch (e) {
      console.warn(`[voz] oferta de ${from} falhou:`, e);
    }
  }, [createPeer]);

  const handleAnswer = useCallback(async (from: string, sdp: RTCSessionDescriptionInit) => {
    const pc = peersRef.current.get(from);
    if (!pc || pc.signalingState !== "have-local-offer") return;
    try {
      await pc.setRemoteDescription(sdp);
      await flushIce(from, pc);
    } catch (e) {
      console.warn(`[voz] resposta de ${from} ignorada:`, e);
    }
  }, [peersRef]);

  const handleIce = useCallback(async (from: string, candidate: RTCIceCandidateInit) => {
    if (!candidate) return;
    const pc = peersRef.current.get(from);
    // Candidato antes da oferta/resposta: guarda e aplica depois (antes era perdido)
    if (!pc || !pc.remoteDescription) {
      const q = pendingIceRef.current.get(from) || [];
      if (q.length < 100) q.push(candidate);
      pendingIceRef.current.set(from, q);
      return;
    }
    try { await pc.addIceCandidate(candidate); } catch {}
  }, [peersRef]);

  // Presença mudou: conecta com quem chegou, limpa quem saiu
  const syncPeers = useCallback((ids: string[]) => {
    const me = opts.current.myIdRef.current;
    const present = new Set(ids.filter((id) => id !== me));
    presentRef.current = present;
    present.forEach((id) => {
      if (peersRef.current.has(id) || fallbackTimersRef.current.has(id)) return;
      if (shouldInitiate(me, id)) { createPeer(id, true); return; }
      // O outro lado deveria oferecer; se não oferecer, oferecemos nós.
      fallbackTimersRef.current.set(id, setTimeout(() => {
        fallbackTimersRef.current.delete(id);
        if (presentRef.current.has(id) && !peersRef.current.has(id)) createPeer(id, true);
      }, FALLBACK_INITIATE_MS));
    });
    [...peersRef.current.keys()].forEach((id) => { if (!present.has(id)) removePeer(id); });
    [...fallbackTimersRef.current.keys()].forEach((id) => {
      if (!present.has(id)) { clearTimeout(fallbackTimersRef.current.get(id)); fallbackTimersRef.current.delete(id); }
    });
  }, [peersRef, createPeer, removePeer]);

  const renegotiate = useCallback(async () => {
    await Promise.all([...peersRef.current.keys()].map((id) => negotiate(id)));
  }, [peersRef, negotiate]);

  // Troca a trilha do microfone (RNNoise liga/desliga) sem desmutar
  const swapAudioTrack = useCallback(async (track: MediaStreamTrack | null, prev?: MediaStreamTrack | null) => {
    if (!track) return;
    track.enabled = !opts.current.mutedRef.current;
    for (const pc of peersRef.current.values()) {
      const senders = pc.getSenders();
      const sender = (prev && senders.find((s) => s.track === prev))
        || senders.find((s) => s.track?.kind === "audio" && !isScreenTrack(s.track));
      if (sender) { try { await sender.replaceTrack(track); } catch {} }
    }
  }, [peersRef]);

  const setRemoteAudioMuted = useCallback((muted: boolean) => {
    remoteAudiosRef.current.forEach((a) => { a.muted = muted; });
  }, []);

  const cleanupPeers = useCallback(() => {
    [...peersRef.current.keys()].forEach((id) => removePeer(id));
    peersRef.current.clear();
    remoteAudiosRef.current.forEach((a) => { a.srcObject = null; a.remove(); });
    remoteAudiosRef.current.clear();
    fallbackTimersRef.current.forEach((t) => clearTimeout(t));
    fallbackTimersRef.current.clear();
    pendingIceRef.current.clear();
    pendingNegRef.current.clear();
    presentRef.current = new Set();
    opts.current.analysersRef.current.clear();
    const ctx = opts.current.audioContextRef.current;
    if (ctx) {
      try { ctx.close(); } catch {}
      opts.current.audioContextRef.current = null;
    }
  }, [peersRef, removePeer]);

  return {
    createPeer,
    removePeer,
    syncPeers,
    handleOffer,
    handleAnswer,
    handleIce,
    renegotiate,
    swapAudioTrack,
    setRemoteAudioMuted,
    cleanupPeers,
  };
}
