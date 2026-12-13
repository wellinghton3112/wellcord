"use client";
import { Hash, Volume2 } from "lucide-react";
import { ModalShell } from "@/components/ModalShell";
import { SLOW_MODE_OPTIONS, formatSlowMode } from "@/lib/slow-mode";

type Props = {
  serverName?: string;
  newChannelName: string;
  setNewChannelName: (v: string) => void;
  newChannelType: "text" | "voice";
  setNewChannelType: (v: "text" | "voice") => void;
  newChannelIcon: string;
  setNewChannelIcon: (v: string) => void;
  newChannelImage: File | null;
  setNewChannelImage: (f: File | null) => void;
  newChannelPreview: string;
  setNewChannelPreview: (v: string) => void;
  creatingChannel: boolean;
  slowMode?: number;
  setSlowMode?: (v: number) => void;
  onClose: () => void;
  onCreate: () => void;
};

const ICONS = ["💬","🔥","🎮","🎵","📚","💡","🚀","😂","❤️","📌","🔒","⭐","🎨","💻","📢","🎲","🎯","📝","🔔","💎"];

// Modal criar canal. Extraído de page.tsx sem mudança visual.
export default function ChannelModal(props: Props) {
  const { serverName, newChannelName, setNewChannelName, newChannelType, setNewChannelType, newChannelIcon, setNewChannelIcon, newChannelImage, setNewChannelImage, newChannelPreview, setNewChannelPreview, creatingChannel, slowMode = 0, setSlowMode, onClose, onCreate } = props;
  return (
    <ModalShell onClose={onClose}>
      <div className="p-6">
        <h2 className="text-xl font-bold mb-1">Criar canal</h2>
        <p className="text-sm text-zinc-400 mb-4">Em {serverName}</p>
        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-zinc-300 uppercase">Nome do canal *</label>
            <input maxLength={100} value={newChannelName} onChange={(e) => setNewChannelName(e.target.value)} placeholder="ex: geral" onKeyDown={(e) => { if (e.key === "Enter" && newChannelName.trim() && !creatingChannel) onCreate(); }} className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2 text-foreground outline-none focus:border-accent" autoFocus />
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-300 uppercase">Tipo</label>
            <div className="flex gap-2 mt-1">
              <button onClick={() => setNewChannelType("text")} className={`flex-1 flex items-center justify-center gap-2 py-2 rounded border ${newChannelType === "text" ? "bg-surface-active border-accent text-white" : "bg-surface border-input-bg text-zinc-400"}`}><Hash className="w-4 h-4" /> Texto</button>
              <button onClick={() => setNewChannelType("voice")} className={`flex-1 flex items-center justify-center gap-2 py-2 rounded border ${newChannelType === "voice" ? "bg-surface-active border-accent text-white" : "bg-surface border-input-bg text-zinc-400"}`}><Volume2 className="w-4 h-4" /> Voz</button>
            </div>
          </div>
          {newChannelType === "text" && setSlowMode && (
            <div>
              <label className="text-xs font-bold text-zinc-300 uppercase" htmlFor="slow-mode">Slow mode</label>
              <select id="slow-mode" value={slowMode} onChange={(e) => setSlowMode(Number(e.target.value))} className="w-full mt-1 bg-surface border border-input-bg rounded px-3 py-2 text-foreground outline-none focus:border-accent">
                {SLOW_MODE_OPTIONS.map((v) => <option key={v} value={v}>{formatSlowMode(v)}</option>)}
              </select>
              <p className="text-[11px] text-zinc-400 mt-1">Intervalo mínimo entre mensagens de cada membro. Dono e moderadores ficam isentos.</p>
            </div>
          )}
          <div>
            <label className="text-xs font-bold text-zinc-300 uppercase">Ícone predefinido</label>
            <div className="grid grid-cols-8 gap-2 mt-2">
              {ICONS.map((ic) => (
                <button key={ic} onClick={() => { setNewChannelIcon(ic); setNewChannelImage(null); setNewChannelPreview(""); }} className={`w-9 h-9 rounded flex items-center justify-center text-lg border ${newChannelIcon === ic && !newChannelImage ? "bg-accent border-accent" : "bg-surface border-input-bg hover:bg-surface-active"}`}>{ic}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-zinc-300 uppercase">Ou imagem do computador</label>
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0] || null; setNewChannelImage(f); if (f) setNewChannelPreview(URL.createObjectURL(f)); else setNewChannelPreview(""); }} className="w-full mt-1 text-sm text-zinc-400 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-surface-active file:text-foreground hover:file:bg-border" />
            {newChannelPreview && <img src={newChannelPreview} alt="preview" className="w-12 h-12 rounded object-cover mt-2 border border-border" />}
          </div>
        </div>
        <div className="flex justify-end gap-3 mt-6">
          <button onClick={onClose} className="px-4 py-2 text-sm hover:underline">Cancelar</button>
          <button onClick={onCreate} disabled={!newChannelName.trim() || creatingChannel} className="px-6 py-2 bg-accent hover:bg-accent-hover disabled:opacity-50 rounded text-sm font-medium text-white">{creatingChannel ? "Criando..." : "Criar canal"}</button>
        </div>
      </div>
    </ModalShell>
  );
}
