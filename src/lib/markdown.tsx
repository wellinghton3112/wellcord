"use client";
import React, { useState } from "react";

type Token =
  | { type: "text"; content: string }
  | { type: "bold"; content: string }
  | { type: "italic"; content: string }
  | { type: "strikethrough"; content: string }
  | { type: "code"; content: string }
  | { type: "spoiler"; content: string }
  | { type: "codeblock"; content: string; lang?: string };

function parseInline(text: string): Token[] {
  const tokens: Token[] = [];
  // Order matters: code first (to avoid parsing inside code), then bold, italic, strikethrough
  // _itálico_ exige limite de palavra: senão nomes como "meu_nome_aqui" viravam itálico
  const regex = /(```[\s\S]*?```)|(`[^`]+`)|(\*\*\*[^*]+\*\*\*)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(__[^_]+__)|(?<![A-Za-z0-9])(_[^_\s][^_]*_)(?![A-Za-z0-9])|(\|\|[^|]+\|\|)|(~~[^~]+~~)/g;
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) {
      tokens.push({ type: "text", content: text.slice(last, m.index) });
    }

    if (m[1]) {
      // ```code block``` inline (rare but handle)
      tokens.push({ type: "code", content: m[1].slice(3, -3).trim() });
    } else if (m[2]) {
      tokens.push({ type: "code", content: m[2].slice(1, -1) });
    } else if (m[3]) {
      tokens.push({ type: "bold", content: m[3].slice(3, -3) });
      // Also check for bold+italic: ***text***
      const inner = m[3].slice(3, -3);
      if (inner.startsWith("*") && inner.endsWith("*")) {
        tokens[tokens.length - 1] = { type: "bold", content: inner.slice(1, -1) };
      }
    } else if (m[4]) {
      tokens.push({ type: "bold", content: m[4].slice(2, -2) });
    } else if (m[5]) {
      tokens.push({ type: "italic", content: m[5].slice(1, -1) });
    } else if (m[6]) {
      tokens.push({ type: "bold", content: m[6].slice(2, -2) });
    } else if (m[7]) {
      tokens.push({ type: "italic", content: m[7].slice(1, -1) });
    } else if (m[8]) {
      tokens.push({ type: "spoiler", content: m[8].slice(2, -2) });
    } else if (m[9]) {
      tokens.push({ type: "strikethrough", content: m[9].slice(2, -2) });
    }
    last = m.index + m[0].length;
  }

  if (last < text.length) {
    tokens.push({ type: "text", content: text.slice(last) });
  }

  return tokens;
}

export function parseMarkdown(text: string): Token[] {
  const lines = text.split("\n");
  const tokens: Token[] = [];
  let i = 0;

  while (i < lines.length) {
    // Fenced code block: ```lang\n...\n```
    if (lines[i].trimStart().startsWith("```")) {
      const lang = lines[i].trimStart().slice(3).trim() || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      tokens.push({ type: "codeblock", content: codeLines.join("\n"), lang });
      continue;
    }

    // Regular line: parse inline markdown
    const inlineTokens = parseInline(lines[i]);
    tokens.push(...inlineTokens);

    if (i < lines.length - 1) {
      tokens.push({ type: "text", content: "\n" });
    }
    i++;
  }

  return tokens;
}

const URL_SPLIT = /(https?:\/\/[^\s<>"')\]]+)/g;

// Texto comum: URLs viram links clicáveis; o resto passa pelo mentionize
function renderText(text: string, mentionize?: (text: string) => React.ReactNode): React.ReactNode {
  const parts = text.split(URL_SPLIT);
  if (parts.length === 1) return mentionize ? mentionize(text) : text;
  return parts.map((p, i) => {
    if (i % 2 === 1) {
      // Pontuação final não faz parte do link ("veja https://x.com.")
      const m = p.match(/^(.*?)([.,!?)]*)$/);
      const href = m?.[1] || p;
      const tail = m?.[2] || "";
      return (
        <React.Fragment key={i}>
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline break-all" onClick={(e) => e.stopPropagation()}>{href}</a>
          {tail}
        </React.Fragment>
      );
    }
    return p ? <React.Fragment key={i}>{mentionize ? mentionize(p) : p}</React.Fragment> : null;
  });
}

function Spoiler({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={shown ? undefined : "Spoiler — clique para revelar"}
      onClick={(e) => { e.stopPropagation(); setShown(true); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setShown(true); }}
      className={`rounded px-0.5 transition-colors ${shown ? "bg-surface-active" : "bg-zinc-600 text-transparent cursor-pointer select-none hover:bg-zinc-500"}`}
    >
      {children}
    </span>
  );
}

export function MarkdownText({ text, className, mentionize }: { text: string; className?: string; mentionize?: (text: string) => React.ReactNode }) {
  const tokens = parseMarkdown(text);

  return (
    <span className={className}>
      {tokens.map((t, i) => {
        switch (t.type) {
          case "bold":
            return <strong key={i} className="font-bold">{t.content}</strong>;
          case "italic":
            return <em key={i} className="italic">{t.content}</em>;
          case "spoiler":
            return <Spoiler key={i}>{t.content}</Spoiler>;
          case "strikethrough":
            return <del key={i} className="line-through text-zinc-400">{t.content}</del>;
          case "code":
            return (
              <code key={i} className="px-1.5 py-0.5 rounded bg-surface text-[#E9967A] text-[13px] font-mono border border-border">
                {t.content}
              </code>
            );
          case "codeblock":
            return (
              <pre key={i} className="my-1 rounded-lg bg-input-bg border border-border overflow-x-auto">
                {t.lang && (
                  <div className="px-3 py-1 text-[10px] text-zinc-400 border-b border-border font-mono">{t.lang}</div>
                )}
                <code className="block px-3 py-2 text-[13px] font-mono text-foreground whitespace-pre">{t.content}</code>
              </pre>
            );
          default:
            return <span key={i}>{renderText(t.content, mentionize)}</span>;
        }
      })}
    </span>
  );
}
