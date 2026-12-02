import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const verifier = resolve("scripts/verify-deployment-config.mjs");
const publicConfig = readFileSync("wrangler.jsonc", "utf8");
const adminConfig = readFileSync("wrangler.admin.jsonc", "utf8");
const collaborationConfig = readFileSync(
  "wrangler.editorial-collaboration.jsonc",
  "utf8",
);

function verify(
  admin: string,
  publicSite = publicConfig,
  collaborationWorker = collaborationConfig,
) {
  const directory = mkdtempSync(join(tmpdir(), "atlasez-deploy-config-"));
  try {
    writeFileSync(join(directory, "wrangler.admin.jsonc"), admin);
    writeFileSync(join(directory, "wrangler.jsonc"), publicSite);
    writeFileSync(
      join(directory, "wrangler.editorial-collaboration.jsonc"),
      collaborationWorker,
    );
    return spawnSync(process.execPath, [verifier], {
      cwd: directory,
      encoding: "utf8",
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("production Wrangler configurations", () => {
  it("accepts the checked-in JSONC, including comments and trailing commas", () => {
    expect(
      verify("// ADMIN production configuration\n" + adminConfig).status,
    ).toBe(0);
  });

  it.each([
    [
      "account_id",
      (source: string) =>
        source.replace(/"account_id": "[^"]+"/, '"account_id": "different"'),
    ],
    [
      "name",
      (source: string) =>
        source.replace(
          '"name": "atlasez-admin"',
          '// "name": "atlasez-admin"\n  "name": "different"',
        ),
    ],
    [
      "routes",
      (source: string) =>
        source.replace('"custom_domain": true', '"custom_domain": false'),
    ],
    [
      "d1_databases.REPORTS",
      (source: string) =>
        source.replace('"binding": "REPORTS"', '"binding": "OTHER"'),
    ],
    [
      "workers_dev",
      (source: string) =>
        source.replace('"workers_dev": false', '"workers_dev": true'),
    ],
    [
      "preview_urls",
      (source: string) =>
        source.replace('"preview_urls": false', '"preview_urls": true'),
    ],
    [
      "assets",
      (source: string) =>
        source.replace(
          '"run_worker_first": ["/*"]',
          '"run_worker_first": ["/api/*"]',
        ),
    ],
    [
      "vars.ADMIN_AUTH_MODE",
      (source: string) => source.replace('"google-oauth"', '"local"'),
    ],
    [
      "vars.ADMIN_APPLICATION_INTAKE_MODE",
      (source: string) =>
        source.replace(
          '"ADMIN_APPLICATION_INTAKE_MODE": "paused"',
          '"ADMIN_APPLICATION_INTAKE_MODE": "open"',
        ),
    ],
    [
      "vars.ADMIN_APPLICATION_INTAKE_GO",
      (source: string) =>
        source.replace(
          '"ADMIN_APPLICATION_INTAKE_GO": "false"',
          '"ADMIN_APPLICATION_INTAKE_GO": "true"',
        ),
    ],
    [
      "durable_objects.bindings",
      (source: string) =>
        source.replace(
          '"script_name": "atlasez-editorial-collaboration"',
          '"script_name": "different"',
        ),
    ],
  ] as const)("rejects a changed ADMIN %s", (field, change) => {
    const result = verify(change(adminConfig));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("wrangler.admin.jsonc: " + field);
  });

  it("rejects duplicate nested keys even when the last value is correct", () => {
    const result = verify(
      adminConfig.replace(
        '"custom_domain": true',
        '"custom_domain": false, "custom_domain": true',
      ),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("重複キー routes[0].custom_domain");
  });

  it("rejects a malformed document and a production environment override", () => {
    const invalid = verify(adminConfig + "[]");
    expect(invalid.status).toBe(1);
    expect(invalid.stderr).toContain("EndOfFileExpected");
    const overrideConfig = `{"env":{"other":{"name":"other"}},${adminConfig.slice(1)}`;
    const override = verify(overrideConfig);
    expect(override.status).toBe(1);
    expect(override.stderr).toContain("wrangler.admin.jsonc: env");
  });

  it("rejects extra routes even when both fixed routes match", () => {
    const result = verify(
      adminConfig,
      publicConfig.replace(
        '"routes": [',
        '"routes": [{"pattern":"elsewhere.example/*"},',
      ),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("wrangler.jsonc: routes");
  });

  it("rejects a changed collaboration Worker target or export", () => {
    const wrongWorker = verify(
      adminConfig,
      publicConfig,
      collaborationConfig.replace(
        '"name": "atlasez-editorial-collaboration"',
        '"name": "different-worker"',
      ),
    );
    expect(wrongWorker.status).toBe(1);
    expect(wrongWorker.stderr).toContain(
      "wrangler.editorial-collaboration.jsonc: name",
    );

    const wrongExport = verify(
      adminConfig,
      publicConfig,
      collaborationConfig.replace('"storage": "sqlite"', '"storage": "kv"'),
    );
    expect(wrongExport.status).toBe(1);
    expect(wrongExport.stderr).toContain(
      "wrangler.editorial-collaboration.jsonc: exports",
    );

    const wrongDatabase = verify(
      adminConfig,
      publicConfig,
      collaborationConfig.replace(
        '"database_id": "d5112a62-7ed6-49c8-b6a2-18ee2dbab678"',
        '"database_id": "00000000-0000-0000-0000-000000000000"',
      ),
    );
    expect(wrongDatabase.status).toBe(1);
    expect(wrongDatabase.stderr).toContain(
      "wrangler.editorial-collaboration.jsonc: d1_databases.REPORTS",
    );

    const unsafePreview = verify(
      adminConfig,
      publicConfig,
      collaborationConfig.replace(
        '"preview_urls": false',
        '"preview_urls": true',
      ),
    );
    expect(unsafePreview.status).toBe(1);
    expect(unsafePreview.stderr).toContain(
      "wrangler.editorial-collaboration.jsonc: preview_urls",
    );
  });
});
