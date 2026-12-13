import { describe, it, expect } from "vitest";
import { decodeEntities, extractMeta } from "@/lib/link-meta";

describe("decodeEntities", () => {
  it("decodes named and numeric entities", () => {
    expect(decodeEntities("Tom &amp; Jerry &#39;s &#x41; &quot;x&quot;")).toBe(`Tom & Jerry 's A "x"`);
  });
  it("leaves unknown entities alone", () => {
    expect(decodeEntities("&foo; &#0;")).toBe("&foo; &#0;");
  });
});

describe("extractMeta", () => {
  const base = "https://example.com/post/1";
  it("reads og tags regardless of attribute order and quotes", () => {
    const html = `<head>
      <meta content='Meu &amp; título' property='og:title'>
      <meta name="description" content="Desc">
      <meta property="og:image" content="/img.png">
      <link rel="icon" href="/fav.ico">
    </head>`;
    const d = extractMeta(html, base);
    expect(d.title).toBe("Meu & título");
    expect(d.description).toBe("Desc");
    expect(d.image).toBe("https://example.com/img.png");
    expect(d.favicon).toBe("https://example.com/fav.ico");
  });
  it("falls back to <title>", () => {
    expect(extractMeta("<title>Olá</title>", base).title).toBe("Olá");
  });
  it("drops non-http image URLs", () => {
    const d = extractMeta(`<meta property="og:image" content="javascript:alert(1)">`, base);
    expect(d.image).toBeNull();
  });
});
