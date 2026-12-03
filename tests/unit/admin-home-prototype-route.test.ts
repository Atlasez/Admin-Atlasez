import { describe, expect, it, vi } from "vitest";
import worker from "../../src/admin-worker";
import { createAdminTestEnvironment } from "../helpers/admin-test-environment";

describe("ADMIN Home prototype route", () => {
  it("limits the standalone prototype page to the primary admin", async () => {
    const { db, env, request } = createAdminTestEnvironment();
    const assets = vi.spyOn(env.ASSETS, "fetch");
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO report_admin_permissions(email,subject) VALUES (?,'mathematics')",
    ).run("developer-scope@example.test");
    db.prepare(
      "INSERT INTO atlasez_project_memberships(project_id,email,role,joined_at) VALUES ('atlas',?,'manager',?)",
    ).run("developer-scope@example.test", now);
    db.prepare(
      "INSERT INTO report_admin_permissions(email,subject) VALUES (?,'mathematics')",
    ).run("regular-staff@example.test");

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

    expect(staff.status).toBe(403);
    expect(projectManager.status).toBe(403);
    expect(primaryAdmin.status).toBe(200);
    expect(primaryAdmin.headers.get("cache-control")).toContain("no-store");
    expect(assets).toHaveBeenCalledTimes(1);
  });

  it("does not serve the prototype before authentication", async () => {
    const { env } = createAdminTestEnvironment();
    const assets = vi.spyOn(env.ASSETS, "fetch");
    const response = await worker.fetch(
      new Request("https://admin.atlasez.test/admin/home-prototype/"),
      env as never,
    );

    expect(response.status).toBe(401);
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
