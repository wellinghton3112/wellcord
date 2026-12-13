"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";

type SaveFn = (id: string, content: string) => void;

// Edição inline de mensagem.
// O EditBox precisa ter identidade ESTÁVEL: antes era recriado a cada render,
// então o React remontava o <input> a cada tecla (cursor pulando, memo quebrado).
// O rascunho vive num ref + estado local do próprio EditBox.
export function useMessageEdit() {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  const draftRef = useRef("");

  const startEdit = useCallback((id: string, content: string) => {
    draftRef.current = content;
    editingIdRef.current = id;
    setEditingId(id);
  }, []);

  const cancelEdit = useCallback(() => {
    draftRef.current = "";
    editingIdRef.current = null;
    setEditingId(null);
  }, []);

  const saveEdit = useCallback((save: SaveFn) => {
    const id = editingIdRef.current;
    const draft = draftRef.current.trim();
    if (id && draft) save(id, draft);
    cancelEdit();
  }, [cancelEdit]);

  const EditBox = useMemo(() => {
    function EditBoxInner({ save }: { save: SaveFn }) {
      const [value, setValue] = useState(draftRef.current);
      const update = (v: string) => { draftRef.current = v; setValue(v); };
      return (
        <div className="mt-1 flex items-start gap-2">
          <textarea
            maxLength={4000}
            value={value}
            onChange={(e) => update(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveEdit(save); }
              if (e.key === "Escape") cancelEdit();
            }}
            rows={Math.min(8, Math.max(1, value.split("\n").length))}
            className="flex-1 resize-none bg-surface rounded px-2 py-1 text-[15px] outline-none focus:ring-1 focus:ring-accent min-w-0"
            autoFocus
            onFocus={(e) => { const len = e.currentTarget.value.length; e.currentTarget.setSelectionRange(len, len); }}
          />
          <button onClick={() => saveEdit(save)} className="text-xs text-accent hover:underline shrink-0 mt-1.5">Salvar</button>
          <button onClick={cancelEdit} className="p-1 hover:bg-surface rounded shrink-0 mt-0.5" title="Cancelar (Esc)"><X className="w-3.5 h-3.5 text-zinc-400" /></button>
        </div>
      );
    }
    return EditBoxInner;
  }, [saveEdit, cancelEdit]);

  return { editingId, startEdit, cancelEdit, saveEdit, EditBox };
}
