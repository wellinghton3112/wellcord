import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sanitizeEmbeds } from "@/lib/webhook-embeds";

// O webhook é chamado por serviços externos (sem sessão de usuário), então
// precisa da service role key para ler channel_webhooks e inserir mensagens.
// Com a anon key as políticas RLS bloqueiam tudo e o webhook nunca funciona.
let client: SupabaseClient | null = null;
function getClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  client ??= createClient(url, key, { auth: { persistSession: false } });
  return client;
}

const MAX_CONTENT = 4000;
const TOKEN_RE = /^[A-Za-z0-9-]{16,64}$/;

function notConfigured() {
  return NextResponse.json(
    { error: "Webhooks não configurados: defina SUPABASE_SERVICE_ROLE_KEY no servidor" },
    { status: 503 }
  );
}

// POST /api/webhooks/[token] — envia mensagem via webhook
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: "Invalid webhook" }, { status: 404 });
  const supabase = getClient();
  if (!supabase) return notConfigured();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "JSON body required" }, { status: 400 });
  }
  const content = typeof body.content === "string" ? body.content.trim() : "";
  const embeds = sanitizeEmbeds(body.embeds);
  if (!content && embeds.length === 0) {
    return NextResponse.json({ error: "content or embeds required" }, { status: 400 });
  }
  if (content.length > MAX_CONTENT) {
    return NextResponse.json({ error: `content exceeds ${MAX_CONTENT} characters` }, { status: 400 });
  }

  // Valida webhook
  const { data: webhook, error: whErr } = await supabase
    .from("channel_webhooks")
    .select("id, channel_id, name, avatar_url")
    .eq("token", token)
    .maybeSingle();

  if (whErr || !webhook) {
    return NextResponse.json({ error: "Invalid webhook" }, { status: 404 });
  }

  // Nome customizado por requisição (como no Discord), limitado
  const username = typeof body.username === "string" && body.username.trim()
    ? body.username.trim().slice(0, 80)
    : webhook.name;

  const { data: msg, error: msgErr } = await supabase
    .from("messages")
    .insert({
      channel_id: webhook.channel_id,
      user_id: null, // mensagem de bot: sem usuário real (ver supabase-webhooks-fix.sql)
      username,
      avatar: webhook.avatar_url || "🤖",
      color: "#5865F2",
      content,
      embeds: embeds.length > 0 ? embeds : null,
      metadata: {
        webhook_id: webhook.id,
        webhook_name: username,
        webhook_avatar: webhook.avatar_url,
      },
    })
    .select("id, created_at")
    .single();

  if (msgErr) {
    console.error("[webhook] insert failed:", msgErr.message);
    return NextResponse.json({ error: "Failed to post message" }, { status: 500 });
  }

  return NextResponse.json({ id: msg.id, created_at: msg.created_at });
}

// GET /api/webhooks/[token] — info do webhook (para teste)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: "Invalid webhook" }, { status: 404 });
  const supabase = getClient();
  if (!supabase) return notConfigured();
  const { data, error } = await supabase
    .from("channel_webhooks")
    .select("id, name, channel_id, created_at")
    .eq("token", token)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Invalid webhook" }, { status: 404 });
  }

  return NextResponse.json(data);
}
