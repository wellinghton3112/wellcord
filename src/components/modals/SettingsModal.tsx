"use client";
import { useState, useEffect } from "react";
import { X, Monitor, Moon, Sun, Bell, BellOff, Keyboard, Volume2, VolumeX } from "lucide-react";
import { ModalShell } from "@/components/ModalShell";
import { APP_VERSION } from "@/lib/version";

type Settings = {
  theme: "dark" | "light" | "system";
  notifications: boolean;
  sounds: boolean;
  compactMode: boolean;
  accentColor: string;
};

export const DEFAULT_ACCENT = "#5865F2";

const DEFAULT: Settings = { theme: "dark", notifications: true, sounds: true, compactMode: false, accentColor: DEFAULT_ACCENT };

const ACCENT_PRESETS = [DEFAULT_ACCENT, "#ED4245", "#FEE75C", "#57F287", "#EB459E", "#F47B67", "#E9A040", "#3BA55C"];

export function loadSettings(): Settings {
  if (typeof window === "undefined") return DEFAULT;
  try {
    const raw = localStorage.getItem("wellcord-settings");
    const s: Settings = raw ? { ...DEFAULT, ...JSON.parse(raw) } : DEFAULT;
    // Normaliza accent legado inválido (ex: "var(--accent)") para o padrão
    if (typeof s.accentColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(s.accentColor)) {
      s.accentColor = DEFAULT_ACCENT;
    }
    return s;
  } catch { return DEFAULT; }
}

function saveSettings(s: Settings) {
  localStorage.setItem("wellcord-settings", JSON.stringify(s));
  applyTheme(s.theme, s.accentColor);
}

function resolveTheme(theme: string): "light" | "dark" {
  if (theme === "light") return "light";
  if (theme === "dark") return "dark";
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) return "light";
  return "dark";
}

export function applyTheme(theme: string, accent?: string) {
  const root = document.documentElement;
  const resolved = resolveTheme(theme);
  root.classList.toggle("light-theme", resolved === "light");
  root.classList.toggle("dark-theme", resolved !== "light");
  if (accent) root.style.setProperty("--accent", accent);
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULT);
  useEffect(() => {
    const s = loadSettings();
    setSettings(s);
    applyTheme(s.theme, s.accentColor);
    // Reage a mudança do tema do SO quando "system" está ativo
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const onChange = () => {
      const cur = loadSettings();
      if (cur.theme === "system") applyTheme("system", cur.accentColor);
    };
    mq?.addEventListener?.("change", onChange);
    return () => mq?.removeEventListener?.("change", onChange);
  }, []);
  return { settings, setSettings: (s: Settings) => { setSettings(s); saveSettings(s); } };
}

type Props = {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
};

