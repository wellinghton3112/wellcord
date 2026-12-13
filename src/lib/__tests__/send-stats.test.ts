import { describe, it, expect } from "vitest";
import { targetFps, captureConstraints, diagnoseSend, type SendStats } from "@/lib/video";

describe("captura de tela", () => {
  it("Auto no modo Fluido pede 60 fps; no Nítido 30", () => {
    expect(targetFps("auto", "smooth")).toBe(60);
    expect(targetFps("auto", "sharp")).toBe(30);
    expect(captureConstraints("auto", "smooth")).toEqual({ frameRate: { ideal: 60, max: 60 } });
  });
  it("qualidade escolhida manda na resolução e no fps", () => {
    expect(targetFps("1080p30", "smooth")).toBe(30);
    expect(captureConstraints("1440p60", "sharp")).toEqual({ frameRate: { ideal: 60, max: 60 }, width: { ideal: 2560 }, height: { ideal: 1440 } });
  });
});

const base: SendStats = { fps: 60, captureFps: 60, target: 60, width: 1920, height: 1080, mbps: 6, limitation: "none" };

describe("diagnoseSend", () => {
  it("ok quando sai na taxa alvo", () => {
    expect(diagnoseSend(base)).toEqual({ level: "ok", short: null, reason: null });
  });
  it("aponta processador/placa e internet", () => {
    expect(diagnoseSend({ ...base, fps: 40, limitation: "cpu" }).short).toBe("CPU/GPU");
    expect(diagnoseSend({ ...base, limitation: "bandwidth" })).toMatchObject({ level: "warn", short: "Internet" });
  });
  it("captura entregando poucos quadros = gargalo na captura", () => {
    expect(diagnoseSend({ ...base, fps: 24, captureFps: 24 })).toMatchObject({ level: "bad", short: "Captura" });
    expect(diagnoseSend({ ...base, fps: 45, captureFps: null })).toMatchObject({ level: "warn", short: "Captura" });
  });
});

describe("diagnoseSend no início", () => {
  it("nos primeiros segundos mostra ajustando em vez de culpar a internet", () => {
    expect(diagnoseSend({ ...base, fps: 30, limitation: "bandwidth", warmup: true }).short).toBe("Ajustando…");
    expect(diagnoseSend({ ...base, warmup: true }).short).toBeNull();
  });
});
