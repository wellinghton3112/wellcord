"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { Mic, MicOff, PhoneOff, Headphones, HeadphoneOff, Volume2, Video, VideoOff, Monitor, MonitorOff, Maximize2, X, Waves, Eye, EyeOff } from "lucide-react";
import { useVoice } from "@/context/VoiceContext";
import { hasTurnConfigured } from "@/lib/ice";
import { SCREEN_QUALITIES, qualityLabel, VIDEO_BITRATE, tuneVideoSender, diagnoseSend } from "@/lib/video";
import { pickPeerVideosWithSfu, VOICE_HEARTBEAT_MS } from "@/lib/voice-tracks";
import { useSfuScreen } from "@/hooks/voice/useSfuScreen";
import Avatar from "@/components/Avatar";
import ScreenPickerModal from "@/components/modals/ScreenPickerModal";
import { useWebRTC, type RemoteVideos } from "@/hooks/voice/useWebRTC";
import { useScreenShare } from "@/hooks/voice/useScreenShare";
import { useNoiseSuppression } from "@/hooks/voice/useNoiseSuppression";
import { useSpeakingDetection } from "@/hooks/voice/useSpeakingDetection";
import { useVideoQuality } from "@/hooks/voice/useVideoQuality";

type Props = {
  channelId: string;
  username: string;
  status?: string;
  channelName?: string;
  serverName?: string;
  avatar?: string;
};

type Peer = {
  id: string;
  username: string;
  avatar?: string;
  muted?: boolean;
  deafened?: boolean;
  screenId?: string | null;
  cameraId?: string | null;
  screenSfu?: string | null; // identidade no servidor de mídia quando a tela sai por lá
};

// Um <video> por trilha: se a câmera do outro foi desligada e religada, o
// stream remoto pode ter uma trilha velha antes da nova.
const trackStreams = new WeakMap<MediaStreamTrack, MediaStream>();
function playable(stream: MediaStream | null) {
  if (!stream) return null;
  const vt = stream.getVideoTracks().filter((t) => t.readyState === "live").pop();
  if (!vt) return null;
  let s = trackStreams.get(vt);
  if (!s) { s = new MediaStream([vt]); trackStreams.set(vt, s); }
  return s;
}

