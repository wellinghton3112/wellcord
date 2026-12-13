import { NextResponse } from "next/server";
import { isPublicUrl } from "@/lib/net-guard";
import { extractMeta, type LinkEmbedData } from "@/lib/link-meta";

export type { LinkEmbedData };

const cache = new Map<string, { data: LinkEmbedData; ts: number }>();
const CACHE_TTL = 1000 * 60 * 30; // 30 min
const CACHE_MAX = 500;
const MAX_BYTES = 512 * 1024; // só o <head> interessa; não baixa páginas enormes
const MAX_REDIRECTS = 3;

function cacheSet(key: string, data: LinkEmbedData) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { data, ts: Date.now() });
}

async function readLimited(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.byteLength;
  }
  reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(total, max));
  let off = 0;
  for (const c of chunks) {
    const slice = c.subarray(0, Math.min(c.byteLength, buf.length - off));
    buf.set(slice, off);
    off += slice.byteLength;
    if (off >= buf.length) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

export async function GET(req: Request) {
  const urlParam = new URL(req.url).searchParams.get("url");
  if (!urlParam) return NextResponse.json({ error: "Missing url param" }, { status: 400 });

  let url: URL;
  try { url = new URL(urlParam); } catch { return NextResponse.json({ error: "Invalid URL" }, { status: 400 }); }

  if (!["http:", "https:"].includes(url.protocol)) {
    return NextResponse.json({ error: "Only HTTP(S) supported" }, { status: 400 });
  }

  const cached = cache.get(url.href);
  if (cached && Date.now() - cached.ts < CACHE_TTL) {
    return NextResponse.json(cached.data);
  }

  try {
    // Redirects seguidos manualmente: cada salto é validado contra SSRF
    let current = url;
    let res: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!(await isPublicUrl(current))) {
        return NextResponse.json({ error: "Blocked host" }, { status: 400 });
      }
      res = await fetch(current.href, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; WellcordBot/1.0)", Accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(5000),
        redirect: "manual",
      });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current);
        res = null;
        continue;
      }
      break;
    }
    if (!res) return NextResponse.json({ error: "Too many redirects" }, { status: 502 });
    if (!res.ok) return NextResponse.json({ error: `Upstream ${res.status}` }, { status: 502 });

    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("text/html") && !ct.includes("application/xhtml")) {
      res.body?.cancel().catch(() => {});
      return NextResponse.json({ error: "Not HTML" }, { status: 422 });
    }
    const html = await readLimited(res, MAX_BYTES);
    const data = extractMeta(html, current.href);
    data.url = url.href;
    cacheSet(url.href, data);
    return NextResponse.json(data, { headers: { "Cache-Control": "public, max-age=1800" } });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Fetch failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
