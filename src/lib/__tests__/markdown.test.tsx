import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { parseMarkdown, MarkdownText } from "@/lib/markdown";
import { formatSlowMode } from "@/lib/slow-mode";

describe("parseMarkdown", () => {
  it("parses spoilers", () => {
    expect(parseMarkdown("a ||segredo|| b")).toContainEqual({ type: "spoiler", content: "segredo" });
  });
  it("does not italicize snake_case identifiers", () => {
    const tokens = parseMarkdown("meu_nome_aqui");
    expect(tokens.every((t) => t.type === "text")).toBe(true);
  });
  it("still parses _italic_ words", () => {
    expect(parseMarkdown("isso é _ênfase_ ok")).toContainEqual({ type: "italic", content: "ênfase" });
  });
  it("does not treat spaced asterisks as italic", () => {
    expect(parseMarkdown("2 * 3 * 4").every((t) => t.type === "text")).toBe(true);
  });
});

describe("MarkdownText", () => {
  it("renders links as anchors without trailing punctuation", () => {
    render(<MarkdownText text="veja https://example.com/a." />);
    const a = screen.getByRole("link");
    expect(a.getAttribute("href")).toBe("https://example.com/a");
    expect(a.getAttribute("rel")).toContain("noopener");
  });
  it("reveals spoiler on click", () => {
    render(<MarkdownText text="||oculto||" />);
    const sp = screen.getByRole("button");
    expect(sp.className).toContain("text-transparent");
    fireEvent.click(sp);
    expect(sp.className).not.toContain("text-transparent");
  });
});

describe("formatSlowMode", () => {
  it("formats durations", () => {
    expect(formatSlowMode(0)).toBe("Desativado");
    expect(formatSlowMode(30)).toBe("30s");
    expect(formatSlowMode(300)).toBe("5min");
    expect(formatSlowMode(7200)).toBe("2h");
  });
});
