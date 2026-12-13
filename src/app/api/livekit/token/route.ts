import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { isUuid, sanitizeSessionId, sfuIdentity, sfuRoomName } from "@/lib/livekit";

// Gera o token de acesso ao LiveKit para quem pode usar o canal de voz.
// Só libera publicar tela (vídeo + áudio do sistema): voz e câmera seguem no P2P.
export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) {
    return NextResponse.json({ error: "Servidor de mídia não configurado" }, { status: 503 });
  }

  const auth = req.headers.get("authorization") || "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!jwt) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  let body: { channelId?: unknown; sessionId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Corpo inválido" }, { status: 400 });
  }
  const channelId = body.channelId;
  const sessionId = sanitizeSessionId(body.sessionId);
  if (!isUuid(channelId) || !sessionId) {
    return NextResponse.json({ error: "Parâmetros inválidos" }, { status: 400 });
  }

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userErr } = await supabase.auth.getUser(jwt);
  if (userErr || !user) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const { data: allowed, error: rpcErr } = await supabase.rpc("can_use_voice_channel", { p_channel: channelId });
  if (rpcErr || allowed !== true) {
    return NextResponse.json({ error: "Sem acesso a este canal" }, { status: 403 });
  }

  const { data: profile } = await supabase.from("profiles").select("username").eq("id", user.id).maybeSingle();

  const identity = sfuIdentity(user.id, sessionId);
  const at = new AccessToken(apiKey, apiSecret, {
    identity,
    name: profile?.username || sessionId,
    ttl: "6h",
  });
  at.addGrant({
    roomJoin: true,
    room: sfuRoomName(channelId),
    canSubscribe: true,
    canPublish: true,
    canPublishData: false,
    canPublishSources: [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });

  return NextResponse.json(
    { url, identity, token: await at.toJwt() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
