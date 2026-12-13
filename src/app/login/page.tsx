"use client";
import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { APP_VERSION } from "@/lib/version";
import { loadSettings, applyTheme } from "@/components/modals/SettingsModal";

export default function LoginPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [info, setInfo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Aplica tema salvo (claro/escuro + destaque) mesmo antes do login
  useEffect(() => {
    const s = loadSettings();
    applyTheme(s.theme, s.accentColor);
    const q = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- lê a URL uma vez ao abrir */
    if (q.get("forgot")) setMode("forgot");
    if (q.get("error") === "confirmacao_falhou") setError("Link inválido ou expirado. Peça um novo e abra-o no mesmo navegador em que pediu.");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Esqueci minha senha: o link volta por /auth/callback e cai em /reset-password
  const sendReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setLoading(false);
    if (error) {
      if ((error as { status?: number }).status === 429 || /rate limit|seconds/i.test(error.message)) setError("Muitos pedidos seguidos. Espere alguns minutos e tente de novo.");
      else setError(error.message);
      return;
    }
    // Não revela se o e-mail tem conta
    setInfo("Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha. Confira também o spam/lixo eletrônico e abra o link neste mesmo navegador.");
  };

  const handle = async (e: React.FormEvent) => {
    e.preventDefault();
    // Para onde voltar após o login (ex.: /join/CODIGO). Só caminhos internos.
    const raw = new URLSearchParams(window.location.search).get("next") || "/";
    const next = raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
    setError("");
    setLoading(true);
    try {
      if (mode === "register") {
        if (!username.trim()) throw new Error("Escolha um nome de usuário");
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username } },
        });
        if (error) throw error;
        // Se confirmação de email estiver desabilitada, já loga
        const { error: loginErr } = await supabase.auth.signInWithPassword({ email, password });
        if (!loginErr) router.push(next);
        else setError("Conta criada! Verifique seu email para confirmar e depois faça login.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push(next);
      }
    } catch (err: any) {
      setError(/invalid login credentials/i.test(err.message) ? "E-mail ou senha incorretos. Esqueceu a senha? Clique em \"Esqueci minha senha\"." : err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-[480px] bg-background rounded-lg overflow-hidden shadow-2xl border border-border">
        <div className="bg-accent h-2" />
        <div className="p-8">
          <h1 className="text-2xl font-bold text-foreground text-center">Boas-vindas ao WellCORD!</h1>
          <p className="text-zinc-400 text-center text-sm mt-1">O Discord dos seus amigos — agora com login seguro</p>

          <div className="flex bg-surface rounded-full p-1 mt-6">
            <button onClick={() => setMode("login")} className={`flex-1 py-1.5 rounded-full text-sm font-medium ${mode === "login" ? "bg-surface-active text-foreground" : "text-zinc-400"}`}>Entrar</button>
            <button onClick={() => setMode("register")} className={`flex-1 py-1.5 rounded-full text-sm font-medium ${mode === "register" ? "bg-surface-active text-foreground" : "text-zinc-400"}`}>Registrar</button>
          </div>

          {mode === "forgot" ? (
            <form onSubmit={sendReset} className="mt-6 space-y-4">
              <p className="text-sm text-zinc-300">Digite o e-mail da sua conta. Vamos enviar um link para você criar uma nova senha.</p>
              <div>
                <label className="text-xs font-bold text-zinc-500 uppercase">Email *</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required autoFocus />
              </div>
              {error && <p className="text-sm text-red-400 bg-red-400/10 border border-red-400/20 rounded p-2">{error}</p>}
              {info && <p className="text-sm text-success bg-success/10 border border-success/20 rounded p-2">{info}</p>}
              <button type="submit" disabled={loading} className="w-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium py-2.5 rounded transition-colors">
                {loading ? "Enviando..." : "Enviar link"}
              </button>
              <button type="button" onClick={() => { setMode("login"); setError(""); setInfo(""); }} className="w-full text-sm text-zinc-400 hover:text-foreground">Voltar para o login</button>
            </form>
          ) : (
          <form onSubmit={handle} className="mt-6 space-y-4">
            {mode === "register" && (
              <div>
                <label className="text-xs font-bold text-zinc-500 uppercase">Nome de usuário *</label>
                <input maxLength={32} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="ex: wellington" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required />
              </div>
            )}
            <div>
              <label className="text-xs font-bold text-zinc-500 uppercase">Email *</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required />
            </div>
            <div>
              <label className="text-xs font-bold text-zinc-500 uppercase">Senha *</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2.5 text-foreground outline-none focus:border-accent" required />
              <div className="flex items-center justify-between mt-1">
                <p className="text-xs text-zinc-400">Mínimo 6 caracteres</p>
                {mode === "login" && (
                  <button type="button" onClick={() => { setMode("forgot"); setError(""); }} className="text-xs text-accent hover:underline">Esqueci minha senha</button>
                )}
              </div>
            </div>
            {error && <p className="text-sm text-red-400 bg-red-400/10 border border-red-400/20 rounded p-2">{error}</p>}
            <button type="submit" disabled={loading} className="w-full bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium py-2.5 rounded transition-colors">
              {loading ? "Carregando..." : mode === "login" ? "Entrar" : "Criar conta"}
            </button>
          </form>
          )}
          <p className="text-xs text-zinc-400 text-center mt-6">Ao registrar, você concorda com os Termos do WellCORD. Perfil salvo em Supabase Auth.</p>
          <p className="text-[10px] font-mono text-zinc-600 text-center mt-2">{APP_VERSION}</p>
        </div>
      </div>
    </div>
  );
}
