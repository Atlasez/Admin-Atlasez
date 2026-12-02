import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

describe("repository security automation", () => {
  it("runs CodeQL for JavaScript and TypeScript with least required permissions", () => {
    const workflow = parse(
      readFileSync(".github/workflows/codeql.yml", "utf8"),
    ) as {
      permissions: Record<string, string>;
      on: { push: unknown; pull_request: unknown; schedule: unknown[] };
      jobs: {
        analyze: {
          permissions: Record<string, string>;
          steps: Array<{ uses?: string; with?: { languages?: string } }>;
        };
      };
    };

    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.jobs.analyze.permissions).toEqual({
      contents: "read",
      "security-events": "write",
    });
    expect(workflow.on.push).toBeDefined();
    expect(workflow.on.pull_request).toBeDefined();
    expect(workflow.on.schedule).toHaveLength(1);
    expect(
      workflow.jobs.analyze.steps.find(({ uses }) =>
        uses?.includes("codeql-action/init@"),
      )?.with?.languages,
    ).toBe("javascript-typescript");
    expect(
      workflow.jobs.analyze.steps
        .filter(({ uses }) => uses?.includes("codeql-action/"))
        .every(({ uses }) =>
          /^github\/codeql-action\/(init|autobuild|analyze)@[0-9a-f]{40}$/i.test(
            uses ?? "",
          ),
        ),
    ).toBe(true);
  });

  it("checks Dependabot updates for both npm projects and GitHub Actions", () => {
    const config = parse(readFileSync(".github/dependabot.yml", "utf8")) as {
      updates: Array<{
        "package-ecosystem": string;
        directory: string;
        schedule: { interval: string };
      }>;
    };
    expect(config.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          "package-ecosystem": "npm",
          directory: "/",
          schedule: expect.objectContaining({ interval: "weekly" }),
        }),
        expect.objectContaining({
          "package-ecosystem": "npm",
          directory: "/prototypes/xai",
          schedule: expect.objectContaining({ interval: "weekly" }),
        }),
        expect.objectContaining({
          "package-ecosystem": "github-actions",
          directory: "/",
          schedule: expect.objectContaining({ interval: "weekly" }),
        }),
      ]),
    );
  });

  it("audits vulnerabilities in both locked dependency trees in CI", () => {
    const ci = readFileSync(".github/workflows/ci.yml", "utf8");
    expect(ci).toContain("npm audit --audit-level=moderate");
    expect(ci).toContain(
      "npm audit --prefix prototypes/xai --audit-level=moderate",
    );
  });
});
