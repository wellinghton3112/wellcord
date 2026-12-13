import { describe, it, expect } from "vitest";
import { safeAttachmentUrl } from "@/lib/links";
import { imageFileError, MAX_IMAGE_MB } from "@/lib/upload";

describe("safeAttachmentUrl", () => {
  const host = "abc.supabase.co";
  it("aceita arquivo do storage", () => {
    const u = "https://abc.supabase.co/storage/v1/object/public/chat-files/ch/x.png";
    expect(safeAttachmentUrl(u, host)).toBe(u);
  });
  it("bloqueia javascript:, data: e http", () => {
    expect(safeAttachmentUrl("javascript:alert(1)", host)).toBeNull();
    expect(safeAttachmentUrl("JaVaScRiPt:alert(1)", null)).toBeNull();
    expect(safeAttachmentUrl("data:text/html,<script>1</script>", host)).toBeNull();
    expect(safeAttachmentUrl("http://abc.supabase.co/x", host)).toBeNull();
  });
  it("bloqueia outro host quando o storage é conhecido", () => {
    expect(safeAttachmentUrl("https://evil.example/x.png", host)).toBeNull();
    expect(safeAttachmentUrl("https://evil.example/x.png", null)).toBe("https://evil.example/x.png");
  });
  it("vazio/inválido", () => {
    expect(safeAttachmentUrl(null, host)).toBeNull();
    expect(safeAttachmentUrl("não é url", host)).toBeNull();
  });
});

describe("imageFileError", () => {
  it("aceita png pequeno", () => expect(imageFileError({ type: "image/png", size: 1000 })).toBeNull());
  it("recusa svg e html", () => {
    expect(imageFileError({ type: "image/svg+xml", size: 10 })).toMatch(/Formato/);
    expect(imageFileError({ type: "text/html", size: 10 })).toMatch(/Formato/);
  });
  it("recusa grande", () => expect(imageFileError({ type: "image/jpeg", size: (MAX_IMAGE_MB + 1) * 1024 * 1024 })).toMatch(/maior/));
});