export default function VoiceChannel({ channelId, username, status, channelName, serverName, avatar }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const { setParticipants, setStatus: setVoiceStatus, controlsRef } = useVoice();
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [error, setError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [hiddenVideo, setHiddenVideo] = useState<Record<string, boolean>>({});
  const [remoteVideos, setRemoteVideos] = useState<RemoteVideos>({});
  const [sessionChannel, setSessionChannel] = useState<string | null>(null);

  const expandedVideoRef = useRef<HTMLVideoElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const expandedRef = useRef<HTMLDivElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null); // mic (cru ou RNNoise) + câmera
  const rawStreamRef = useRef<MediaStream | null>(null); // mic cru
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserNode>>(new Map());
  const channelRef = useRef<any>(null);
  const leaveRef = useRef<() => void>(() => {});
  const sessionChannelRef = useRef<string | null>(null);
  const myIdRef = useRef<string>("");
  const joiningRef = useRef(false);
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const mutedBeforeDeafenRef = useRef(false);
  const cleanedUpRef = useRef(false);
  const authRef = useRef<{ userId: string; token: string } | null>(null);

  const {
    speaking,
    setupAnalyser: setupSpeakingAnalyser,
    startSpeakingLoop,
    stopSpeakingLoop,
  } = useSpeakingDetection();

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const renegotiateRef = useRef<() => Promise<void>>(async () => {});

  const sfu = useSfuScreen({
    channelId,
    myIdRef,
    deafenedRef,
    watching: peers.map((p) => p.screenSfu).filter((x): x is string => !!x),
  });

  const screenShare = useScreenShare({
    peersRef,
    localVideoRef,
    renegotiate: useCallback(async () => renegotiateRef.current(), []),
    setError,
    sfu,
  });

  const peerVideos = (p: Peer | null | undefined) =>
    p ? pickPeerVideosWithSfu(remoteVideos[p.id], p.screenId, p.cameraId, p.screenSfu ? sfu.streams[p.screenSfu] : null) : { main: null, pip: null };

  const webrtc = useWebRTC({
    myIdRef,
    localStreamRef,
    screenStreamRef: screenShare.screenStreamRef,
    screenQualityRef: screenShare.screenQualityRef,
    codecModeRef: screenShare.codecModeRef,
    screenViaSfuRef: screenShare.sfuIdRef,
    mutedRef,
    deafenedRef,
    channelRef,
    analysersRef,
    audioContextRef,
    setError,
    setRemoteVideos,
    setupAnalyser: useCallback((id: string, s: MediaStream) => setupSpeakingAnalyser(id, s, audioContextRef, analysersRef), [setupSpeakingAnalyser]),
    peersRef,
  });

  const { renegotiate, swapAudioTrack, cleanupPeers, setRemoteAudioMuted, syncPeers, handleOffer, handleAnswer, handleIce } = webrtc;
  useEffect(() => { renegotiateRef.current = renegotiate; }, [renegotiate]);

  const { peerQuality } = useVideoQuality({ joined, peers, peersRef });

  const { denoise, denoiseActive, toggleDenoise: toggleDenoiseHook, initDenoise, cleanupDenoise } = useNoiseSuppression({
    localStreamRef,
    rawStreamRef,
    swapAudioTrack,
  });

  useEffect(() => {
    if (!myIdRef.current) myIdRef.current = `${username}-${Math.random().toString(36).slice(2, 7)}`;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Vídeo local: tela tem prioridade; câmera aparece no canto
  useEffect(() => {
    const v = localVideoRef.current;
    if (!v) return;
    const vt = screenShare.screenOn ? screenShare.screenTrackRef.current : cameraOn ? cameraTrackRef.current : null;
    if (vt) {
      if ((v.srcObject as MediaStream | null)?.getVideoTracks()[0] !== vt) {
        v.srcObject = new MediaStream([vt]);
        v.play().catch(() => {});
      }
    } else if (v.srcObject) v.srcObject = null;
  }, [cameraOn, screenShare.screenOn, joined, screenShare.screenTrackRef]);

  useEffect(() => {
    if (!expanded) return;
    const v = expandedVideoRef.current;
    if (!v) return;
    const src = expanded === "local"
      ? localVideoRef.current?.srcObject as MediaStream | null
      : (() => { const pr = peers.find((p) => p.id === expanded); return playable(peerVideos(pr).main); })();
    if (src && v.srcObject !== src) {
      v.srcObject = src;
      v.play().catch(() => {});
    }
  }, [expanded, remoteVideos, peers, cameraOn, screenShare.screenOn, sfu.streams]); // eslint-disable-line react-hooks/exhaustive-deps

  // Estado visível para os outros (mutado, surdo, qual stream é a tela)
  const trackPresence = () => {
    channelRef.current?.track({
      id: myIdRef.current,
      username,
      avatar: avatar || "😎",
      muted: mutedRef.current,
      deafened: deafenedRef.current,
      screenId: screenShare.sfuIdRef.current ? null : screenShare.screenStreamRef.current?.id || null,
      screenSfu: screenShare.sfuIdRef.current,
      cameraId: cameraTrackRef.current ? localStreamRef.current?.id || null : null,
    });
  };
  const trackPresenceRef = useRef(trackPresence);
  useEffect(() => { trackPresenceRef.current = trackPresence; });
  useEffect(() => { if (joined) trackPresenceRef.current(); }, [screenShare.screenOn, cameraOn, joined]);

  // "Falando..." mede o que os outros ouvem (depois do RNNoise). Medir o mic
  // cru fazia o ruído de fundo acender o indicador o tempo todo.
  const attachLocalAnalyser = () => {
    const t = localStreamRef.current?.getAudioTracks()[0];
    if (t) setupSpeakingAnalyser("local", new MediaStream([t]), audioContextRef, analysersRef);
  };

  const maybeEndCall = (cid?: string | null) => {
    const target = cid || sessionChannelRef.current || channelId;
    supabase
      .from("voice_sessions")
      .select("user_id", { count: "exact", head: true })
      .eq("channel_id", target)
      .then(({ count }) => {
        if (!count) supabase.from("voice_calls").delete().eq("channel_id", target).then(() => {});
      });
  };

  const cleanup = () => {
    if (cleanedUpRef.current) return;
    cleanedUpRef.current = true;
    stopSpeakingLoop();
    cleanupDenoise();
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((t) => t.stop());
      rawStreamRef.current = null;
    }
    if (channelRef.current) {
      try { supabase.removeChannel(channelRef.current); } catch {}
      channelRef.current = null;
    }
    cleanupPeers();
    sfu.disconnect();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    cameraTrackRef.current = null;
    screenShare.cleanupScreen();
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setRemoteVideos({});
    setParticipants(sessionChannelRef.current || channelId, []);
  };

  const cleanupAndLeave = async () => {
    const cid = sessionChannelRef.current;
    const { data: { user } } = await supabase.auth.getUser();
    if (user && cid) {
      await supabase.from("voice_sessions").delete().eq("channel_id", cid).eq("user_id", user.id);
      maybeEndCall(cid);
    }
    cleanup();
  };

  useEffect(() => {
    return () => { cleanupAndLeave(); cleanedUpRef.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Batimento: mantém a sessão "viva" no banco. Sessões sem batimento (aba
  // fechada à força, queda) são limpas por voice_prune e somem das listas.
  useEffect(() => {
    if (!joined || !sessionChannel) return;
    const beat = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      authRef.current = { userId: session.user.id, token: session.access_token };
      await supabase.from("voice_sessions").upsert(
        { channel_id: sessionChannel, user_id: session.user.id, username, last_seen: new Date().toISOString() },
        { onConflict: "channel_id,user_id" },
      );
    };
    const iv = setInterval(() => { beat().catch(() => {}); }, VOICE_HEARTBEAT_MS);
    return () => clearInterval(iv);
  }, [joined, sessionChannel, supabase, username]);

  useEffect(() => {
    const handleOffline = () => {
      if (joined) {
        leaveRef.current();
        setError("Desconectado da voz porque ficou sem internet");
      }
    };
    // Fechar a aba: sai da sessão no banco (keepalive sobrevive ao fechamento)
    const handlePageHide = () => {
      if (!joined) return;
      const cid = sessionChannelRef.current;
      const auth = authRef.current;
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (cid && auth && url && key) {
        try {
          fetch(`${url}/rest/v1/voice_sessions?channel_id=eq.${encodeURIComponent(cid)}&user_id=eq.${encodeURIComponent(auth.userId)}`, {
            method: "DELETE",
            keepalive: true,
            headers: { apikey: key, Authorization: `Bearer ${auth.token}` },
          }).catch(() => {});
        } catch {}
      }
      cleanupPeers();
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, [joined, cleanupPeers]);

  const testMic = async () => {
    setError("Testando microfone...");
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Seu navegador não suporta microfone ou a página não está em HTTPS. Use Chrome, Edge ou Firefox.");
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      setError("✅ Microfone OK! Agora clique em Entrar na voz.");
    } catch (e: any) {
      console.error(e);
      if (e.name === "NotFoundError") setError("Nenhum microfone encontrado. Plugue um headset ou teste no celular. Você ainda pode entrar na voz como ouvinte.");
      else setError(`Teste falhou: ${e.name}: ${e.message}. Veja o cadeado 🔒 > Microfone > Permitir ou teste no celular.`);
    }
  };

  const join = async (asListener = false) => {
    if (joiningRef.current) return;
    joiningRef.current = true;
    if (joined && sessionChannelRef.current && sessionChannelRef.current !== channelId) {
      await leave();
    }
    if ((joined && sessionChannelRef.current === channelId) || channelRef.current) { joiningRef.current = false; return; }
    sessionChannelRef.current = channelId;
    setSessionChannel(channelId);
    if (!myIdRef.current) myIdRef.current = `${username}-${Math.random().toString(36).slice(2, 7)}`;
    setError("");
    mutedRef.current = false;
    deafenedRef.current = false;
    let stream: MediaStream | null = null;
    try {
      if (!asListener) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Navegador sem suporte a microfone. Use Chrome/Edge/Firefox em HTTPS.");
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: !denoise, autoGainControl: true }, video: false });
        } catch (e: any) {
          if (e.name === "NotFoundError") {
            setError("Sem microfone: entrando como ouvinte. Você ouve, mas não fala. Plugue um microfone para falar.");
          } else throw e;
        }
      }
      localStreamRef.current = stream;
      rawStreamRef.current = stream;
      if (stream) await initDenoise(stream);
      attachLocalAnalyser();
      if (channelRef.current) { try { supabase.removeChannel(channelRef.current); } catch {} channelRef.current = null; }
      const ch = supabase.channel(`voice:${channelId}`, { config: { presence: { key: myIdRef.current }, broadcast: { self: false } } });
      channelRef.current = ch;

      ch.on("broadcast", { event: "offer" }, ({ payload }: any) => {
        if (payload?.to === myIdRef.current && payload.sdp) handleOffer(payload.from, payload.sdp);
      });
      ch.on("broadcast", { event: "answer" }, ({ payload }: any) => {
        if (payload?.to === myIdRef.current && payload.sdp) handleAnswer(payload.from, payload.sdp);
      });
      ch.on("broadcast", { event: "ice" }, ({ payload }: any) => {
        if (payload?.to === myIdRef.current) handleIce(payload.from, payload.candidate);
      });

      ch.on("presence", { event: "sync" }, () => {
        if (cleanedUpRef.current) return;
        const state: any = ch.presenceState();
        const seen = new Map<string, Peer>();
        Object.values(state).forEach((arr: any) => {
          const metas = arr as any[];
          const p = metas[metas.length - 1]; // estado mais recente
          const pid = p?.id || p?.user_id;
          if (!pid) return;
          seen.set(pid, {
            id: pid,
            username: p.username || pid.split("-")[0],
            avatar: p.avatar || "😎",
            muted: !!p.muted,
            deafened: !!p.deafened,
            screenId: p.screenId === undefined ? undefined : p.screenId || null,
            cameraId: p.cameraId === undefined ? undefined : p.cameraId || null,
            screenSfu: typeof p.screenSfu === "string" ? p.screenSfu : null,
          });
        });
        syncPeers([...seen.keys()]);
        const peerList = [...seen.values()];
        setPeers(peerList.filter((p) => p.id !== myIdRef.current));
        setParticipants(channelId, peerList);
      });

      ch.subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          trackPresence();
          const { data: { session } } = await supabase.auth.getSession();
          const user = session?.user;
          if (user && session) {
            authRef.current = { userId: user.id, token: session.access_token };
            // Limpa sessões abandonadas antes de decidir se a chamada é nova
            try { await supabase.rpc("voice_prune", { p_channel: channelId }); } catch {}
            await supabase.from("voice_sessions").delete().eq("channel_id", channelId).eq("user_id", user.id);
            const { count } = await supabase.from("voice_sessions").select("user_id", { count: "exact", head: true }).eq("channel_id", channelId);
            if (!count) {
              await supabase.from("voice_calls").upsert({ channel_id: channelId, started_at: new Date().toISOString() }, { onConflict: "channel_id" });
            }
            const now = new Date().toISOString();
            const { error: upErr } = await supabase.from("voice_sessions").upsert({ channel_id: channelId, user_id: user.id, username, joined_at: now, last_seen: now }, { onConflict: "channel_id,user_id" });
            // Banco sem a coluna last_seen (migração pendente): grava sem ela
            if (upErr) await supabase.from("voice_sessions").upsert({ channel_id: channelId, user_id: user.id, username, joined_at: now }, { onConflict: "channel_id,user_id" });
          }
          setJoined(true);
          startSpeakingLoop(analysersRef, channelRef);
        }
      });
    } catch (e: any) {
      sessionChannelRef.current = null;
      setSessionChannel(null);
      if (e.name === "NotFoundError" || e.message?.includes("Requested device")) {
        setError("Microfone não encontrado. Verifique: 1) Windows > Configurações > Privacidade > Microfone > Permitir 2) Chrome > cadeado na barra de endereço > Microfone > Permitir 3) Nenhum outro app usando o mic. Tente no celular!");
      } else if (e.name === "NotAllowedError") {
        setError("Permissão negada. Clique no cadeado 🔒 ao lado da URL > Microfone > Permitir e recarregue.");
      } else {
        setError(e.message || "Erro ao acessar microfone");
      }
    } finally {
      joiningRef.current = false;
    }
  };

  const leave = async () => {
    await cleanupAndLeave();
    cleanedUpRef.current = false;
    sessionChannelRef.current = null;
    setSessionChannel(null);
    setJoined(false);
    setPeers([]);
    setExpanded(null);
    setHiddenVideo({});
    setCameraOn(false);
    mutedRef.current = false;
    deafenedRef.current = false;
    setMuted(false);
    setDeafened(false);
  };

  useEffect(() => { leaveRef.current = leave; });

  useEffect(() => {
    if (!window.wellcord) return;
    const offPtt = window.wellcord.ptt.onPress(() => {
      try {
        const raw = localStorage.getItem("wellcord-ptt");
        const enabled = raw ? JSON.parse(raw).enabled : false;
        if (enabled && channelRef.current) controlsRef.current?.toggleMute();
      } catch {}
    });
    const offCtl = window.wellcord.voice.onControl((action) => {
      if (action === "leave") leaveRef.current();
    });
    return () => { offPtt(); offCtl(); };
  }, [controlsRef]);

  const toggleHideVideo = (peerId: string) => {
    setHiddenVideo((prev) => {
      const next = { ...prev, [peerId]: !prev[peerId] };
      if (next[peerId] && expanded === peerId) setExpanded(null);
      return next;
    });
  };

  const toggleFullscreen = () => {
    if (!expandedRef.current) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else expandedRef.current.requestFullscreen().catch(() => {});
  };

  const setMicEnabled = (on: boolean) => {
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = on; });
  };

  const toggleMute = () => {
    if (deafenedRef.current) {
      // Desmutar estando surdo também volta a ouvir (como no Discord)
      deafenedRef.current = false;
      setDeafened(false);
      setRemoteAudioMuted(false);
      sfu.setAudioMuted(false);
      mutedRef.current = false;
    } else {
      mutedRef.current = !mutedRef.current;
    }
    setMuted(mutedRef.current);
    setMicEnabled(!mutedRef.current);
    trackPresence();
  };

  const toggleDeafen = () => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    setRemoteAudioMuted(next);
    sfu.setAudioMuted(next);
    if (next) {
      mutedBeforeDeafenRef.current = mutedRef.current;
      mutedRef.current = true;
    } else {
      mutedRef.current = mutedBeforeDeafenRef.current; // volta ao mute de antes
    }
    setMuted(mutedRef.current);
    setMicEnabled(!mutedRef.current);
    trackPresence();
  };

  useEffect(() => {
    controlsRef.current = { toggleMute, toggleDeafen, leave };
  });
  useEffect(() => {
    setVoiceStatus({
      joined,
      channelId: sessionChannel || channelId,
      ...(channelName ? { channelName } : {}),
      ...(serverName ? { serverName } : {}),
      muted,
      deafened,
    } as any);
  }, [joined, muted, deafened, sessionChannel, channelId]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopCamera = async () => {
    const t = cameraTrackRef.current;
    cameraTrackRef.current = null;
    if (t) {
      t.onended = null;
      t.stop();
      try { localStreamRef.current?.removeTrack(t); } catch {}
      // Só a câmera: a transmissão de tela continua
      peersRef.current.forEach((pc) => {
        pc.getSenders().filter((s) => s.track === t).forEach((s) => { try { pc.removeTrack(s); } catch {} });
      });
    }
    setCameraOn(false);
    await renegotiate();
  };

  const toggleCamera = async () => {
    if (cameraOn) { await stopCamera(); return; }
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
      const track = cam.getVideoTracks()[0];
      if (!localStreamRef.current) localStreamRef.current = new MediaStream();
      const local = localStreamRef.current;
      local.addTrack(track);
      cameraTrackRef.current = track;
      track.onended = () => { if (cameraTrackRef.current === track) stopCamera(); }; // câmera desconectada
      peersRef.current.forEach((pc) => {
        try { pc.addTrack(track, local); } catch {}
        tuneVideoSender(pc, track, { screen: false, maxBitrate: VIDEO_BITRATE.camera }).catch(() => {});
      });
      setCameraOn(true);
      await renegotiate();
    } catch (e: any) {
      if (e?.name === "NotAllowedError") setError("Permissão da câmera negada. Clique no cadeado 🔒 > Câmera > Permitir.");
      else if (e?.name === "NotFoundError") setError("Nenhuma câmera encontrada.");
      else setError(e?.message || "Erro ao ligar a câmera");
    }
  };

  const toggleDenoiseUI = async () => {
    await toggleDenoiseHook(joined, setError);
    attachLocalAnalyser(); // a trilha enviada mudou
  };

  if (joined && sessionChannel && sessionChannel !== channelId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
        <Volume2 className="w-16 h-16 text-success animate-pulse" />
        <div>
          <h2 className="text-xl font-bold">Você está em outra chamada</h2>
          <p className="text-zinc-400 mt-2 max-w-md">Sua voz continua ativa. Para entrar em #{channelName || "este canal"}, saia da atual primeiro.</p>
          {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
        </div>
        <button onClick={() => join(false)} className="bg-accent hover:bg-accent-hover text-white px-8 py-3 rounded-full font-bold">
          Sair e entrar aqui
        </button>
      </div>
    );
  }

  if (!joined) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-6 p-8 text-center">
        <Volume2 className="w-20 h-20 text-zinc-400" />
        <div>
          <h2 className="text-2xl font-bold">Canal de voz</h2>
          <p className="text-zinc-400 mt-2 max-w-md">Converse por voz com seus amigos. Áudio P2P via WebRTC com sinalização pelo Supabase Realtime.</p>
          {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
        </div>
        <button onClick={() => join(false)} className="bg-success hover:bg-success-hover text-white px-8 py-3 rounded-full font-bold flex items-center gap-2">
          <PhoneOff className="w-5 h-5 rotate-[-135deg]" /> Entrar na voz
        </button>
        <button onClick={() => join(true)} className="bg-accent hover:bg-accent-hover text-white px-6 py-2 rounded-full text-sm">Entrar como ouvinte</button>
        <button onClick={testMic} className="bg-surface-hover hover:bg-surface-active text-white px-6 py-2 rounded-full text-sm">Testar microfone</button>
        <p className="text-xs text-zinc-400">Seu navegador vai pedir permissão para usar o microfone.</p>
        {!hasTurnConfigured() && <p className="text-[11px] text-amber-400/80 max-w-md">Modo STUN: voz direta funciona na maioria das redes. Atrás de NAT restrito pode falhar — TURN será ativado pelo admin em breve.</p>}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-hidden">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="font-bold flex items-center gap-2"><Volume2 className="w-5 h-5" /> Conectado — {peers.length + 1} no canal</h2>
        <div className="flex items-center gap-2">
          {screenShare.screenOn && (
            <div className="flex items-center gap-1 bg-surface rounded-full p-1 flex-wrap justify-end" title="Qualidade da transmissão de tela (aplica ao vivo)">
              {SCREEN_QUALITIES.map((q) => (
                <button
                  key={q}
                  onClick={() => screenShare.changeScreenQuality(q)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${screenShare.screenQuality === q ? "bg-accent text-white" : "text-zinc-400 hover:text-foreground"}`}
                >
                  {qualityLabel(q)}
                </button>
              ))}
              <span className="w-px h-4 bg-border mx-1" />
              <button
                onClick={() => screenShare.changeCodecMode(screenShare.codecMode === "sharp" ? "smooth" : "sharp")}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${screenShare.codecMode === "smooth" ? "bg-success text-white" : "bg-surface text-zinc-400 hover:text-foreground"}`}
                title={screenShare.codecMode === "sharp" ? "VP9 nítido (CPU). Clique p/ H264 fluido (GPU)." : "H264 fluido via hardware. Clique p/ VP9 nítido."}
              >
                {screenShare.codecMode === "sharp" ? "Nítido" : "Fluido"}
              </button>
            </div>
          )}
          {screenShare.screenOn && screenShare.sendStats && (() => {
            const s = screenShare.sendStats;
            const d = diagnoseSend(s);
            const color = d.level === "ok" ? "bg-success" : d.level === "warn" ? "bg-yellow-500" : "bg-danger";
            return (
              <div
                className="flex items-center gap-2 bg-surface rounded-full px-3 py-1 text-xs text-zinc-300 whitespace-nowrap"
                title={d.reason || "Transmissão saindo na taxa esperada"}
                data-testid="send-stats"
              >
                <span className={`w-2 h-2 rounded-full ${color}`} />
                <span className="font-semibold text-foreground">{s.fps}/{s.target} fps</span>
                {s.width > 0 && <span>{s.width}×{s.height}</span>}
                <span>{s.mbps.toFixed(1)} Mbps</span>
                {s.captureFps !== null && <span className="text-zinc-400">captura {s.captureFps} fps</span>}
                {d.short && <span className={d.level === "bad" ? "text-danger font-semibold" : "text-yellow-400 font-semibold"}>{s.warmup && d.short === "Ajustando…" ? d.short : `Gargalo: ${d.short}`}</span>}
              </div>
            );
          })()}
          <button onClick={leave} className="bg-danger hover:bg-danger-hover text-white px-4 py-1.5 rounded-full text-sm font-medium flex items-center gap-2"><PhoneOff className="w-4 h-4" /> Sair</button>
        </div>
      </div>

      {expanded && (() => {
        const isLocal = expanded === "local";
        const peer = !isLocal ? peers.find((p) => p.id === expanded) : null;
        const remote = !isLocal ? peerVideos(peer).main : null;
        const hasRemoteVideo = !!remote && !hiddenVideo[expanded];
        const showVideo = isLocal ? (cameraOn || screenShare.screenOn) : hasRemoteVideo;
        return (
          <div ref={expandedRef} className="w-full flex-1 min-h-[240px] bg-black rounded-lg overflow-hidden relative group">
            {showVideo ? (
              <video ref={expandedVideoRef} autoPlay playsInline muted className="w-full h-full object-contain bg-black" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-surface">
                <Avatar src={isLocal ? avatar : peer?.avatar} name={isLocal ? username : peer?.username} className="w-24 h-24 rounded-full text-4xl" />
              </div>
            )}
            <span className="absolute bottom-3 left-3 bg-black/60 text-white text-sm px-2 py-1 rounded">{isLocal ? `${username} (você)` : peer?.username || "Usuário"}</span>
            <button onClick={() => setExpanded(null)} className="absolute top-3 right-3 bg-black/60 hover:bg-black/80 text-white p-2 rounded-full" title="Fechar ampliado"><X className="w-4 h-4" /></button>
            <div className="absolute top-3 left-3 flex gap-2">
              {!isLocal && hasRemoteVideo && (
                <button onClick={() => toggleHideVideo(expanded)} className="bg-black/60 hover:bg-black/80 text-white px-3 py-1.5 rounded-full text-xs font-semibold" title="Parar de visualizar (áudio continua)">Parar de ver</button>
              )}
            </div>
            <button onClick={toggleFullscreen} className="absolute bottom-3 right-3 bg-black/60 hover:bg-black/80 text-white p-2 rounded-full"><Maximize2 className="w-4 h-4" /></button>
          </div>
        );
      })()}

      {(() => {
        const count = peers.length + 1;
        // Cards dimensionados pela ALTURA disponível: antes, com 1 pessoa, o card
        // 16:9 ocupava a largura toda, ficava maior que a tela e cortava os botões.
        const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
        const rows = Math.ceil(count / cols);
        const reserved = 250 + rows * 64 + (rows - 1) * 12 + (peers.length === 0 ? 28 : 0);
        const fitWidth = `min(${cols === 1 ? 960 : 1400}px, calc((100vh - ${reserved}px) / ${rows} * ${(16 * cols) / 9} + ${(cols - 1) * 12 + cols * 28}px))`;
        const gridClass = expanded
          ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"
          : count <= 1 ? "grid-cols-1" : count <= 2 ? "grid-cols-1 md:grid-cols-2" : count <= 4 ? "grid-cols-2" : "grid-cols-2 md:grid-cols-3";
        return <div className={expanded ? "shrink-0 max-h-44 overflow-y-auto" : "flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center"}>
        <div className={`grid ${gridClass} ${expanded ? "gap-2" : "gap-3"} w-full mx-auto`} style={expanded ? undefined : { maxWidth: fitWidth }}>
        <div onClick={() => setExpanded("local")} className={`bg-surface rounded-lg p-3 flex flex-col items-center gap-2 border-2 cursor-pointer hover:brightness-110 ${speaking["local"] && !muted ? "border-success shadow-lg shadow-success/30" : "border-success/30"} ${expanded === "local" ? "ring-2 ring-accent" : ""}`}>
          <div className="w-full aspect-video bg-black rounded overflow-hidden relative group">
            {screenShare.screenOn ? (
              <>
                <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                {cameraOn && <video ref={(el) => {
                  if (el) {
                    const camTrack = cameraTrackRef.current;
                    if (camTrack && (!el.srcObject || (el.srcObject as MediaStream).getVideoTracks()[0] !== camTrack)) {
                      el.srcObject = new MediaStream([camTrack]);
                      el.play().catch(() => {});
                    }
                  }
                }} autoPlay playsInline muted className="absolute bottom-2 right-2 w-1/4 aspect-video rounded border border-white/20 object-cover bg-black" />}
              </>
            ) : cameraOn ? (
              <video ref={localVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            ) : (
              <div className={`w-full h-full flex items-center justify-center ${speaking["local"] && !muted ? "ring-4 ring-success animate-pulse" : ""} bg-accent`}>
                <Avatar src={avatar} name={username} className="w-16 h-16 rounded-full text-3xl" />
              </div>
            )}
            <span className="absolute bottom-1 left-1 bg-black/60 text-white text-xs px-1.5 py-0.5 rounded">{username} (você) {screenShare.screenOn && cameraOn ? "• Tela + Câmera" : screenShare.screenOn ? "• Tela" : cameraOn ? "• Câmera" : ""}</span>
            <Maximize2 className="absolute top-1 right-1 w-3 h-3 text-white opacity-0 group-hover:opacity-100" />
          </div>
          <span className={`text-xs px-2 py-0.5 rounded-full ${muted ? "bg-danger" : speaking["local"] ? "bg-success animate-pulse" : "bg-zinc-600"} text-white`}>{muted ? "Mutado" : speaking["local"] ? "Falando..." : "Conectado"}</span>
        </div>
        {peers.map((p) => {
          // Áudio toca pelo <audio> escondido: os <video> ficam sempre mudos
          // (antes o som saía dobrado e continuava mesmo com "surdo").
          const picked = hiddenVideo[p.id] ? { main: null, pip: null } : peerVideos(p);
          const vids = { main: playable(picked.main), pip: playable(picked.pip) };
          const attach = (stream: MediaStream | null) => (el: HTMLVideoElement | null) => {
            if (el && stream && el.srcObject !== stream) {
              el.srcObject = stream;
              el.play().catch(() => {});
            }
          };
          return (
            <div key={p.id} onClick={() => setExpanded(p.id)} className={`bg-surface rounded-lg p-3 flex flex-col items-center gap-2 border-2 cursor-pointer hover:brightness-110 ${speaking[p.id] ? "border-success shadow-lg shadow-success/30" : "border-transparent"} ${expanded === p.id ? "ring-2 ring-accent" : ""}`}>
              <div className="w-full aspect-video bg-black rounded overflow-hidden relative group">
                {vids.main ? (
                  <>
                    <video ref={attach(vids.main)} autoPlay playsInline muted className="w-full h-full object-cover" />
                    {vids.pip && <video ref={attach(vids.pip)} autoPlay playsInline muted className="absolute bottom-2 right-2 w-1/4 aspect-video rounded border border-white/20 object-cover bg-black" />}
                  </>
                ) : (
                  <div className={`w-full h-full flex items-center justify-center ${speaking[p.id] ? "ring-4 ring-success animate-pulse" : ""} bg-surface-active`}><Avatar src={p.avatar} name={p.username} className="w-16 h-16 rounded-full text-3xl" /></div>
                )}
                {(p.muted || p.deafened) && (
                  <span className="absolute bottom-1 right-1 bg-black/60 text-danger p-1 rounded-full flex gap-0.5" title={p.deafened ? "Surdo" : "Mutado"}>
                    {p.deafened ? <HeadphoneOff className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                  </span>
                )}
                <span className="absolute bottom-1 left-1 bg-black/60 text-white text-xs px-1.5 py-0.5 rounded">{p.username}</span>
                {peerQuality[p.id] && (
                  <span className="absolute top-1 left-1 bg-black/60 text-zinc-300 text-[10px] px-1 py-0.5 rounded font-mono" title={`Recebendo: ${peerQuality[p.id].fps}fps, ${peerQuality[p.id].bytes}Mbps`}>
                    {peerQuality[p.id].fps > 0 ? `${peerQuality[p.id].fps}fps` : "audio"}
                    {peerQuality[p.id].limitation && ` • ${peerQuality[p.id].limitation}`}
                  </span>
                )}
                <button
                  onClick={(e) => { e.stopPropagation(); toggleHideVideo(p.id); }}
                  className="absolute top-1 right-1 bg-black/60 hover:bg-black/80 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100"
                  title={hiddenVideo[p.id] ? "Voltar a visualizar" : "Parar de visualizar (áudio continua)"}
                >
                  {hiddenVideo[p.id] ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded-full ${speaking[p.id] ? "bg-success animate-pulse text-white" : "bg-zinc-700 text-zinc-400"}`}>{speaking[p.id] ? "Falando..." : p.deafened ? "Surdo" : p.muted ? "Mutado" : hiddenVideo[p.id] ? "Somente áudio" : "Conectado"}</span>
            </div>
          );
        })}
      </div>
        {peers.length === 0 && !expanded && <p className="text-zinc-400 text-sm text-center mt-3">Nenhum amigo na voz ainda. Compartilhe o link!</p>}
      </div>;
      })()}

      <div className="shrink-0 flex items-center justify-center gap-2 p-3 bg-surface rounded-lg flex-wrap">
        <button onClick={toggleMute} className={`w-11 h-11 rounded-full flex items-center justify-center ${muted ? "bg-danger text-white" : "bg-surface hover:bg-surface-hover text-foreground"}`} title={muted ? "Ativar microfone" : "Mutar"}>
          {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>
        <button onClick={toggleCamera} className={`w-11 h-11 rounded-full flex items-center justify-center ${cameraOn ? "bg-success text-white" : "bg-surface hover:bg-surface-hover text-foreground"}`} title={cameraOn ? "Desligar câmera" : "Ligar câmera"}>
          {cameraOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>
        <button onClick={() => screenShare.toggleScreen()} className={`w-11 h-11 rounded-full flex items-center justify-center ${screenShare.screenOn ? "bg-success text-white" : "bg-surface hover:bg-surface-hover text-foreground"}`} title={screenShare.screenOn ? "Parar tela" : "Compartilhar tela"}>
          {screenShare.screenOn ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
        </button>
        <button onClick={toggleDeafen} className={`w-11 h-11 rounded-full flex items-center justify-center ${deafened ? "bg-danger text-white" : "bg-surface hover:bg-surface-hover text-foreground"}`} title={deafened ? "Voltar a ouvir" : "Ficar surdo"}>
          {deafened ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
        </button>
        <button onClick={toggleDenoiseUI} className={`w-11 h-11 rounded-full flex items-center justify-center ${denoiseActive ? "bg-success text-white" : "bg-surface hover:bg-surface-hover text-foreground"}`} title={denoiseActive ? "Supressão de ruído RNNoise ATIVADA (clique p/ desligar)" : "Supressão de ruído desligada (clique p/ ativar RNNoise)"}>
          <Waves className="w-5 h-5" />
        </button>
        <button onClick={leave} className="w-11 h-11 rounded-full bg-danger hover:bg-danger-hover text-white flex items-center justify-center"><PhoneOff className="w-5 h-5" /></button>
      </div>
      <p className="shrink-0 text-xs text-zinc-400 text-center">Dica: mutar/desmutar rápido. P2P mesh — funciona melhor com até 4 pessoas sem servidor TURN.{denoiseActive ? " RNNoise ligado: fundo suprimido por IA local." : ""}</p>
      {screenShare.showScreenPicker && (
        <ScreenPickerModal
          sources={screenShare.screenSources}
          onPick={(id) => screenShare.pickAndShare(id)}
          onClose={() => screenShare.setShowScreenPicker(false)}
        />
      )}
    </div>
  );
}
