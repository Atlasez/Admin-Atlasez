import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const script = fileURLToPath(
  new URL(
    "../../scripts/cloudflare-deployment-sync-branch.sh",
    import.meta.url,
  ),
);
const recordPath = "docs/deployments/cloudflare-latest.json";
let temporaryDirectory: string | undefined;

function command(binary: string, args: string[], cwd: string, env = {}) {
  const result = spawnSync(binary, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    throw new Error(
      `${binary} ${args.join(" ")} failed in ${cwd}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout.trim();
}

function git(directory: string, ...args: string[]) {
  return command("git", args, directory);
}

function commitFile(
  directory: string,
  file: string,
  contents: string,
  message: string,
) {
  const destination = join(directory, file);
  mkdirSync(resolve(destination, ".."), { recursive: true });
  writeFileSync(destination, contents);
  git(directory, "add", file);
  git(directory, "commit", "-m", message);
}

function initializeRepositories() {
  temporaryDirectory = mkdtempSync(join(tmpdir(), "cloudflare-sync-branch-"));
  const remote = join(temporaryDirectory, "origin.git");
  const seed = join(temporaryDirectory, "seed");
  const runner = join(temporaryDirectory, "runner");

  command("git", ["init", "--bare", remote], temporaryDirectory);
  command("git", ["clone", remote, seed], temporaryDirectory);
  git(seed, "config", "user.name", "Workflow test");
  git(seed, "config", "user.email", "workflow-test@example.invalid");
  git(seed, "switch", "--create", "main");
  commitFile(seed, recordPath, '{"state":"stable"}\n', "initial audit record");
  git(seed, "push", "--set-upstream", "origin", "main");

  git(seed, "switch", "--create", "ops/cloudflare-deployment-sync");
  for (let index = 0; index < 25; index += 1) {
    commitFile(
      seed,
      `legacy-sync-${index}.txt`,
      `${index}\n`,
      `legacy sync commit ${index}`,
    );
  }
  git(seed, "push", "--set-upstream", "origin", "HEAD");
  git(seed, "switch", "main");

  return { remote, runner, seed, temporaryDirectory };
}

function prepareRunner(runner: string, remote: string) {
  command(
    "git",
    ["clone", "--branch", "main", remote, runner],
    temporaryDirectory!,
  );
  git(runner, "config", "user.name", "Workflow test");
  git(runner, "config", "user.email", "workflow-test@example.invalid");
}

function runWorkflowScript(
  mode: "prepare" | "persist",
  directory: string,
  runId: string,
  syncBranch?: string,
  extraEnv: Record<string, string> = {},
) {
  const outputFile = join(temporaryDirectory!, `${mode}.output`);
  writeFileSync(outputFile, "");
  command("bash", [script, mode], directory, {
    GITHUB_OUTPUT: outputFile,
    GITHUB_RUN_ID: runId,
    ...(syncBranch ? { SYNC_BRANCH: syncBranch } : {}),
    ...extraEnv,
  });
  return readFileSync(outputFile, "utf8").trim();
}

function branchForRun(runId: string) {
  return `ops/cloudflare-deployment-sync-${runId}`;
}

function remoteSyncSha(remote: string, branch: string) {
  return command(
    "git",
    ["--git-dir", remote, "rev-parse", `refs/heads/${branch}`],
    temporaryDirectory!,
  );
}

afterEach(() => {
  if (temporaryDirectory)
    rmSync(temporaryDirectory, { recursive: true, force: true });
  temporaryDirectory = undefined;
});

describe("Cloudflare deployment sync branch workflow", () => {
  it("creates a one-commit branch from main without inheriting legacy sync history", () => {
    const { remote, runner, seed } = initializeRepositories();
    const mainSha = git(seed, "rev-parse", "main");
    const branch = branchForRun("12345");
    prepareRunner(runner, remote);
    const prepared = runWorkflowScript("prepare", runner, "12345");
    expect(prepared).toContain(`branch=${branch}`);
    expect(prepared).toContain("existing_branch=false");
    expect(git(runner, "branch", "--show-current")).toBe(branch);
    expect(readFileSync(join(runner, recordPath), "utf8")).toBe(
      '{"state":"stable"}\n',
    );
    writeFileSync(join(runner, recordPath), '{"state":"latest"}\n');
    expect(runWorkflowScript("persist", runner, "12345")).toContain(
      "updated=true",
    );

    const syncSha = remoteSyncSha(remote, branch);
    expect(syncSha).toBe(git(runner, "rev-parse", "HEAD"));
    expect(git(runner, "rev-parse", `${syncSha}^`)).toBe(mainSha);
    expect(git(runner, "rev-list", "--count", `${mainSha}..${syncSha}`)).toBe(
      "1",
    );
  });

  it("skips the branch push when the audit record is unchanged", () => {
    const { remote, runner } = initializeRepositories();
    prepareRunner(runner, remote);
    expect(runWorkflowScript("prepare", runner, "67890")).toContain(
      "existing_branch=false",
    );
    expect(runWorkflowScript("persist", runner, "67890")).toContain(
      "updated=false",
    );
    expect(
      spawnSync("git", [
        "--git-dir",
        remote,
        "show-ref",
        "--verify",
        `refs/heads/${branchForRun("67890")}`,
      ]).status,
    ).not.toBe(0);
  });

  it("refreshes a single open audit branch from current main and pushes the new snapshot", () => {
    const { remote, runner, seed } = initializeRepositories();
    const branch = branchForRun("open-pr");

    git(seed, "switch", "--create", branch);
    commitFile(seed, recordPath, '{"state":"old-snapshot"}\n', "old snapshot");
    git(seed, "push", "--set-upstream", "origin", "HEAD");
    const previousBranchSha = remoteSyncSha(remote, branch);

    git(seed, "switch", "main");
    commitFile(
      seed,
      recordPath,
      '{"state":"current-main"}\n',
      "main audit change",
    );
    git(seed, "push", "origin", "main");

    prepareRunner(runner, remote);
    git(runner, "config", "--local", "user.name", "");
    git(runner, "config", "--local", "user.email", "runner@ci.invalid");
    const emptyGlobalGitConfig = join(
      temporaryDirectory!,
      "empty-global-gitconfig",
    );
    writeFileSync(emptyGlobalGitConfig, "");
    const prepared = runWorkflowScript("prepare", runner, "99999", branch, {
      GIT_CONFIG_GLOBAL: emptyGlobalGitConfig,
      GIT_CONFIG_NOSYSTEM: "1",
    });
    expect(prepared).toContain(`branch=${branch}`);
    expect(prepared).toContain("existing_branch=true");
    expect(git(runner, "show", "-s", "--format=%an <%ae>", "HEAD")).toBe(
      "github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>",
    );
    expect(readFileSync(join(runner, recordPath), "utf8")).toBe(
      '{"state":"current-main"}\n',
    );

    writeFileSync(join(runner, recordPath), '{"state":"latest-snapshot"}\n');
    expect(runWorkflowScript("persist", runner, "99999", branch)).toContain(
      "updated=true",
    );

    const refreshedSha = remoteSyncSha(remote, branch);
    expect(refreshedSha).not.toBe(previousBranchSha);
    expect(git(runner, "rev-parse", "HEAD")).toBe(refreshedSha);
    expect(readFileSync(join(runner, recordPath), "utf8")).toBe(
      '{"state":"latest-snapshot"}\n',
    );
    expect(
      git(runner, "diff", "--name-only", "origin/main...HEAD").split("\n"),
    ).toEqual([recordPath]);
  }, 15_000);

  it("refuses to refresh an open branch that contains non-audit changes", () => {
    const { remote, runner, seed } = initializeRepositories();
    const branch = branchForRun("unsafe-pr");
    git(seed, "switch", "--create", branch);
    commitFile(seed, recordPath, '{"state":"snapshot"}\n', "snapshot");
    commitFile(seed, "unexpected.txt", "do not publish\n", "unrelated change");
    git(seed, "push", "--set-upstream", "origin", "HEAD");

    prepareRunner(runner, remote);
    const outputFile = join(temporaryDirectory!, "prepare-failure.output");
    writeFileSync(outputFile, "");
    const result = spawnSync("bash", [script, "prepare"], {
      cwd: runner,
      encoding: "utf8",
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputFile,
        GITHUB_RUN_ID: "unsafe-pr-run",
        SYNC_BRANCH: branch,
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("non-audit changes");
    expect(remoteSyncSha(remote, branch)).toBe(git(seed, "rev-parse", branch));
  });
});
