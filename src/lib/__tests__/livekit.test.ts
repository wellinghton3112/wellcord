import { describe, it, expect, vi, afterEach } from "vitest";
import { isUuid, sanitizeSessionId, sfuIdentity, sfuRoomName } from "@/lib/livekit";
import { pickPeerVideosWithSfu } from "@/lib/voice-tracks";

describe("livekit helpers", () => {
  it("valida uuid do canal", () => {
    expect(isUuid("11111111-2222-3333-4444-555555555555")).toBe(true);
    expect(isUuid("voice-x")).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
  it("aceita id de sessão normal e recusa caracteres estranhos", () => {
    expect(sanitizeSessionId("ana-8oeah")).toBe("ana-8oeah");
    expect(sanitizeSessionId("João Silva-ab12c")).toBe("João Silva-ab12c");
    expect(sanitizeSessionId("a:b")).toBeNull();
    expect(sanitizeSessionId("<x>")).toBeNull();
    expect(sanitizeSessionId("x".repeat(65))).toBeNull();
    expect(sanitizeSessionId("")).toBeNull();
    expect(sanitizeSessionId(null)).toBeNull();
  });
  it("identidade começa pelo id do usuário e sala é por canal", () => {
    expect(sfuIdentity("u1", "ana-1")).toBe("u1:ana-1");
    expect(sfuRoomName("ABCDEF00-2222-3333-4444-555555555555")).toBe("voice-abcdef00-2222-3333-4444-555555555555");
  });
});

type S = { id: string; getVideoTracks: () => { kind: string; readyState: string; enabled: boolean }[] };
const stream = (id: string, live = true): S => ({ id, getVideoTracks: () => [{ kind: "video", readyState: live ? "live" : "ended", enabled: true }] });

describe("pickPeerVideosWithSfu", () => {
  const cam = stream("cam");
  it("tela do servidor vira principal e câmera vai para o canto", () => {
    const sfu = stream("sfu");
    expect(pickPeerVideosWithSfu({ cam }, null, "cam", sfu)).toEqual({ main: sfu, pip: cam });
  });
  it("sem tela no servidor, usa o P2P", () => {
    expect(pickPeerVideosWithSfu({ cam }, null, "cam", null)).toEqual({ main: cam, pip: null });
    expect(pickPeerVideosWithSfu({ cam }, null, "cam", stream("sfu", false))).toEqual({ main: cam, pip: null });
  });
});

describe("POST /api/livekit/token", () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; vi.resetModules(); });
  const call = async (init: RequestInit) => {
    const { POST } = await import("@/app/api/livekit/token/route");
    return POST(new Request("http://x/api/livekit/token", { method: "POST", ...init }));
  };
  it("503 quando o servidor de mídia não está configurado", async () => {
    delete process.env.LIVEKIT_API_KEY;
    const r = await call({ body: "{}" });
    expect(r.status).toBe(503);
  });
  it("401 sem login e 400 com parâmetros inválidos", async () => {
    process.env.NEXT_PUBLIC_LIVEKIT_URL = "wss://x.livekit.cloud";
    process.env.LIVEKIT_API_KEY = "k";
    process.env.LIVEKIT_API_SECRET = "s".repeat(32);
    expect((await call({ body: JSON.stringify({ channelId: "11111111-2222-3333-4444-555555555555", sessionId: "a" }) })).status).toBe(401);
    expect((await call({ headers: { Authorization: "Bearer t" }, body: JSON.stringify({ channelId: "x", sessionId: "a" }) })).status).toBe(400);
    expect((await call({ headers: { Authorization: "Bearer t" }, body: "nao-json" })).status).toBe(400);
  });
});
