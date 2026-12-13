import { NextResponse } from "next/server";

type LogEntry = {
  level: string;
  message: string;
  context?: string;
  data?: unknown;
  timestamp: string;
  url?: string;
  userAgent?: string;
};

// Armazena logs em memória (últimas 200 entradas)
// Em produção, integrar com Datadog/Sentry/etc
const logs: LogEntry[] = [];
const MAX_LOGS = 200;
const MAX_ENTRY_BYTES = 16 * 1024;
const LEVELS = new Set(["debug", "info", "warn", "error"]);

export async function POST(req: Request) {
  try {
    const raw = await req.text();
    if (raw.length > MAX_ENTRY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }
    const entry = JSON.parse(raw) as LogEntry;

    if (typeof entry?.message !== "string" || !LEVELS.has(entry.level)) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    entry.message = entry.message.slice(0, 2000);
    if (typeof entry.context === "string") entry.context = entry.context.slice(0, 100);

    // Store em memória
    logs.push(entry);
    if (logs.length > MAX_LOGS) logs.shift();

    // Console no servidor
    const prefix = `[${entry.timestamp}] [${entry.level.toUpperCase()}]`;
    const ctx = entry.context ? ` [${entry.context}]` : "";
    const msg = `${prefix}${ctx} ${entry.message}`;

    if (entry.level === "error") {
      console.error(msg, entry.data || "");
    } else if (entry.level === "warn") {
      console.warn(msg, entry.data || "");
    } else {
      console.log(msg, entry.data || "");
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

// GET para ver logs (protegido por token). Sem LOG_VIEWER_TOKEN configurado,
// a leitura fica desabilitada (antes havia um token padrão público no código).
export async function GET(req: Request) {
  const token = process.env.LOG_VIEWER_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "Log viewer disabled" }, { status: 404 });
  }
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${token}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const level = url.searchParams.get("level");
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "50", 10) || 50, 1), MAX_LOGS);

  let filtered = logs;
  if (level) filtered = filtered.filter((l) => l.level === level);

  return NextResponse.json({
    total: filtered.length,
    logs: filtered.slice(-limit),
  });
}
