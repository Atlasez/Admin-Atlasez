import { describe, expect, it, vi } from "vitest";
import worker from "../../src/admin-worker";
import { createAdminTestEnvironment } from "../helpers/admin-test-environment";

describe("ADMIN Home prototype route", () => {
  it("serves the standalone prototype to any authenticated account", async () => {
    const { env, request } = createAdminTestEnvironment();
    const assets = vi.spyOn(env.ASSETS, "fetch");

    const staff = await request(
      "/admin/home-prototype/",
      "regular-staff@example.test",
    );
    const projectManager = await request(
      "/admin/home-prototype/",
      "developer-scope@example.test",
    );
    const primaryAdmin = await request(
      "/admin/home-prototype/",
      "global@atlasez.test",
    );
    const unprivileged = await request(
      "/admin/home-prototype/",
      "unprivileged@example.test",
    );

    expect(staff.status).toBe(200);
    expect(projectManager.status).toBe(200);
    expect(primaryAdmin.status).toBe(200);
    expect(primaryAdmin.headers.get("cache-control")).toContain("no-store");
    expect(unprivileged.status).toBe(200);
    expect(assets).toHaveBeenCalledTimes(4);
  });

  it("redirects unauthenticated visitors to Google login without serving the prototype", async () => {
    const { env } = createAdminTestEnvironment();
    const assets = vi.spyOn(env.ASSETS, "fetch");
    const response = await worker.fetch(
      new Request("https://admin.atlasez.test/admin/home-prototype/"),
      env as never,
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/auth/google/login?returnTo=%2Fadmin%2Fhome-prototype%2F",
    );
    expect(assets).not.toHaveBeenCalled();
  });

  it("does not match adjacent routes or allow writes", async () => {
    const fetch = vi.fn(async () => new Response("prototype fixture"));
    const env = { ASSETS: { fetch } };
    const adjacent = await worker.fetch(
      new Request("https://admin.atlasez.test/admin/home-prototype-private/"),
      env as never,
    );
    const authenticatedEnvironment = createAdminTestEnvironment();
    const authenticatedAssets = vi.spyOn(
      authenticatedEnvironment.env.ASSETS,
      "fetch",
    );
    const write = await authenticatedEnvironment.request(
      "/admin/home-prototype/",
      "global@atlasez.test",
      undefined,
      undefined,
      "POST",
    );

    expect(adjacent.status).toBe(404);
    expect(write.status).toBe(405);
    expect(write.headers.get("allow")).toBe("GET, HEAD");
    expect(fetch).not.toHaveBeenCalled();
    expect(authenticatedAssets).not.toHaveBeenCalled();
  });
});