export default function SettingsModal({ settings, onChange, onClose }: Props) {
  const [local, setLocal] = useState(settings);

  const update = (patch: Partial<Settings>) => {
    const next = { ...local, ...patch };
    setLocal(next);
    onChange(next);
  };

  const shortcuts = [
    { keys: "Enter", desc: "Enviar mensagem" },
    { keys: "Shift + Enter", desc: "Nova linha" },
    { keys: "Escape", desc: "Fechar modal / cancelar" },
    { keys: "Ctrl + K", desc: "Buscar mensagem" },
  ];

  return (
    <ModalShell onClose={onClose} maxWidth="max-w-lg">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border">
        <h2 className="text-xl font-bold">Configurações</h2>
        <button onClick={onClose} className="p-1 hover:bg-surface-hover rounded"><X className="w-5 h-5 text-zinc-400" /></button>
      </div>

      <div className="p-6 space-y-8 max-h-[70vh] overflow-y-auto">
        {/* Tema */}
        <section>
          <h3 className="text-sm font-bold text-zinc-300 uppercase tracking-wide mb-3">Aparência</h3>
          <div className="grid grid-cols-3 gap-3">
            {([
              { value: "dark", icon: Moon, label: "Escuro" },
              { value: "light", icon: Sun, label: "Claro" },
              { value: "system", icon: Monitor, label: "Sistema" },
            ] as const).map(({ value, icon: Icon, label }) => (
              <button
                key={value}
                onClick={() => update({ theme: value })}
                className={`flex flex-col items-center gap-2 p-4 rounded-xl border transition-colors ${
                  local.theme === value
                    ? "border-accent text-accent"
                    : "bg-surface border-border text-zinc-400 hover:bg-surface-hover"
                }`}
              >
                <Icon className="w-6 h-6" />
                <span className="text-sm font-medium">{label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Cor de destaque */}
        <section>
          <h3 className="text-sm font-bold text-zinc-300 uppercase tracking-wide mb-3">Cor de destaque</h3>
          <div className="flex items-center gap-3 flex-wrap">
            {ACCENT_PRESETS.map((c) => (
              <button
                key={c}
                onClick={() => update({ accentColor: c })}
                className={`w-10 h-10 rounded-full border-2 transition-all ${local.accentColor === c ? "border-white scale-110" : "border-transparent hover:scale-105"}`}
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
            <label className="w-10 h-10 rounded-full border-2 border-dashed border-zinc-500 hover:border-zinc-300 flex items-center justify-center cursor-pointer transition-colors" title="Cor personalizada">
              <span className="text-lg text-zinc-400">+</span>
              <input
                type="color"
                value={local.accentColor}
                onChange={(e) => update({ accentColor: e.target.value })}
                className="sr-only"
              />
            </label>
          </div>
        </section>

        {/* Notificações */}
        <section>
          <h3 className="text-sm font-bold text-zinc-300 uppercase tracking-wide mb-3">Notificações</h3>
          <div className="space-y-3">
            <ToggleRow
              icon={local.notifications ? Bell : BellOff}
              label="Notificações push"
              desc="Receber alertas de menções e DMs"
              checked={local.notifications}
              onChange={(v) => update({ notifications: v })}
            />
            <ToggleRow
              icon={local.sounds ? Volume2 : VolumeX}
              label="Sons"
              desc="Reproduzir sons de notificação"
              checked={local.sounds}
              onChange={(v) => update({ sounds: v })}
            />
          </div>
        </section>

        {/* Atalhos */}
        <section>
          <h3 className="text-sm font-bold text-zinc-300 uppercase tracking-wide mb-3">Atalhos de teclado</h3>
          <div className="space-y-2">
            {shortcuts.map((s) => (
              <div key={s.keys} className="flex items-center justify-between py-2 px-3 rounded-lg bg-surface">
                <span className="text-sm text-zinc-300">{s.desc}</span>
                <kbd className="px-2 py-1 rounded bg-input-bg border border-border text-xs text-zinc-400 font-mono">{s.keys}</kbd>
              </div>
            ))}
          </div>
        </section>

        {/* Conta */}
        <section>
          <h3 className="text-sm font-bold text-zinc-300 uppercase tracking-wide mb-3">Conta</h3>
          <a href="/reset-password" className="inline-block bg-surface hover:bg-surface-hover border border-border text-sm px-4 py-2 rounded">Alterar senha</a>
        </section>

        {/* Info */}
        <section className="text-center text-xs text-zinc-600 pt-2 border-t border-border">
          WellCORD • {APP_VERSION} • Feito com Next.js + Supabase
        </section>
      </div>
    </ModalShell>
  );
}

function ToggleRow({ icon: Icon, label, desc, checked, onChange }: { icon: any; label: string; desc: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg bg-surface">
      <div className="flex items-center gap-3">
        <Icon className="w-5 h-5 text-zinc-400" />
        <div>
          <p className="text-sm text-foreground">{label}</p>
          <p className="text-xs text-zinc-400">{desc}</p>
        </div>
      </div>
      <button
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-6 rounded-full transition-colors ${checked ? "bg-accent" : "bg-zinc-600"}`}
      >
        <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? "left-5" : "left-1"}`} />
      </button>
    </div>
  );
}
