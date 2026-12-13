"use client";
import { useRef, useState, useCallback, useEffect } from "react";
import { tuneVideoSender, videoBitrateFor, qualityDims, type ScreenQuality, type CodecMode } from "@/lib/video";
import { markScreenTrack } from "@/lib/voice-tracks";
import type { SfuPublishOpts } from "@/hooks/voice/useSfuScreen";

type SfuApi = {
  available: boolean;
  publish: (video: MediaStreamTrack, audio: MediaStreamTrack | null, o: SfuPublishOpts) => Promise<string | null>;
  unpublish: () => Promise<void>;
};

type ScreenShareOptions = {
  peersRef: React.MutableRefObject<Map<string, RTCPeerConnection>>;
  localVideoRef: React.MutableRefObject<HTMLVideoElement | null>;
  renegotiate: () => Promise<void>;
  setError: (msg: string) => void;
  sfu?: SfuApi;
};

export function useScreenShare(options: ScreenShareOptions) {
  const { peersRef, localVideoRef, renegotiate, setError, sfu } = options;
  const sfuRef = useRef(sfu);
  useEffect(() => { sfuRef.current = sfu; });
  // Com servidor de mídia o padrão é H264 por hardware (fluido, ideal p/ jogos)
  const defaultCodec: CodecMode = sfu?.available ? "smooth" : "sharp";
  // Identidade no LiveKit enquanto a tela sai pelo servidor (null = P2P)
  const sfuIdRef = useRef<string | null>(null);

  const [screenOn, setScreenOn] = useState(false);
  const [screenQuality, setScreenQuality] = useState<ScreenQuality>("auto");
  const screenQualityRef = useRef<ScreenQuality>("auto");
  const [codecMode, setCodecMode] = useState<CodecMode>(defaultCodec);
  const codecModeRef = useRef<CodecMode>(defaultCodec);
  const [showScreenPicker, setShowScreenPicker] = useState(false);
  const [screenSources, setScreenSources] = useState<{ id: string; name: string; screen: boolean; thumbnail: string | null }[] | null>(null);
  const pickedRef = useRef(false);
  const screenTrackRef = useRef<MediaStreamTrack | null>(null);
  // Tela (vídeo + áudio do sistema) num stream próprio, separado do mic/câmera
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [sendStats, setSendStats] = useState("");
  const statsPrevRef = useRef<{ bytes: number; ts: number } | null>(null);

  const applyScreenQuality = useCallback(async (track: MediaStreamTrack, q: ScreenQuality) => {
    const dims = qualityDims(q);
    if (!dims) return;
    const [w, h, fps] = dims;
    try {
      await track.applyConstraints({ width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: fps } });
      console.log(`[voz] tela em ~${q}`);
    } catch (e) {
      console.warn("[voz] navegador recusou a qualidade pedida, mantendo original", e);
    }
  }, []);

  const sfuOpts = useCallback((): SfuPublishOpts => ({
    codec: codecModeRef.current,
    maxBitrate: videoBitrateFor(screenQualityRef.current),
    fps: qualityDims(screenQualityRef.current)?.[2],
  }), []);

  // Troca de qualidade/codec no servidor de mídia = publicar de novo
  const republishSfu = useCallback(async () => {
    const track = screenTrackRef.current;
    if (!sfuIdRef.current || !track) return false;
    const audio = screenStreamRef.current?.getAudioTracks()[0] || null;
    const id = await sfuRef.current?.publish(track, audio, sfuOpts());
    if (!id) setError("Não foi possível aplicar a mudança na transmissão");
    return true;
  }, [sfuOpts, setError]);

  const stopScreen = useCallback(async () => {
    const tracks = screenStreamRef.current?.getTracks() || [];
    screenStreamRef.current = null;
    screenTrackRef.current = null;
    if (sfuIdRef.current) {
      sfuIdRef.current = null;
      await sfuRef.current?.unpublish();
      tracks.forEach((t) => { t.onended = null; t.stop(); });
      setScreenOn(false);
      return;
    }
    if (tracks.length) {
      tracks.forEach((t) => { t.onended = null; t.stop(); });
      peersRef.current.forEach((pc) => {
        pc.getSenders().filter((s) => s.track && tracks.includes(s.track)).forEach((s) => { try { pc.removeTrack(s); } catch {} });
      });
    }
    setScreenOn(false);
    await renegotiate();
  }, [peersRef, renegotiate]);

  const attachScreenTrack = useCallback(async (track: MediaStreamTrack, audioTrack: MediaStreamTrack | null) => {
    await applyScreenQuality(track, screenQualityRef.current);
    const stream = new MediaStream(audioTrack ? [track, audioTrack] : [track]);
    markScreenTrack(track);
    if (audioTrack) markScreenTrack(audioTrack);
    screenStreamRef.current = stream;
    screenTrackRef.current = track;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = new MediaStream([track]);
      await localVideoRef.current.play().catch(() => {});
    }
    // "Parar de compartilhar" do navegador encerra a trilha
    track.onended = () => { if (screenTrackRef.current === track) stopScreen(); };
    if (sfuRef.current?.available) {
      const id = await sfuRef.current.publish(track, audioTrack, sfuOpts());
      if (id) {
        sfuIdRef.current = id;
        console.log("[voz] tela via servidor de mídia");
        setScreenOn(true);
        return;
      }
    }
    peersRef.current.forEach((pc) => {
      try { pc.addTrack(track, stream); } catch {}
      if (audioTrack) { try { pc.addTrack(audioTrack, stream); } catch {} }
      tuneVideoSender(pc, track, { screen: true, maxBitrate: videoBitrateFor(screenQualityRef.current), codec: codecModeRef.current, fps: qualityDims(screenQualityRef.current)?.[2] }).catch(() => {});
    });
    setScreenOn(true);
    await renegotiate();
  }, [peersRef, localVideoRef, renegotiate, applyScreenQuality, stopScreen, sfuOpts]);

  const toggleScreen = useCallback(async () => {
    if (screenOn) {
      await stopScreen();
      return;
    }
    if (window.wellcord?.screens && !pickedRef.current) {
      setScreenSources(null);
      setShowScreenPicker(true);
      try {
        const list = await window.wellcord.screens.list();
        setScreenSources(list);
      } catch {
        setScreenSources([]);
      }
      return;
    }
    pickedRef.current = false;
    try {
      const dims = qualityDims(screenQualityRef.current);
      const videoReq: any = { displaySurface: "monitor" };
      if (dims) {
        videoReq.width = { ideal: dims[0] };
        videoReq.height = { ideal: dims[1] };
        videoReq.frameRate = { ideal: dims[2], max: dims[2] };
      }
      const stream: any = await (navigator.mediaDevices as any).getDisplayMedia({ video: videoReq, audio: true });
      const track = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0];
      await attachScreenTrack(track, audioTrack || null);
    } catch (e: any) {
      if (e.name !== "NotAllowedError") setError(e.message);
    }
  }, [screenOn, stopScreen, attachScreenTrack, setError]);

  const pickAndShare = useCallback(async (sourceId: string) => {
    setShowScreenPicker(false);
    try {
      await window.wellcord?.screens?.pick(sourceId);
    } catch {}
    pickedRef.current = true;
    await toggleScreen();
  }, [toggleScreen]);

  const changeScreenQuality = useCallback(async (q: ScreenQuality) => {
    setScreenQuality(q);
    screenQualityRef.current = q;
    const track = screenTrackRef.current;
    if (screenOn && track) {
      await applyScreenQuality(track, q);
      if (await republishSfu()) return;
      const bitrate = videoBitrateFor(q);
      const fps = qualityDims(q)?.[2];
      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track === track);
        if (sender) {
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
            params.encodings[0].maxBitrate = bitrate;
            if (fps) {
              (params.encodings[0] as any).maxFramerate = fps;
              (params.encodings[0] as any).scalabilityMode = "L1T3";
            }
            await sender.setParameters(params);
          } catch {}
        }
      }
    }
  }, [screenOn, peersRef, applyScreenQuality, republishSfu]);

  const changeCodecMode = useCallback(async (mode: CodecMode) => {
    setCodecMode(mode);
    codecModeRef.current = mode;
    const track = screenTrackRef.current;
    if (!screenOn || !track) return;
    if (await republishSfu()) { console.log(`[voz] codec tela: ${mode}`); return; }
    for (const pc of peersRef.current.values()) {
      await tuneVideoSender(pc, track, { screen: true, maxBitrate: videoBitrateFor(screenQualityRef.current), codec: mode, fps: qualityDims(screenQualityRef.current)?.[2] }).catch(() => {});
    }
    await renegotiate();
    console.log(`[voz] codec tela: ${mode}`);
  }, [screenOn, peersRef, renegotiate, republishSfu]);

  const cleanupScreen = useCallback(() => {
    if (sfuIdRef.current) { sfuIdRef.current = null; sfuRef.current?.unpublish(); }
    screenStreamRef.current?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    screenStreamRef.current = null;
    screenTrackRef.current = null;
    setScreenOn(false);
    setScreenQuality("auto");
    screenQualityRef.current = "auto";
    setCodecMode(defaultCodec);
    codecModeRef.current = defaultCodec;
    setSendStats("");
  }, [defaultCodec]);

  return {
    screenOn,
    screenQuality,
    screenQualityRef,
    codecMode,
    codecModeRef,
    showScreenPicker,
    setShowScreenPicker,
    screenSources,
    screenTrackRef,
    screenStreamRef,
    sfuIdRef,
    sendStats,
    setSendStats,
    statsPrevRef,
    toggleScreen,
    stopScreen,
    pickAndShare,
    changeScreenQuality,
    changeCodecMode,
    cleanupScreen,
  };
}
