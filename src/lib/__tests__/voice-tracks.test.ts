import { describe, it, expect } from "vitest";
import { hasLiveVideo, pickPeerVideos, shouldInitiate, isPolite, isFreshSession, VOICE_STALE_MS } from "@/lib/voice-tracks";

const track = (o: Partial<{ readyState: string; enabled: boolean }> = {}) => ({ kind: "video", readyState: "live", enabled: true, ...o });
const stream = (id: string, tracks: ReturnType<typeof track>[]) => ({ id, getVideoTracks: () => tracks });

describe("hasLiveVideo", () => {
  it("live track counts", () => expect(hasLiveVideo(stream("a", [track()]))).toBe(true));
  it("ended/disabled tracks don't", () => {
    expect(hasLiveVideo(stream("a", [track({ readyState: "ended" })]))).toBe(false);
    expect(hasLiveVideo(stream("a", [track({ enabled: false })]))).toBe(false);
    expect(hasLiveVideo(stream("a", []))).toBe(false);
    expect(hasLiveVideo(null)).toBe(false);
  });
});

describe("pickPeerVideos", () => {
  const cam = stream("cam", [track()]);
  const scr = stream("scr", [track()]);
  it("nothing live (legacy client)", () => expect(pickPeerVideos({ cam: stream("cam", [track({ readyState: "ended" })]) })).toEqual({ main: null, pip: null }));
  it("legacy client: any live video", () => expect(pickPeerVideos({ cam })).toEqual({ main: cam, pip: null }));
  it("camera on", () => expect(pickPeerVideos({ cam }, null, "cam")).toEqual({ main: cam, pip: null }));
  it("camera announced off hides stale stream", () => expect(pickPeerVideos({ cam }, null, null)).toEqual({ main: null, pip: null }));
  it("screen is main, camera pip", () => expect(pickPeerVideos({ cam, scr }, "scr", "cam")).toEqual({ main: scr, pip: cam }));
  it("screen only", () => expect(pickPeerVideos({ cam, scr }, "scr", null)).toEqual({ main: scr, pip: null }));
  it("screen announced but not arrived yet", () => expect(pickPeerVideos({ cam }, "scr", "cam")).toEqual({ main: cam, pip: null }));
});

describe("roles", () => {
  it("exactly one side initiates and that side is impolite", () => {
    expect(shouldInitiate("b", "a")).toBe(true);
    expect(shouldInitiate("a", "b")).toBe(false);
    expect(isPolite("b", "a")).toBe(false);
    expect(isPolite("a", "b")).toBe(true);
  });
});

describe("isFreshSession", () => {
  const now = Date.parse("2026-01-01T00:10:00Z");
  it("recent heartbeat is fresh", () => expect(isFreshSession(new Date(now - 30_000).toISOString(), now)).toBe(true));
  it("old heartbeat is stale", () => expect(isFreshSession(new Date(now - VOICE_STALE_MS - 1).toISOString(), now)).toBe(false));
  it("missing column is treated as fresh", () => expect(isFreshSession(undefined, now)).toBe(true));
});
