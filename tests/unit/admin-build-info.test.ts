import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const writer = new URL("../../scripts/write-build-info.mjs", import.meta.url);
const tempDirs: string[] = [];

function createRepository() {
  const directory = mkdtempSync(join(tmpdir(), "atlasez-build-info-"));
  tempDirs.push(directory);
  execFileSync("git", ["init", "-b", "main"], { cwd: directory });
  execFileSync("git", ["config", "user.name", "Build info test"], {
    cwd: directory,
  });
  execFileSync("git", ["config", "user.email", "build-info@example.invalid"], {
    cwd: directory,
  });
  writeFileSync(join(directory, "tracked.txt"), "build metadata test\n");
  execFileSync("git", ["add", "tracked.txt"], { cwd: directory });
  execFileSync("git", ["commit", "-m", "build metadata test"], {
    cwd: directory,
  });
  return directory;
}

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("ADMIN build metadata", () => {
  it("uses the current canonical repository and checked-out branch as defaults", () => {
    const directory = createRepository();
    const env: Record<string, string | undefined> = {
      ...process.env,
      ATLASEZ_BUILD_TARGET: "admin",
    };
    for (const key of [
      "GITHUB_REPOSITORY",
      "CF_COMMIT_SHA",
      "CF_PAGES_COMMIT_SHA",
      "GITHUB_SHA",
      "GITHUB_REF_NAME",
      "CF_BRANCH",
      "CF_PAGES_BRANCH",
    ]) {
      delete env[key];
    }

    const result = spawnSync(process.execPath, [writer.pathname], {
      cwd: directory,
      encoding: "utf8",
      env,
    });

    expect(result.status, result.stderr).toBe(0);
    const expectedCommit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: directory,
      encoding: "utf8",
    }).trim();
    const info = JSON.parse(
      readFileSync(join(directory, "public", "build-info.json"), "utf8"),
    );
    expect(info).toMatchObject({
      repository: "Atlasez/Admin-Atlasez",
      commit: expectedCommit,
      ref: "main",
      target: "admin",
    });
  });
});
