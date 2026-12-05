import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const workflowsDirectory = fileURLToPath(
  new URL("../../.github/workflows/", import.meta.url),
);

function findActionReferences(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(findActionReferences);
  if (value === null || typeof value !== "object") return [];

  return Object.entries(value).flatMap(([key, child]) => {
    const ownReference =
      key === "uses" && typeof child === "string" ? [child] : [];
    return [...ownReference, ...findActionReferences(child)];
  });
}

describe("GitHub Actions supply-chain controls", () => {
  it("pins every remote Action or reusable workflow to a full commit SHA", () => {
    const references = readdirSync(workflowsDirectory)
      .filter((file) => file.endsWith(".yml") || file.endsWith(".yaml"))
      .flatMap((file) => {
        const source = readFileSync(join(workflowsDirectory, file), "utf8");
        return findActionReferences(parse(source));
      })
      .filter((reference) => !reference.startsWith("./"));

    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) {
      expect(
        reference,
        `${reference} must be pinned to an immutable commit SHA`,
      ).toMatch(/^[^@]+@[0-9a-f]{40}$/i);
    }
  });
});
