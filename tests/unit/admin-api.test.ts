import { describe, expect, it } from "vitest";
import { readAdminApiJson } from "../../src/lib/admin-api";

describe("admin API response reader", () => {
  it("returns typed JSON responses", async () => {
    const data = await readAdminApiJson<{ ok: boolean }>(
      Response.json({ ok: true }),
      "読み込めませんでした。",
    );
    expect(data).toEqual({ ok: true });
  });

  it("does not expose an HTML error response as a JSON parse exception", async () => {
    const response = new Response("<!DOCTYPE html><title>Error</title>", {
      status: 500,
      headers: { "content-type": "text/html" },
    });
    await expect(
      readAdminApiJson(response, "プロフィール情報を読み込めませんでした。"),
    ).rejects.toThrow("プロフィール情報を読み込めませんでした。（HTTP 500）");
  });

  it("recognizes Cloudflare Access by parsed hostname", async () => {
    const response = new Response("<html>Sign in</html>", {
      headers: { "content-type": "text/html" },
    });
    Object.defineProperty(response, "url", {
      value: "https://atlasez.cloudflareaccess.com/cdn-cgi/access/login",
    });

    await expect(
      readAdminApiJson(response, "読み込めませんでした。"),
    ).rejects.toThrow("認証が切れました。ページを再読み込みしてください。");
  });

  it("does not mistake a URL containing the Access hostname as an Access redirect", async () => {
    const response = new Response("<html>Not found</html>", {
      status: 404,
      headers: { "content-type": "text/html" },
    });
    Object.defineProperty(response, "url", {
      value: "https://cloudflareaccess.com.attacker.example/login",
    });

    await expect(
      readAdminApiJson(response, "読み込めませんでした。"),
    ).rejects.toThrow("読み込めませんでした。（HTTP 404）");
  });
});
