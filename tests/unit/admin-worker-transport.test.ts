import { describe, expect, it } from "vitest";
import worker from "../../src/admin-worker";

const env = {
  ADMIN_AUTH_MODE: "google-oauth",
  ADMIN_PRIMARY_EMAIL: "owner@example.test",
  REPORTS: { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
};

describe("ADMIN transport security", () => {
  it("redirects HTTP requests to the same HTTPS path and query without changing the method", async () => {
    const response = await worker.fetch(
      new Request("http://admin.atlasez.org/api/tasks?filter=mine", {
        method: "POST",
      }),
      env as never,
    );

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://admin.atlasez.org/api/tasks?filter=mine",
    );
  });

  it("uses the configured ADMIN origin for isolated staging hosts", async () => {
    const response = await worker.fetch(
      new Request("http://admin-staging.example.test/admin/tasks/"),
      {
        ...env,
        ADMIN_PUBLIC_ORIGIN: "https://admin-staging.example.test",
      } as never,
    );

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe(
      "https://admin-staging.example.test/admin/tasks/",
    );
  });

  it("adds security headers to HTTPS responses, including not-found responses", async () => {
    const response = await worker.fetch(
      new Request("https://admin.atlasez.org/not-found"),
      env as never,
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("strict-transport-security")).toBe(
      "max-age=31536000",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("permissions-policy")).toBe(
      "camera=(), geolocation=(), microphone=()",
    );
  });
});
