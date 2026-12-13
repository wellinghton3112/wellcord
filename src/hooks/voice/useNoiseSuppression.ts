"use client";
import { useRef, useState, useCallback } from "react";

type NoiseSuppressionOptions = {
  localStreamRef: React.MutableRefObject<MediaStream | null>;
  rawStreamRef: React.MutableRefObject<MediaStream | null>;
  swapAudioTrack: (track: MediaStreamTrack | null, prev?: MediaStreamTrack | null) => Promise<void>;
};

export function useNoiseSuppression(options: NoiseSuppressionOptions) {
  const { localStreamRef, rawStreamRef, swapAudioTrack } = options;

  const [denoise, setDenoise] = useState(true);
  const [denoiseActive, setDenoiseActive] = useState(false);
  const denoiseRef = useRef<{ stop: () => void } | null>(null);

  // Troca só a trilha de áudio do mic dentro do stream local (câmera fica)
  const replaceMicTrack = (track: MediaStreamTrack | null) => {
    const local = localStreamRef.current;
    if (!local || !track) return null;
    const prev = local.getAudioTracks()[0] || null;
    local.getAudioTracks().forEach((t) => { try { local.removeTrack(t); } catch {} });
    local.addTrack(track);
    return prev;
  };

  const toggleDenoise = useCallback(async (joined: boolean, setError: (msg: string) => void) => {
    if (!joined || !rawStreamRef.current) {
      setError("Entre na voz com microfone para usar a supressão de ruído.");
      return;
    }
    if (denoiseRef.current) {
      try { denoiseRef.current.stop(); } catch {}
      denoiseRef.current = null;
      const track = rawStreamRef.current.getAudioTracks()[0] || null;
      const prev = replaceMicTrack(track);
      await swapAudioTrack(track, prev);
      setDenoise(false);
      setDenoiseActive(false);
      console.log("[voz] RNNoise desativado (mic cru)");
      return;
    }
    setDenoise(true);
    try {
      // O mic cru alimenta o RNNoise: precisa estar ligado (o mute vale na saída)
      rawStreamRef.current.getAudioTracks().forEach((t) => { t.enabled = true; });
      const { createDenoiser } = await import("@/lib/noise");
      const d = await createDenoiser(rawStreamRef.current);
      denoiseRef.current = d;
      const track = d.output.getAudioTracks()[0] || null;
      const prev = replaceMicTrack(track);
      await swapAudioTrack(track, prev);
      setDenoiseActive(true);
      console.log("[voz] RNNoise ativado");
    } catch (e: any) {
      console.warn("[voz] falha ao ativar RNNoise, mantendo mic cru", e);
      setDenoise(false);
      setDenoiseActive(false);
      setError("RNNoise falhou (" + (e?.message || e) + "). Mic do navegador em uso.");
    }
  }, [localStreamRef, rawStreamRef, swapAudioTrack]); // eslint-disable-line react-hooks/exhaustive-deps

  const initDenoise = useCallback(async (stream: MediaStream) => {
    if (denoise) {
      try {
        const { createDenoiser } = await import("@/lib/noise");
        const d = await createDenoiser(stream);
        denoiseRef.current = d;
        const clean = d.output.getAudioTracks()[0];
        if (clean) {
          localStreamRef.current = d.output;
          setDenoiseActive(true);
          console.log("[voz] RNNoise ativado");
        }
      } catch (e) {
        console.warn("[voz] RNNoise indisponível, usando mic do navegador", e);
        setDenoise(false);
        setDenoiseActive(false);
      }
    } else {
      setDenoiseActive(false);
    }
  }, [denoise, localStreamRef]);

  const cleanupDenoise = useCallback(() => {
    if (denoiseRef.current) {
      try { denoiseRef.current.stop(); } catch {}
      denoiseRef.current = null;
    }
    setDenoiseActive(false);
  }, []);

  return {
    denoise,
    denoiseActive,
    toggleDenoise,
    initDenoise,
    cleanupDenoise,
  };
}
