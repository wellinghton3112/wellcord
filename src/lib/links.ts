const URL_REGEX = /https?:\/\/[^\s<>"')\]]+/g;

export function extractUrls(text: string): string[] {
  const matches = text.match(URL_REGEX);
  if (!matches) return [];
  return [...new Set(matches.map((u) => {
    let url = u;
    while (url.endsWith(".") || url.endsWith(",") || url.endsWith(")") || url.endsWith("?") || url.endsWith("!")) {
      url = url.slice(0, -1);
    }
    try { new URL(url); return url; } catch { return ""; }
  }).filter(Boolean))];
}

// URL de anexo vem do banco e qualquer usuário pode gravá-la pela API.
// Só aceita https (bloqueia javascript:, data:, etc.) e, quando conhecido,
// o host do próprio Supabase (onde o app guarda os arquivos).
export function safeAttachmentUrl(url: string | null | undefined, storageHost = supabaseHost()): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    if (storageHost && u.host !== storageHost) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function supabaseHost(): string | null {
  try { return process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host : null; } catch { return null; }
}
