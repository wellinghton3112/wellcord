// @vitest-environment node
import { describe, it, expect } from "vitest";
import { isPrivateIp, isPublicUrl } from "@/lib/net-guard";

describe("isPrivateIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"])(
    "blocks %s", (ip) => expect(isPrivateIp(ip)).toBe(true)
  );
  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111"])(
    "allows %s", (ip) => expect(isPrivateIp(ip)).toBe(false)
  );
  it("treats garbage as blocked", () => expect(isPrivateIp("not-an-ip")).toBe(true));
});

describe("isPublicUrl", () => {
  it("rejects localhost and private literals without DNS", async () => {
    expect(await isPublicUrl(new URL("http://localhost:3000/x"))).toBe(false);
    expect(await isPublicUrl(new URL("http://127.0.0.1/"))).toBe(false);
    expect(await isPublicUrl(new URL("http://169.254.169.254/latest/meta-data"))).toBe(false);
    expect(await isPublicUrl(new URL("http://[::1]/"))).toBe(false);
    expect(await isPublicUrl(new URL("http://foo.internal/"))).toBe(false);
  });
  it("rejects non-http protocols", async () => {
    expect(await isPublicUrl(new URL("file:///etc/passwd"))).toBe(false);
  });
  it("accepts public IP literals", async () => {
    expect(await isPublicUrl(new URL("https://1.1.1.1/"))).toBe(true);
  });
});
