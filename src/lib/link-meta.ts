// Extração de metadados (Open Graph/Twitter) para pré-visualização de links.

export type LinkEmbedData = {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
  favicon: string | null;
};

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

function absoluteHttpUrl(value: string | null, base: string): string | null {
  if (!value) return null;
  try {
    const u = new URL(value, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function extractMeta(html: string, url: string): LinkEmbedData {
  const get = (prop: string) => {
    // Aceita aspas simples/duplas e qualquer ordem entre property/name e content
    const tags = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of tags) {
      const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
      if (key?.toLowerCase() !== prop) continue;
      const content = tag.match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i)?.[2];
      if (content) return decodeEntities(content.trim());
    }
    return null;
  };

  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
  const title = get("og:title") || get("twitter:title") || (titleTag ? decodeEntities(titleTag.trim()) : null);
  const description = get("og:description") || get("twitter:description") || get("description");
  const image = absoluteHttpUrl(get("og:image") || get("twitter:image"), url);
  const siteName = get("og:site_name");
  const iconHref = html.match(/<link[^>]*rel=["'](?:shortcut )?icon["'][^>]*href=["']([^"']*)["']/i)?.[1] || null;
  const favicon = absoluteHttpUrl(iconHref ? decodeEntities(iconHref) : null, url);

  return {
    url,
    title: title?.slice(0, 300) || null,
    description: description?.slice(0, 500) || null,
    image,
    siteName: siteName?.slice(0, 100) || null,
    favicon,
  };
}

