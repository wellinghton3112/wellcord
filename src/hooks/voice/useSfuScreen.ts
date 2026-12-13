"use client";
// Tela via servidor de mídia (LiveKit). Quem compartilha publica uma vez só;
// quem assiste se conecta à sala só enquanto alguém estiver transmitindo.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type RemoteTrackPublication,
  type RemoteParticipant,
  type LocalTrackPublication,
  type LocalVideoTrack,
} from "livekit-client";
import { createClient } from "@/lib/supabase";
import { sfuEnabled } from "@/lib/livekit";
import type { CodecMode } from "@/lib/video";

type Options = {
  channelId: string;
  myIdRef: React.MutableRefObject<string>;
  deafenedRef: React.MutableRefObject<boolean>;
  // Identidades LiveKit de quem está transmitindo (vêm da presença)
  watching: string[];
};

export type SfuPublishOpts = { codec: CodecMode; maxBitrate: number; fps?: number };

export function useSfuScreen({ channelId, myIdRef, deafenedRef, watching }: Options) {
  const available = sfuEnabled();
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const roomRef = useRef<Room | null>(null);
  const connectingRef = useRef<Promise<Room | null> | null>(null);
  const identityRef = useRef<string | null>(null);
  const pubsRef = useRef<LocalTrackPublication[]>([]);
  const audiosRef = useRef(new Map<string, HTMLMediaElement>());
  const publishingRef = useRef(false);
  const channelRef = useRef(channelId);
  const watchingKeyRef = useRef("");
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dropAudio = (sid: string) => {
    const el = audiosRef.current.get(sid);
    if (el) { el.srcObject = null; el.remove(); audiosRef.current.delete(sid); }
  };

  const disconnect = useCallback(async () => {
    connectingRef.current = null;
    const room = roomRef.current;
    roomRef.current = null;
    identityRef.current = null;
    pubsRef.current = [];
    publishingRef.current = false;
    for (const sid of [...audiosRef.current.keys()]) dropAudio(sid);
    setStreams({});
    if (room) { try { await room.disconnect(); } catch {} }
  }, []);

  const connect = useCallback(async (): Promise<Room | null> => {
    if (!available) return null;
    if (roomRef.current) return roomRef.current;
    if (connectingRef.current) return connectingRef.current;
    const forChannel = channelRef.current;
    connectingRef.current = (async () => {
      try {
        const { data: { session } } = await createClient().auth.getSession();
        if (!session) return null;
        const res = await fetch("/api/livekit/token", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ channelId: forChannel, sessionId: myIdRef.current }),
        });
        if (!res.ok) throw new Error(`token ${res.status}`);
        const { url, token, identity } = await res.json();
        const room = new Room({ adaptiveStream: false, dynacast: false });

        room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
          if (track.kind === Track.Kind.Video && pub.source === Track.Source.ScreenShare) {
            const s = new MediaStream([track.mediaStreamTrack]);
            setStreams((prev) => ({ ...prev, [p.identity]: s }));
          } else if (track.kind === Track.Kind.Audio) {
            const el = track.attach();
            el.muted = deafenedRef.current;
            el.style.display = "none";
            document.body.appendChild(el);
            audiosRef.current.set(pub.trackSid, el);
          }
        });
        room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
          if (track.kind === Track.Kind.Video) {
            setStreams((prev) => {
              if (prev[p.identity]?.getVideoTracks()[0] !== track.mediaStreamTrack) return prev;
              const next = { ...prev };
              delete next[p.identity];
              return next;
            });
          } else {
            track.detach();
            dropAudio(pub.trackSid);
          }
        });
        room.on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
          setStreams((prev) => {
            if (!prev[p.identity]) return prev;
            const next = { ...prev };
            delete next[p.identity];
            return next;
          });
        });
        room.on(RoomEvent.Disconnected, () => {
          if (roomRef.current === room) {
            roomRef.current = null;
            identityRef.current = null;
            publishingRef.current = false;
            pubsRef.current = [];
            for (const sid of [...audiosRef.current.keys()]) dropAudio(sid);
            setStreams({});
          }
        });

        await room.connect(url, token, { autoSubscribe: true, peerConnectionTimeout: 10_000 });
        if (channelRef.current !== forChannel) { await room.disconnect(); return null; }
        roomRef.current = room;
        identityRef.current = identity;
        return room;
      } catch (e) {
        console.warn("[voz] servidor de mídia indisponível, usando P2P", e);
        return null;
      } finally {
        connectingRef.current = null;
      }
    })();
    return connectingRef.current;
  }, [available, myIdRef, deafenedRef]);

  // Sem transmitir e sem ninguém para assistir: sai da sala depois de 5 s
  const scheduleIdleDisconnect = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (!publishingRef.current && !watchingKeyRef.current && roomRef.current) disconnect();
    }, 5000);
  }, [disconnect]);

  const unpublish = useCallback(async () => {
    const room = roomRef.current;
    const pubs = pubsRef.current;
    pubsRef.current = [];
    publishingRef.current = false;
    if (room) {
      for (const p of pubs) {
        if (p.track) { try { await room.localParticipant.unpublishTrack(p.track, false); } catch {} }
      }
    }
    scheduleIdleDisconnect();
  }, [scheduleIdleDisconnect]);

  // Publica a tela. Retorna a identidade usada (vai na presença) ou null se o
  // servidor de mídia não estiver disponível — aí o chamador usa P2P.
  const publish = useCallback(async (video: MediaStreamTrack, audio: MediaStreamTrack | null, o: SfuPublishOpts): Promise<string | null> => {
    const room = await connect();
    if (!room) return null;
    await unpublish();
    publishingRef.current = true;
    const smooth = o.codec === "smooth";
    try { video.contentHint = smooth ? "motion" : "detail"; } catch {}
    try {
      const vp = await room.localParticipant.publishTrack(video, {
        source: Track.Source.ScreenShare,
        name: "screen",
        // Uma camada só: H264 por hardware (GPU) não aguenta simulcast em todo PC
        simulcast: false,
        videoCodec: smooth ? "h264" : "vp9",
        scalabilityMode: smooth ? undefined : "L1T3",
        backupCodec: false,
        degradationPreference: smooth ? "maintain-framerate" : "maintain-resolution",
        screenShareEncoding: { maxBitrate: o.maxBitrate, maxFramerate: o.fps || (smooth ? 60 : 30) },
      });
      pubsRef.current = [vp];
      if (audio) {
        const ap = await room.localParticipant.publishTrack(audio, {
          source: Track.Source.ScreenShareAudio,
          name: "screen-audio",
          dtx: false,
          red: false,
        });
        pubsRef.current.push(ap);
      }
      return identityRef.current;
    } catch (e) {
      console.warn("[voz] falha ao publicar tela no servidor de mídia, usando P2P", e);
      await unpublish();
      return null;
    }
  }, [connect, unpublish]);

  // Sender do vídeo da tela (para medir fps/resolução enviados)
  const videoSender = useCallback((): RTCRtpSender | null => {
    const t = pubsRef.current[0]?.track as LocalVideoTrack | undefined;
    return t?.sender ?? null;
  }, []);

  const setAudioMuted = useCallback((muted: boolean) => {
    audiosRef.current.forEach((el) => { el.muted = muted; });
  }, []);

  // Conecta só para assistir quando alguém transmite; sai quando ninguém transmite
  const watchingKey = [...watching].sort().join(",");
  useEffect(() => {
    watchingKeyRef.current = watchingKey;
    if (!available) return;
    if (watchingKey) connect();
    else scheduleIdleDisconnect();
  }, [available, watchingKey, connect, scheduleIdleDisconnect]);

  // Trocou de canal: sai da sala antiga
  useEffect(() => {
    channelRef.current = channelId;
    return () => {
      if (idleTimerRef.current) { clearTimeout(idleTimerRef.current); idleTimerRef.current = null; }
      disconnect();
    };
  }, [channelId, disconnect]);

  return { available, streams, publish, unpublish, videoSender, setAudioMuted, disconnect, identityRef };
}
