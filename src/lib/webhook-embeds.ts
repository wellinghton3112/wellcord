import type { EmbedField, WebhookEmbed } from "@/lib/chat-types";

// Normaliza embeds recebidos de serviços externos: mantém só campos conhecidos,
// com tipos corretos e tamanhos limitados (mesmos limites do Discord).

const str = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim() ? v.slice(0, max) : undefined;

const httpUrl = (v: unknown): string | undefined => {
  const s = str(v, 500);
  return s && /^https?:\/\//i.test(s) ? s : undefined;
};

export function sanitizeEmbeds(input: unknown): WebhookEmbed[] {
  if (!Array.isArray(input)) return [];
  const out: WebhookEmbed[] = [];
  for (const raw of input.slice(0, 10)) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    const author = e.author && typeof e.author === "object" ? (e.author as Record<string, unknown>) : null;
    const footer = e.footer && typeof e.footer === "object" ? (e.footer as Record<string, unknown>) : null;
    const fields: EmbedField[] = Array.isArray(e.fields)
      ? e.fields.slice(0, 25).flatMap((f) => {
          if (!f || typeof f !== "object") return [];
          const ff = f as Record<string, unknown>;
          const name = str(ff.name, 256);
          const value = str(ff.value, 1024);
          return name && value ? [{ name, value, inline: ff.inline !== false }] : [];
        })
      : [];
    const embed: WebhookEmbed = {
      title: str(e.title, 256),
      description: str(e.description, 4096),
      url: httpUrl(e.url),
      color: typeof e.color === "number" && Number.isFinite(e.color) ? Math.max(0, Math.min(0xffffff, Math.floor(e.color))) : undefined,
      author: author ? { name: str(author.name, 256), url: httpUrl(author.url) } : undefined,
      fields: fields.length > 0 ? fields : undefined,
      footer: footer ? { text: str(footer.text, 2048) } : undefined,
      timestamp: str(e.timestamp, 64),
    };
    // Remove chaves undefined (JSON mais limpo no banco)
    const clean = Object.fromEntries(Object.entries(embed).filter(([, v]) => v !== undefined)) as WebhookEmbed;
    if (clean.title || clean.description || clean.author?.name || clean.fields?.length || clean.footer?.text) {
      out.push(clean);
    }
  }
  return out;
}
