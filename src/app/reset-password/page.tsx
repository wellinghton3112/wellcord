"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { loadSettings, applyTheme } from "@/components/modals/SettingsModal";

// Definir nova senha. Chega aqui de dois jeitos:
// 1) pelo link do e-mail "Esqueci minha senha" (/auth/callback cria a sessão)
// 2) logado, por Configurações > Alterar senha
export default function ResetPasswordPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "no-session" | "done">("checking");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const s = loadSettings();
    applyTheme(s.theme, s.accentColor);
    let alive = true;
    const apply = (session: { user: { email?: string } } | null) => {
      if (!alive) return;
      if (session) { setEmail(session.user.email || ""); setStatus("ready"); }
    };
    // Link no formato antigo (#access_token) também chega aqui via evento
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => apply(session));
    supabase.auth.getSession().then(({ data: { session } }) => {
      apply(session);
      if (!session) setTimeout(() => { if (alive) setStatus((st) => (st === "checking" ? "no-session" : st)); }, 1500);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [supabase]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 6) { setError("A senha precisa ter pelo menos 6 caracteres."); return; }
    if (password !== confirm) { setError("As senhas não conferem."); return; }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      const code = (error as { code?: string }).code;
      if (code === "same_password" || /different from the old/i.test(error.message)) setError("A nova senha precisa ser diferente da atual.");
      else if (code === "weak_password") setError("Senha fraca demais. Use pelo menos 6 caracteres, misturando letras e números.");
      else if (/session/i.test(error.message)) { setError("Seu link expirou. Peça um novo em \"Esqueci minha senha\"."); setStatus("no-session"); }
      else setError(error.message);
      return;
    }
    setStatus("done");
    setTimeout(() => router.push("/"), 1500);
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-[440px] bg-background rounded-lg overflow-hidden shadow-2xl border border-border">
        <div className="bg-accent h-2" />
        <div className="p-8">
          <h1 className="text-2xl font-bold text-foreground text-center">Definir nova senha</h1>
          {status === "checking" && <p className="text-zinc-400 text-center text-sm mt-6">Verificando o link...</p>}
          {status === "no-session" && (
            <div className="mt-6 space-y-4 text-center">
              <p className="text-sm text-zinc-300">Link inválido ou expirado. Peça um novo link em &quot;Esqueci minha senha&quot; e abra-o neste mesmo navegador.</p>
              <button onClick={() => router.push("/login?forgot=1")} className="w-full bg-accent hover:bg-accent-hover text-white font-medium py-2.5 rounded">Pedir novo link</button>
            </div>
          )}
          {status === "done" && <p className="text-success text-center text-sm mt-6">✅ Senha alterada! Entrando...</p>}
          {status === "ready" && (
            <form onSubmit={submit} className="mt-6 space-y-4">
              {email && <p className="text-xs text-zinc-400 text-center">Conta: <span className="text-zinc-200">{email}</span></p>}
              <div>
                <label className="text-xs font-bold text-zinc-500 uppercase">Nova senha *</label>
                <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required minLength={6} autoFocus />
              </div>
              <div>
                <label className="text-xs font-bold text-zinc-500 uppercase">Confirmar nova senha *</label>
                <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required minLength={6} />
                <p className="text-xs text-zinc-400 mt-1">Mínimo 6 caracteres</p>
              </div>
              {error && <p className="text-sm text-red-400 bg-red-400/10 border border-red-400/20 rounded p-2">{error}</p>}
              <button type="submit" disabled={saving} className="w-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium py-2.5 rounded transition-colors">
                {saving ? "Salvando..." : "Salvar nova senha"}
              </button>
              <button type="button" onClick={() => router.push("/")} className="w-full text-sm text-zinc-400 hover:text-foreground">Cancelar</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
