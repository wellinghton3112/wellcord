import { describe, it, expect } from "vitest";
import { sanitizeEmbeds } from "@/lib/webhook-embeds";

describe("sanitizeEmbeds", () => {
  it("returns [] for non-arrays", () => {
    expect(sanitizeEmbeds(undefined)).toEqual([]);
    expect(sanitizeEmbeds({ title: "x" })).toEqual([]);
  });
  it("keeps known fields and drops unknown ones", () => {
    const [e] = sanitizeEmbeds([{ title: "Deploy", color: 3066993, evil: "<script>", url: "https://x.dev" }]);
    expect(e).toEqual({ title: "Deploy", color: 3066993, url: "https://x.dev" });
  });
  it("rejects non-http urls and clamps color", () => {
    const [e] = sanitizeEmbeds([{ title: "t", url: "javascript:alert(1)", color: 999999999 }]);
    expect(e.url).toBeUndefined();
    expect(e.color).toBe(0xffffff);
  });
  it("limits count and lengths", () => {
    const many = Array.from({ length: 20 }, () => ({ description: "a".repeat(5000) }));
    const out = sanitizeEmbeds(many);
    expect(out).toHaveLength(10);
    expect(out[0].description).toHaveLength(4096);
  });
  it("drops empty embeds and incomplete fields", () => {
    expect(sanitizeEmbeds([{}, null, { fields: [{ name: "a" }] }])).toEqual([]);
  });
});
