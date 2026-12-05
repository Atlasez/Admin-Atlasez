import { describe, expect, it, vi } from "vitest";
import prettier from "prettier";
import worker, {
  dispatchScheduledEditorialPublications,
  editorialOutlineAutoSlug,
  mergeEditorialTaxonomyYaml,
  recoverStaleScheduledEditorialPublicationClaims,
  scheduledPublicationEpoch,
} from "../../src/admin-worker";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

class EmptyStatement {
  constructor(protected readonly query: string) {}

  bind(...values: unknown[]) {
    const placeholders = (this.query.match(/\?/g) ?? []).length;
    if (placeholders !== values.length)
      throw new Error(
        `Wrong number of parameter bindings: expected ${placeholders}, received ${values.length}`,
      );
    return this;
  }

  async all<T>() {
    return { results: [] as T[] };
  }

  async first<T>() {
    return null as T | null;
  }

  async run() {
    return {};
  }
}

const emptyEnv = {
  ADMIN_AUTH_MODE: "local",
  ADMIN_LOCAL_EMAIL: "local-editor@atlasez.test",
  REPORTS: {
    prepare: (query: string) => new EmptyStatement(query),
    batch: async () => [],
  },
  ASSETS: {
    fetch: async () => new Response("Not found", { status: 404 }),
  },
};

const publicationVersionId = "d3aa94a0-fd78-4d4a-bf88-7284c5cebf57";
const publicationRevision = (values: Record<string, unknown> = {}) => {
  const document = {
    id: "22222222-2222-4222-8222-222222222222",
    source_article_id: null,
    subject: "mathematics",
    category: "overview",
    locale: "ja",
    slug: "test-article",
    title: "テスト記事",
    summary: "テスト用の要約",
    concept_id: "mathematics.overview.test",
    concept_name: null,
    concept_name_en: null,
    concept_is_new: 0,
    body: "本文です。",
    writing_memo: "",
    latex_engine: "katex",
    status: "approved",
    updated_by: "local-editor@atlasez.test",
    updated_at: "2026-08-30T00:00:00.000Z",
    locked_ranges: "[]",
    article_references: "[]",
    ...values,
  };
  return {
    title: String(document.title),
    summary: String(document.summary),
    body: String(document.body),
    status: String(document.status),
    saved_by: String(document.updated_by),
    saved_at: String(document.updated_at),
    document_updated_at: String(document.updated_at),
    snapshot_json: JSON.stringify(document),
  };
};

const publicationSnapshotHash = async (snapshot: Record<string, unknown>) => {
  const canonical = JSON.stringify([
    snapshot.id,
    snapshot.updated_at,
    snapshot.subject,
    snapshot.category,
    snapshot.locale,
    snapshot.slug,
    snapshot.title,
    snapshot.summary,
    snapshot.concept_id,
    snapshot.body,
    snapshot.latex_engine,
    snapshot.status,
    snapshot.article_references,
  ]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

const githubWebhookSignature = async (secret: string, body: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );
  return `sha256=${[...digest]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")}`;
};

describe("admin worker editor APIs", () => {
  it("derives stable outline slugs from article titles", () => {
    expect(
      editorialOutlineAutoSlug("Concentration Inequalities", "fallback"),
    ).toBe("outline-concentration-inequalities");
    expect(editorialOutlineAutoSlug("集中不等式", "fallback")).toMatch(
      /^outline-[a-z0-9-]+$/,
    );
  });

  it("merges a dynamic subject and category into the learning-site catalog", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  name: { ja: 数学, en: Mathematics }",
      "  status: published",
      "  order: 1",
      "  group: natural",
      "  genre: mathematics-information",
      "  description: { ja: 数学, en: Mathematics }",
      "  categories:",
      "    - id: group-theory",
      "      slug: group-theory",
      "      name: { ja: 群論, en: Group Theory }",
      "      order: 1",
      "      entryConceptIds: []",
      "      relatedCategoryIds: []",
      "- id: physics",
      "  slug: physics",
      "  name: { ja: 物理, en: Physics }",
      "  status: published",
    ].join("\n");
    const rows = [
      {
        kind: "subject" as const,
        subject_slug: "",
        slug: "informatics",
        name: "情報",
        description: "情報科学を体系的に学ぶ",
        sort_order: 20,
      },
      {
        kind: "category" as const,
        subject_slug: "informatics",
        slug: "machine-learning",
        name: "機械学習",
        description: "",
        sort_order: 0,
      },
    ];
    const merged = mergeEditorialTaxonomyYaml(yaml, rows, "informatics");
    expect(merged).toContain("- id: informatics");
    expect(merged).toContain(
      'name:\n        ja: "機械学習"\n        en: "機械学習"',
    );
    expect(merged).toContain("entryConceptIds: []");
    expect(merged.indexOf("- id: informatics")).toBeGreaterThan(
      merged.indexOf("- id: physics"),
    );
  });

  it("keeps generated taxonomy YAML compatible with the public formatter", async () => {
    const filepath = fileURLToPath(
      new URL("../../src/content/subjects/subjects.yaml", import.meta.url),
    );
    const yaml = await readFile(filepath, "utf8");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "subject",
          subject_slug: "",
          slug: "informatics",
          name: "情報",
          description: "情報科学とプログラミングの基礎。",
          sort_order: 160,
          status: "active",
          created_by: "system",
          publication_status: "published",
        },
        {
          kind: "category",
          subject_slug: "informatics",
          slug: "category-l0f-kog-i1y-p8y",
          name: "機械学習",
          description: "",
          sort_order: 0,
          entry_concept_ids: [
            "informatics.category-l0f-kog-i1y-p8y.concentration-inequalities",
          ],
          outline_entries: [
            {
              id: "b67be709-40cb-40b2-8df8-381d1b356bc8",
              parent_id: null,
              slug: "concentration-inequalities",
              title: "集中不等式",
              summary: "確率論と機械学習で用いる集中不等式の基礎",
              concept_id:
                "informatics.category-l0f-kog-i1y-p8y.concentration-inequalities",
              sort_order: 0,
            },
          ],
        },
      ],
      "informatics",
      "category-l0f-kog-i1y-p8y",
    );
    const options = await prettier.resolveConfig(filepath);
    await expect(
      prettier.check(merged, { ...options, filepath }),
    ).resolves.toBe(true);

    const newSubject = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "subject",
          subject_slug: "readiness-fixture",
          slug: "readiness-fixture",
          name: "運用準備用の長い分野名と英語表示名 αβγ مرحبا",
          description:
            "管理画面で新しく作成され、公開サイトへ追加される分野の長い説明文です。",
          sort_order: 161,
          status: "active",
          created_by: "system",
          publication_status: "published",
        },
        {
          kind: "category",
          subject_slug: "readiness-fixture",
          slug: "long-category-name",
          name: "長いカテゴリ名を持つ運用準備用のカテゴリ",
          description: "",
          sort_order: 0,
          entry_concept_ids: [
            "readiness-fixture.long-category-name.long-concept-identifier",
          ],
        },
      ],
      "readiness-fixture",
    );
    await expect(
      prettier.check(newSubject, { ...options, filepath }),
    ).resolves.toBe(true);
  });

  it("adds a dynamic category to an existing learning-site subject only once", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  name: { ja: 数学, en: Mathematics }",
      "  categories:",
      "    - id: group-theory",
      "      slug: group-theory",
    ].join("\n");
    const row = {
      kind: "category" as const,
      subject_slug: "mathematics",
      slug: "machine-learning",
      name: "機械学習",
      description: "",
      sort_order: 9,
    };
    const once = mergeEditorialTaxonomyYaml(yaml, [row], "mathematics");
    const twice = mergeEditorialTaxonomyYaml(once, [row], "mathematics");
    expect(twice).toBe(once);
    expect((twice.match(/id: machine-learning/g) ?? []).length).toBe(1);
  });

  it("updates subject and existing category labels and order from the admin catalog", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  name: { ja: 数学, en: Mathematics }",
      "  status: published",
      "  order: 0",
      "  categories:",
      "    - id: machine-learning",
      "      slug: machine-learning",
      "      name: { ja: 古い名前, en: 古い名前 }",
      "      order: 0",
      "      entryConceptIds: []",
      "      relatedCategoryIds: []",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "subject",
          subject_slug: "",
          slug: "mathematics",
          name: "数学",
          description: "",
          sort_order: 20,
        },
        {
          kind: "category",
          subject_slug: "mathematics",
          slug: "machine-learning",
          name: "機械学習",
          description: "",
          sort_order: 30,
          entry_concept_ids: ["math.machine-learning.concentration-inequality"],
        },
      ],
      "mathematics",
    );
    expect(merged).toContain("  order: 20");
    expect(merged).toContain(
      'name:\n        ja: "機械学習"\n        en: "機械学習"',
    );
    expect(merged).toContain("      order: 30");
    expect(merged).toContain(
      'entryConceptIds:\n        - "math.machine-learning.concentration-inequality"',
    );
  });

  it("replaces formatter-wrapped category fields without leaving old values", async () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  categories:",
      "    - id: machine-learning",
      "      slug: machine-learning",
      "      name:",
      "        {",
      '          ja: "古い長いカテゴリ名です",',
      '          en: "Old long category name",',
      "        }",
      "      order: 1",
      "      entryConceptIds:",
      '        ["math.machine-learning.old-concept-identifier"]',
      "      relatedCategoryIds: []",
      "- id: physics",
      "  slug: physics",
      "",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "category",
          subject_slug: "mathematics",
          slug: "machine-learning",
          name: "機械学習",
          description: "",
          sort_order: 2,
          entry_concept_ids: ["math.machine-learning.new-concept-identifier"],
        },
      ],
      "mathematics",
    );

    expect(merged).toContain(
      'name:\n        ja: "機械学習"\n        en: "機械学習"',
    );
    expect(merged).toContain(
      'entryConceptIds:\n        - "math.machine-learning.new-concept-identifier"',
    );
    expect(merged).not.toContain("古い長いカテゴリ名です");
    expect(merged).not.toContain("old-concept-identifier");
    const filepath = fileURLToPath(
      new URL("../../src/content/subjects/subjects.yaml", import.meta.url),
    );
    const options = await prettier.resolveConfig(filepath);
    await expect(
      prettier.check(merged, { ...options, filepath }),
    ).resolves.toBe(true);
  });

  it("preserves a legacy category entry list when no admin outline exists", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  name: { ja: 数学, en: Mathematics }",
      "  categories:",
      "    - id: group-theory",
      "      slug: group-theory",
      "      name: { ja: 群論, en: Group Theory }",
      "      order: 1",
      "      entryConceptIds: [math.group-theory.group-definition]",
      "      relatedCategoryIds: []",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "category",
          subject_slug: "mathematics",
          slug: "group-theory",
          name: "群論",
          description: "",
          sort_order: 1,
        },
      ],
      "mathematics",
    );
    expect(merged).toContain(
      "entryConceptIds: [math.group-theory.group-definition]",
    );
  });

  it("does not publish a preparing subject to the learning-site catalog", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  name: { ja: 数学, en: Mathematics }",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "subject",
          subject_slug: "",
          slug: "informatics",
          name: "情報",
          description: "",
          sort_order: 20,
          created_by: "alice@example.com",
          publication_status: "preparing",
        },
      ],
      "informatics",
    );
    expect(merged).toBe(yaml);
  });

  it("removes a managed category after it is archived or returned to preparing", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  categories:",
      "    - id: machine-learning",
      "      slug: machine-learning",
      "      name: { ja: 機械学習, en: 機械学習 }",
      "      order: 1",
      "      relatedCategoryIds: []",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "category",
          subject_slug: "mathematics",
          slug: "machine-learning",
          name: "機械学習",
          description: "",
          sort_order: 1,
          status: "active",
          created_by: "alice@example.com",
          publication_status: "preparing",
        },
      ],
      "mathematics",
    );
    expect(merged).not.toContain("machine-learning");
  });

  it("includes the article category on its publication branch even while taxonomy approval is pending", () => {
    const yaml = [
      "- id: informatics",
      "  slug: informatics",
      "  name: { ja: 情報, en: Information }",
      "  status: published",
      "  categories:",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "category",
          subject_slug: "informatics",
          slug: "machine-learning",
          name: "機械学習",
          description: "",
          sort_order: 0,
          status: "active",
          created_by: "alice@example.com",
          publication_status: "preparing",
        },
      ],
      "informatics",
      "machine-learning",
    );
    expect(merged).toContain("- id: machine-learning");
  });

  it("replaces a managed category outline without touching related categories", () => {
    const yaml = [
      "- id: mathematics",
      "  slug: mathematics",
      "  categories:",
      "    - id: machine-learning",
      "      slug: machine-learning",
      "      name: { ja: 機械学習, en: 機械学習 }",
      "      order: 1",
      "      entryConceptIds: []",
      "      outline:",
      "        - id: old",
      "          slug: old",
      "          title: 旧項目",
      "          summary: 旧概要",
      "          conceptId: math.machine-learning.old",
      "          order: 0",
      "      relatedCategoryIds: [group-theory]",
    ].join("\n");
    const merged = mergeEditorialTaxonomyYaml(
      yaml,
      [
        {
          kind: "category",
          subject_slug: "mathematics",
          slug: "machine-learning",
          name: "機械学習",
          description: "",
          sort_order: 1,
          outline_entries: [
            {
              id: "new",
              parent_id: null,
              slug: "new",
              title: "新項目",
              summary: "新概要",
              concept_id: "math.machine-learning.new",
              sort_order: 0,
            },
          ],
        },
      ],
      "mathematics",
    );
    expect(merged).toContain('id: "new"');
    expect(merged).not.toContain("id: old");
    expect(merged).toContain("relatedCategoryIds: [group-theory]");
  });

  it("returns the numeric pending approval count in the portal overview", async () => {
    const portalEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("editorial_member_profile_change_requests"))
              return { count: 2 } as T;
            if (query.includes("editorial_project_profile_change_requests"))
              return { count: 1 } as T;
            return null;
          };
          return statement;
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/portal"),
      portalEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      pendingApprovals: 3,
    });
  });

  it("returns publication runs ordered by operator attention with scoped metadata", async () => {
    const queries: string[] = [];
    const run = {
      id: "run-1",
      document_id: "document-1",
      action: "publish",
      state: "failed",
      attempt: 2,
      title: "テスト記事",
      subject: "mathematics",
      category: "group-theory",
      slug: "cyclic-groups",
      document_status: "draft",
      published_at: null,
      updated_at: "2026-09-12T00:00:00.000Z",
      failure_kind: "github_api",
      failure_step: "checks",
      failure_file: null,
      failure_line: null,
      failure_suggestion: "CIログを確認して再試行してください。",
      check_url: "https://github.com/example/checks/1",
      diagnostic_url: "https://admin.example.test/diagnostics/1",
      pull_request_url: "https://github.com/example/pull/1",
    };
    const publicationEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("GROUP BY r.state"))
              return { results: [{ state: "failed", count: 1 }] } as {
                results: T[];
              };
            return { results: [run] } as { results: T[] };
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/publication-runs?limit=10",
      ),
      publicationEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      runs: [run],
      counts: { failed: 1 },
      scope: { isManager: true },
    });
    expect(queries.some((query) => query.includes("ORDER BY CASE"))).toBe(true);
    expect(queries.every((query) => !query.includes("LIMIT 100"))).toBe(true);
  });

  it("creates user-defined taxonomy entries without requiring an internal slug", async () => {
    const subjectResponse = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "subject",
          name: "データサイエンス",
          description: "情報分野",
        }),
      }),
      emptyEnv as never,
    );

    expect(subjectResponse.status).toBe(201);
    const subject = (await subjectResponse.json()) as {
      kind: string;
      slug: string;
      name: string;
    };
    expect(subject).toMatchObject({
      kind: "subject",
      name: "データサイエンス",
    });
    expect(subject.slug).toMatch(/^subject-[a-z0-9-]+$/);

    const taxonomyEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() =>
            query.includes("kind='subject'") ? ({ id: "subject" } as T) : null;
          return statement;
        },
      },
    };
    const categoryResponse = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          kind: "category",
          subject: subject.slug,
          name: "機械学習",
        }),
      }),
      taxonomyEnv as never,
    );

    expect(categoryResponse.status).toBe(201);
    const category = (await categoryResponse.json()) as {
      kind: string;
      subject: string;
      slug: string;
      name: string;
    };
    expect(category).toMatchObject({
      kind: "category",
      subject: subject.slug,
      name: "機械学習",
    });
    expect(category.slug).toMatch(/^category-[a-z0-9-]+$/);
  });

  it("treats an existing static subject as an idempotent create", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({ kind: "subject", name: "情報" }),
      }),
      emptyEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      existing: true,
      slug: "informatics",
      name: "情報",
    });
  });

  it("migrates draft references when a dynamic subject slug changes", async () => {
    const taxonomyId = "00000000-0000-0000-0000-000000000021";
    const queries: string[] = [];
    const batches: unknown[][] = [];
    const renameEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("SELECT subject FROM report_admin_permissions"))
              return { subject: "*" } as T;
            if (
              query.includes(
                "SELECT id,kind,subject_slug,slug,name,description",
              )
            )
              return {
                id: taxonomyId,
                project_id: "atlas",
                kind: "subject",
                subject_slug: "",
                slug: "subject-data-science",
                name: "データサイエンス",
                description: "",
                sort_order: 0,
                status: "active",
              } as T;
            if (query.includes("COUNT(*) AS count")) return { count: 0 } as T;
            return null;
          };
          statement.all = async <T>() => {
            if (query.includes("SELECT path,locale,subject,category,slug"))
              return {
                results: [
                  {
                    path: "src/content/articles/jpn/subject-data-science/ml/concentration.md",
                    locale: "ja",
                    subject: "subject-data-science",
                    category: "ml",
                    slug: "concentration",
                  },
                ],
              } as { results: T[] };
            return { results: [] as T[] };
          };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements);
          return [];
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: taxonomyId,
          action: "update",
          slug: "subject-data-science-v2",
          name: "データサイエンス",
          description: "更新済み",
          sortOrder: 10,
        }),
      }),
      renameEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      slug: "subject-data-science-v2",
      referencesMigrated: true,
    });
    expect(batches).toHaveLength(1);
    const statements = batches[0] as Array<{ query?: string }>;
    expect(
      statements.some((statement) =>
        statement.query?.includes("UPDATE editorial_documents SET subject=?"),
      ),
    ).toBe(true);
    expect(
      statements.some((statement) =>
        statement.query?.includes(
          "UPDATE editorial_article_catalog SET path=?",
        ),
      ),
    ).toBe(true);
    expect(
      queries.some((query) => query.includes("public_status='published'")),
    ).toBe(true);
  });

  it("blocks a dynamic taxonomy slug change while a published article uses it", async () => {
    const taxonomyId = "00000000-0000-0000-0000-000000000022";
    const batches: unknown[][] = [];
    const conflictEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("SELECT subject FROM report_admin_permissions"))
              return { subject: "*" } as T;
            if (
              query.includes(
                "SELECT id,kind,subject_slug,slug,name,description",
              )
            )
              return {
                id: taxonomyId,
                project_id: "atlas",
                kind: "subject",
                subject_slug: "",
                slug: "subject-data-science",
                name: "データサイエンス",
                description: "",
                sort_order: 0,
                status: "active",
              } as T;
            if (
              query.includes("editorial_documents") &&
              query.includes("COUNT(*) AS count")
            )
              return { count: 1 } as T;
            if (query.includes("COUNT(*) AS count")) return { count: 0 } as T;
            return null;
          };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements);
          return [];
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: taxonomyId,
          action: "update",
          slug: "subject-data-science-v2",
          name: "データサイエンス",
        }),
      }),
      conflictEnv as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "TAXONOMY_ID_IN_USE",
    });
    expect(batches).toHaveLength(0);
  });

  it("reorders taxonomy entries in a single subject/category group", async () => {
    const firstId = "00000000-0000-0000-0000-000000000011";
    const secondId = "00000000-0000-0000-0000-000000000012";
    const batches: unknown[][] = [];
    const reorderEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("kind,subject_slug,status"))
              return {
                results: [
                  {
                    id: firstId,
                    kind: "category",
                    subject_slug: "informatics",
                    status: "active",
                  },
                  {
                    id: secondId,
                    kind: "category",
                    subject_slug: "informatics",
                    status: "active",
                  },
                ],
              } as { results: T[] };
            return { results: [] as T[] };
          };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements);
          return [];
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/taxonomy", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "reorder",
          items: [
            { id: secondId, sortOrder: 0 },
            { id: firstId, sortOrder: 10 },
          ],
        }),
      }),
      reorderEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      updated: 2,
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });

  it("reorders outline entries only inside the caller's permitted subjects", async () => {
    const outlineId = "00000000-0000-0000-0000-000000000001";
    const queries: string[] = [];
    const batches: unknown[][] = [];
    const outlineEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.all = async <T>() =>
            ({
              results: [
                {
                  id: outlineId,
                  subject_slug: "mathematics",
                  title: "群の定義",
                },
              ],
            }) as { results: T[] };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements);
          return [];
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/outline", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "reorder",
          items: [{ id: outlineId, sortOrder: 20 }],
        }),
      }),
      outlineEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      updated: 1,
    });
    expect(queries.some((query) => query.includes("id IN (?)"))).toBe(true);
    expect(batches).toHaveLength(1);
  });

  it("rejects outline reorder requests that would create a parent cycle", async () => {
    const firstId = "00000000-0000-0000-0000-000000000011";
    const secondId = "00000000-0000-0000-0000-000000000012";
    const outlineEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("id,subject_slug,category_slug,title")) {
              return {
                results: [
                  {
                    id: firstId,
                    subject_slug: "mathematics",
                    category_slug: "group-theory",
                    title: "親",
                  },
                  {
                    id: secondId,
                    subject_slug: "mathematics",
                    category_slug: "group-theory",
                    title: "子",
                  },
                ],
              } as { results: T[] };
            }
            if (query.includes("SELECT id,parent_id")) {
              return {
                results: [
                  { id: firstId, parent_id: null },
                  { id: secondId, parent_id: firstId },
                ],
              } as { results: T[] };
            }
            return { results: [] as T[] };
          };
          return statement;
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/outline", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          action: "reorder",
          items: [
            { id: firstId, sortOrder: 10, parentId: secondId },
            { id: secondId, sortOrder: 20, parentId: firstId },
          ],
        }),
      }),
      outlineEnv as never,
    );

    const payload = await response.json();
    expect(response.status).toBe(400);
    expect(payload).toMatchObject({ error: "階層が循環しています。" });
  });

  it("supports cursor pagination for large outline lists", async () => {
    const queries: string[] = [];
    const outlineRows = [
      {
        id: "00000000-0000-0000-0000-000000000041",
        project_id: "atlas",
        subject_slug: "informatics",
        category_slug: "machine-learning",
        parent_id: null,
        document_id: null,
        slug: "first",
        title: "最初の項目",
        summary: "",
        concept_id: "",
        sort_order: 10,
        status: "active",
        created_by: "local-editor@atlasez.test",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "00000000-0000-0000-0000-000000000042",
        project_id: "atlas",
        subject_slug: "informatics",
        category_slug: "machine-learning",
        parent_id: null,
        document_id: null,
        slug: "second",
        title: "次の項目",
        summary: "",
        concept_id: "",
        sort_order: 20,
        status: "active",
        created_by: "local-editor@atlasez.test",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const outlineEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("SELECT subject FROM report_admin_permissions"))
              return { subject: "*" } as T;
            return null as T | null;
          };
          statement.all = async <T>() => {
            if (query.includes("FROM editorial_outline_entries"))
              return { results: outlineRows as T[] } as { results: T[] };
            return { results: [] as T[] };
          };
          return statement;
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/outline?project=atlas&limit=1",
      ),
      outlineEnv as never,
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      entries: unknown[];
      pagination: {
        limit: number;
        hasMore: boolean;
        nextCursor?: string | null;
      };
    };
    expect(payload).toMatchObject({
      entries: [expect.objectContaining({ id: outlineRows[0].id })],
      pagination: { limit: 1, hasMore: true },
    });
    expect(payload.pagination.nextCursor).toContain(
      "informatics|machine-learning|10|",
    );
    expect(
      queries.some((query) =>
        query.includes(
          "ORDER BY subject_slug,category_slug,sort_order,title,id LIMIT ?",
        ),
      ),
    ).toBe(true);
  });

  it("applies the caller's subject scope before outline pagination", async () => {
    const queries: string[] = [];
    const visibleRow = {
      id: "00000000-0000-0000-0000-000000000051",
      project_id: "atlas",
      subject_slug: "mathematics",
      category_slug: "group-theory",
      parent_id: null,
      document_id: null,
      slug: "groups",
      title: "群論",
      summary: "",
      concept_id: "",
      sort_order: 10,
      status: "active",
      created_by: "editor@example.com",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    const scopedEnv = {
      ...emptyEnv,
      ADMIN_AUTH_MODE: "cloudflare-access",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("SELECT subject FROM report_admin_permissions"))
              return { results: [{ subject: "mathematics" }] as T[] };
            if (query.includes("FROM editorial_workflow_roles"))
              return { results: [] as T[] };
            if (query.includes("FROM editorial_outline_entries"))
              return { results: [visibleRow] as T[] };
            return { results: [] as T[] };
          };
          return statement;
        },
      },
    };
    const response = await worker.fetch(
      new Request("https://admin.example/api/admin/editor/outline?limit=1", {
        headers: { "Cf-Access-Authenticated-User-Email": "editor@example.com" },
      }),
      scopedEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      entries: [expect.objectContaining({ subject_slug: "mathematics" })],
      pagination: { limit: 1, hasMore: false, nextCursor: null },
    });
    const outlineQuery = queries.find((query) =>
      query.includes("FROM editorial_outline_entries WHERE project_id='atlas'"),
    );
    expect(outlineQuery).toContain("subject_slug IN (?)");
  });

  it("keeps a linked draft article in sync when an outline identity changes", async () => {
    const outlineId = "00000000-0000-0000-0000-000000000021";
    const documentId = "00000000-0000-0000-0000-000000000022";
    const batches: unknown[][] = [];
    const outlineEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("FROM editorial_outline_entries WHERE id=?"))
              return {
                id: outlineId,
                project_id: "atlas",
                subject_slug: "mathematics",
                category_slug: "group-theory",
                parent_id: null,
                document_id: documentId,
                slug: "old-slug",
                title: "旧タイトル",
                summary: "旧要約",
                concept_id: "old-concept",
                sort_order: 10,
                status: "active",
                created_by: "local-editor@atlasez.test",
                created_at: "2026-01-01T00:00:00.000Z",
                updated_at: "2026-01-01T00:00:00.000Z",
              } as T;
            if (query.includes("FROM editorial_documents WHERE id=?"))
              return {
                id: documentId,
                subject: "mathematics",
                category: "group-theory",
                slug: "old-slug",
                title: "旧タイトル",
                summary: "旧要約",
                concept_id: "old-concept",
                updated_at: "2026-01-01T00:00:00.000Z",
                published_at: null,
                publication_action: null,
                publication_review_stage: null,
              } as T;
            return null as T | null;
          };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements);
          return statements.map(() => ({ meta: { changes: 1 } }));
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/outline", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: outlineId,
          action: "update",
          subject: "mathematics",
          category: "group-theory",
          slug: "new-slug",
          title: "新タイトル",
          summary: "新要約",
          conceptId: "new-concept",
          sortOrder: 20,
        }),
      }),
      outlineEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      linkedDocumentUpdated: true,
      slug: "new-slug",
    });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });

  it("does not let an outline edit silently change a published article URL", async () => {
    const outlineId = "00000000-0000-0000-0000-000000000031";
    const outlineEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("FROM editorial_outline_entries WHERE id=?"))
              return {
                id: outlineId,
                project_id: "atlas",
                subject_slug: "mathematics",
                category_slug: "group-theory",
                parent_id: null,
                document_id: "00000000-0000-0000-0000-000000000032",
                slug: "old-slug",
                title: "タイトル",
                summary: "要約",
                concept_id: "concept",
                sort_order: 10,
                status: "active",
                created_by: "local-editor@atlasez.test",
                created_at: "2026-01-01T00:00:00.000Z",
                updated_at: "2026-01-01T00:00:00.000Z",
              } as T;
            if (query.includes("FROM editorial_documents WHERE id=?"))
              return {
                id: "00000000-0000-0000-0000-000000000032",
                subject: "mathematics",
                category: "group-theory",
                slug: "old-slug",
                title: "タイトル",
                summary: "要約",
                concept_id: "concept",
                updated_at: "2026-01-01T00:00:00.000Z",
                published_at: "2026-01-02T00:00:00.000Z",
                publication_action: null,
                publication_review_stage: null,
              } as T;
            return null as T | null;
          };
          return statement;
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/outline", {
        method: "PATCH",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          id: outlineId,
          action: "update",
          slug: "new-slug",
        }),
      }),
      outlineEnv as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "LINKED_ARTICLE_PUBLISHED",
    });
  });

  it("counts pending project profile approvals across projects", async () => {
    const queries: string[] = [];
    const portalEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("editorial_member_profile_change_requests"))
              return { count: 0 } as T;
            if (query.includes("editorial_project_profile_change_requests"))
              return { count: 2 } as T;
            return null as T | null;
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/portal"),
      portalEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      pendingApprovals: 2,
    });
    expect(
      queries.find((query) =>
        query.includes("editorial_project_profile_change_requests"),
      ),
    ).not.toContain("project_id='atlas'");
  });

  it("uses the shared pending approval count in the action center", async () => {
    const actionCenterEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.first = async <T>() => {
            if (query.includes("editorial_member_profile_change_requests"))
              return { count: 2 } as T;
            if (query.includes("editorial_project_profile_change_requests"))
              return { count: 3 } as T;
            return null as T | null;
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionCenterEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      counts: { approvals: 5, assigned: 2, assignedItemsTruncated: true },
    });
  });

  it("keeps notifications out of the action-center action queue", async () => {
    class NotificationStatement extends EmptyStatement {
      override async all<T>() {
        if (
          this.query.includes("SELECT c.id, c.body, c.parent_comment_id") &&
          this.query.includes("d.created_by = ?")
        )
          return {
            results: [
              {
                id: "comment-newest1",
                __notification_id: "comment-comment-newest1",
                __notification_read: 1,
                body: "最新のコメント",
                parent_comment_id: null,
                created_at: "2026-09-28T09:00:00.000Z",
                document_id: "document-1",
                title: "同じ記事",
              },
              {
                id: "comment-older001",
                __notification_id: "comment-comment-older001",
                __notification_read: 0,
                body: "前のコメント",
                parent_comment_id: null,
                created_at: "2026-09-27T09:00:00.000Z",
                document_id: "document-1",
                title: "同じ記事",
              },
            ] as T[],
          };
        if (
          this.query.includes(
            "SELECT notification_id FROM admin_notification_reads",
          )
        )
          return {
            results: [{ notification_id: "comment-comment-newest1" }] as T[],
          };
        return { results: [] as T[] };
      }

      override async first<T>() {
        if (
          this.query.includes("COUNT(*) AS total") &&
          this.query.includes("FROM (SELECT c.id")
        )
          return { total: 2, unread: 1 } as T;
        if (this.query.includes("COUNT(*) AS total"))
          return { total: 0, unread: 0 } as T;
        return null as T | null;
      }
    }
    const actionCenterEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new NotificationStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionCenterEnv as never,
    );

    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      items: Array<{ kind: string; actions: unknown[] }>;
      counts: Record<string, unknown>;
    };
    expect(data.items).toEqual([]);
    expect(data.counts).not.toHaveProperty("unread");
  });

  it("uses the shared task summary for action-center due counts", async () => {
    const actionCenterEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("SELECT id,slug,name FROM atlasez_projects")) {
              return {
                results: [{ id: "atlas", slug: "atlas", name: "アトラス" }],
              } as { results: T[] };
            }
            return { results: [] as T[] };
          };
          statement.first = async <T>() => {
            if (query.includes("SELECT COUNT(*) AS open_count")) {
              return { open_count: 18, due_today: 4, due_soon: 7 } as T;
            }
            return null as T | null;
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionCenterEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      counts: { today: 4, dueSoon: 7 },
    });
  });

  it("does not expose unread comments as executable action-center items", async () => {
    class NotificationStatement extends EmptyStatement {
      override async all<T>() {
        if (this.query.includes("WHERE d.created_by = ? AND c.created_by != ?"))
          return {
            results: [
              {
                id: "newest123",
                __notification_id: "comment-newest123",
                __notification_read: 1,
                body: "既読の新しいコメント",
                parent_comment_id: null,
                created_at: "2026-09-20T12:00:00.000Z",
                document_id: "document-1",
                title: "同じ記事",
              },
              {
                id: "older1234",
                __notification_id: "comment-older1234",
                __notification_read: 0,
                body: "未読の古いコメント",
                parent_comment_id: null,
                created_at: "2026-09-19T12:00:00.000Z",
                document_id: "document-1",
                title: "同じ記事",
              },
            ] as T[],
          };
        return { results: [] as T[] };
      }

      override async first<T>() {
        if (
          this.query.includes("COUNT(*) AS total") &&
          this.query.includes("FROM (SELECT c.id")
        )
          return { total: 2, unread: 1 } as T;
        if (this.query.includes("COUNT(*) AS total"))
          return { total: 0, unread: 0 } as T;
        return null as T | null;
      }
    }
    const actionCenterEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new NotificationStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionCenterEnv as never,
    );

    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      items: Array<{ kind: string; actions: unknown[] }>;
      counts: Record<string, unknown>;
    };
    expect(data.items).toEqual([]);
    expect(data.counts).not.toHaveProperty("unread");
  });

  it("keeps action-center application data inside manager project scope", async () => {
    const applicationQueries: Array<{ sql: string; bindings: unknown[] }> = [];
    class ScopedStatement extends EmptyStatement {
      private boundValues: unknown[] = [];

      override bind(...values: unknown[]) {
        this.boundValues = values;
        super.bind(...values);
        return this;
      }

      override async all<T>() {
        const query = this.query;
        if (query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [] as T[] };
        if (
          query.includes("SELECT role, subject FROM editorial_workflow_roles")
        )
          return {
            results: [
              { role: "project-leader", subject: "mathematics" },
            ] as T[],
          };
        if (
          query.includes("FROM atlasez_projects p") &&
          query.includes("m.role")
        )
          return {
            results: [
              { id: "atlas", slug: "atlas", name: "アトラス", role: "member" },
              {
                id: "secretariat",
                slug: "secretariat",
                name: "運営事務局",
                role: "manager",
              },
            ] as T[],
          };
        if (
          query.includes("SELECT project_id FROM atlasez_project_memberships")
        )
          return { results: [{ project_id: "secretariat" }] as T[] };
        if (query.includes("FROM atlasez_member_applications")) {
          applicationQueries.push({ sql: query, bindings: this.boundValues });
          return {
            results: (query.includes("SELECT id,name,email,project_slug")
              ? [
                  {
                    id: "application-1",
                    name: "応募者",
                    email: "applicant@example.test",
                    project_slug: "secretariat",
                    status: "new",
                    created_at: "2026-11-25T00:00:00.000Z",
                    updated_at: "2026-11-25T00:00:00.000Z",
                  },
                ]
              : []) as T[],
          };
        }
        return { results: [] as T[] };
      }

      override async first<T>() {
        if (this.query.includes("SELECT role FROM atlasez_project_memberships"))
          return { role: "manager" } as T;
        if (this.query.includes("SELECT COUNT(*)")) return { count: 0 } as T;
        if (this.query.includes("SELECT COUNT(*) AS open_count"))
          return { open_count: 0, due_today: 0, due_soon: 0 } as T;
        return null as T | null;
      }
    }
    const reports = {
      prepare: (query: string) => new ScopedStatement(query),
      batch: async () => [],
    };
    const response = await worker.fetch(
      new Request("https://admin.example/api/admin/action-center", {
        headers: { "Cf-Access-Authenticated-User-Email": "member@example.com" },
      }),
      {
        ADMIN_AUTH_MODE: "cloudflare-access",
        REPORTS: reports,
        ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
      } as never,
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      items: { id: string; href: string }[];
    };
    expect(payload.items).toContainEqual(
      expect.objectContaining({
        id: "application:application-1",
        href: "/admin/application-interview/?application=application-1&project=secretariat",
      }),
    );
    expect(applicationQueries.length).toBeGreaterThanOrEqual(1);
    for (const query of applicationQueries) {
      expect(query.sql).toContain("project_slug IN (?)");
      if (query.sql.includes("SELECT s.*")) {
        expect(query.bindings).toEqual([
          "member@example.com",
          "secretariat",
          100,
        ]);
      } else {
        expect(query.bindings).toEqual(["secretariat"]);
      }
    }
  });

  it("loads action-center history queries only for the history view", async () => {
    const actionQueries: string[] = [];
    const actionEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          actionQueries.push(query);
          return new EmptyStatement(query);
        },
      },
    };
    const actionResponse = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionEnv as never,
    );
    expect(actionResponse.status).toBe(200);
    await expect(actionResponse.json()).resolves.toMatchObject({
      view: "action",
    });
    expect(
      actionQueries.some((query) =>
        query.includes(
          "t.status='done' OR t.archived_at IS NOT NULL OR t.cancelled_at IS NOT NULL",
        ),
      ),
    ).toBe(false);
    expect(
      actionQueries.some((query) =>
        query.includes("d.published_at IS NOT NULL OR d.status='approved'"),
      ),
    ).toBe(false);

    const historyQueries: string[] = [];
    const historyEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          historyQueries.push(query);
          return new EmptyStatement(query);
        },
      },
    };
    const historyResponse = await worker.fetch(
      new Request("http://localhost/api/admin/action-center?view=history"),
      historyEnv as never,
    );
    expect(historyResponse.status).toBe(200);
    await expect(historyResponse.json()).resolves.toMatchObject({
      view: "history",
    });
    expect(
      historyQueries.some((query) =>
        query.includes(
          "t.status='done' OR t.archived_at IS NOT NULL OR t.cancelled_at IS NOT NULL",
        ),
      ),
    ).toBe(true);
    expect(
      historyQueries.some((query) =>
        query.includes("d.published_at IS NOT NULL OR d.status='approved'"),
      ),
    ).toBe(true);
  });

  it("keeps active assigned counts accurate while loading action-center history", async () => {
    const historyEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("SELECT id,slug,name FROM atlasez_projects"))
              return {
                results: [{ id: "atlas", slug: "atlas", name: "アトラス" }],
              } as { results: T[] };
            return { results: [] as T[] };
          };
          statement.first = async <T>() => {
            if (query.includes("SELECT COUNT(*) AS open_count"))
              return { open_count: 60, due_today: 0, due_soon: 0 } as T;
            if (
              query.includes("SELECT COUNT(*) AS count FROM editorial_tasks t")
            )
              return { count: 60 } as T;
            if (
              query.includes(
                "SELECT COUNT(*) AS count FROM editorial_documents d",
              )
            )
              return { count: 4 } as T;
            if (
              query.includes(
                "SELECT COUNT(*) AS count FROM atlasez_member_applications",
              )
            )
              return { count: 1 } as T;
            if (query.includes("editorial_member_profile_change_requests"))
              return { count: 2 } as T;
            if (query.includes("editorial_project_profile_change_requests"))
              return { count: 3 } as T;
            return null as T | null;
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center?view=history"),
      historyEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      view: "history",
      counts: { assigned: 70, assignedItemsTruncated: false },
    });
  });

  it("limits active action-center articles to states that require work", async () => {
    let documentQuery = "";
    let documentBindings: unknown[] = [];
    const actionEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          const originalBind = statement.bind.bind(statement);
          statement.bind = (...values: unknown[]) => {
            if (
              query.includes("d.scheduled_publish_at") &&
              query.includes("COALESCE(d.category")
            ) {
              documentQuery = query;
              documentBindings = values;
            }
            return originalBind(...values);
          };
          return statement;
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/action-center"),
      actionEnv as never,
    );

    expect(response.status).toBe(200);
    expect(documentQuery).not.toContain("d.status = 'draft'");
    expect(documentQuery).toContain("d.status = 'in-review'");
    expect(documentQuery).toContain("d.publication_review_stage IS NOT NULL");
    expect(documentBindings).not.toContain("local-editor@atlasez.test");
  });

  it("uses bounded cursor pages for profile change requests", async () => {
    const queries: string[] = [];
    const bindings: unknown[][] = [];
    class CursorStatement extends EmptyStatement {
      bind(...values: unknown[]) {
        bindings.push(values);
        return super.bind(...values);
      }
    }
    const profileEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          return new CursorStatement(query);
        },
      },
    };

    const firstPage = await worker.fetch(
      new Request(
        "http://localhost/api/admin/profile-change-requests?status=all&limit=50",
      ),
      profileEnv as never,
    );
    expect(firstPage.status).toBe(200);
    expect(
      queries.filter((query) =>
        query.includes("editorial_member_profile_change_requests"),
      )[0],
    ).toContain("LIMIT ?");
    expect(
      queries.filter((query) =>
        query.includes("editorial_project_profile_change_requests"),
      )[0],
    ).toContain("LIMIT ?");
    expect(bindings.filter((values) => values.length === 1)).toHaveLength(2);
    expect(
      bindings
        .filter((values) => values.length === 1)
        .every(([limit]) => limit === 51),
    ).toBe(true);

    queries.length = 0;
    bindings.length = 0;
    const nextPage = await worker.fetch(
      new Request(
        "http://localhost/api/admin/profile-change-requests?status=all&limit=50&cursor=0%7C2026-01-01T00%3A00%3A00.000Z%7C00000000-0000-0000-0000-000000000001",
      ),
      profileEnv as never,
    );
    expect(nextPage.status).toBe(200);
    expect(
      queries.some(
        (query) =>
          query.includes("r.submitted_at < ?") && query.includes("LIMIT ?"),
      ),
    ).toBe(true);
    expect(
      bindings.some((values) => values.length === 6 && values.at(-1) === 51),
    ).toBe(true);
  });

  it("interprets datetime-local publication schedules as Japan time", () => {
    expect(scheduledPublicationEpoch("2026-09-01T12:00")).toBe(
      Date.parse("2026-09-01T03:00:00.000Z"),
    );
    expect(scheduledPublicationEpoch("2026-09-01T12:00+09:00")).toBe(
      Date.parse("2026-09-01T03:00:00.000Z"),
    );
  });

  it("releases an expired schedule claim when no publication run was created", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    const claims = [
      {
        id: "stale-document",
        scheduled_publish_at: "2026-11-20T11:00:00.000Z",
        scheduled_publish_claimed_at: "2026-11-20T11:30:00.000Z",
      },
      {
        id: "fresh-document",
        scheduled_publish_at: "2026-11-20T11:00:00.000Z",
        scheduled_publish_claimed_at: "2026-11-20T11:59:00.000Z",
      },
    ];
    const updates: { query: string; values: unknown[] }[] = [];
    class RecoveryStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (!this.query.includes("FROM editorial_documents"))
          return { results: [] as T[] };
        const [dueBefore, staleBefore] = this.values as [string, string];
        return {
          results: claims.filter(
            (claim) =>
              claim.scheduled_publish_at <= dueBefore &&
              claim.scheduled_publish_claimed_at < staleBefore,
          ) as T[],
        };
      }

      async first<T>() {
        return null as T | null;
      }

      async run() {
        updates.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      REPORTS: {
        prepare: (query: string) => new RecoveryStatement(query),
      },
    };

    const result = await recoverStaleScheduledEditorialPublicationClaims(
      env as never,
      now,
    );

    expect(result).toEqual({ examined: 1, released: 1, consumed: 0 });
    expect(updates).toHaveLength(1);
    expect(updates[0]?.query).toContain(
      "SET scheduled_publish_claimed_at=NULL",
    );
    expect(updates[0]?.query).not.toContain("SET scheduled_publish_at=NULL");
    expect(updates[0]?.query).toContain("scheduled_publish_at=?");
    expect(updates[0]?.query).toContain("scheduled_publish_claimed_at=?");
    expect(updates[0]?.values).toEqual([
      "stale-document",
      claims[0]?.scheduled_publish_at,
      claims[0]?.scheduled_publish_claimed_at,
    ]);
  });

  it("consumes an expired reservation when its publication run already exists", async () => {
    const claim = {
      id: "run-document",
      scheduled_publish_at: "2026-11-20T11:00:00.000Z",
      scheduled_publish_claimed_at: "2026-11-20T11:30:00.000Z",
    };
    const updates: { query: string; values: unknown[] }[] = [];
    const runLookups: unknown[][] = [];
    class RecoveryStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        return { results: [claim] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_publication_runs")) {
          runLookups.push(this.values);
          return { id: "run-1" } as T;
        }
        return null as T | null;
      }

      async run() {
        updates.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      REPORTS: {
        prepare: (query: string) => new RecoveryStatement(query),
      },
    };

    const result = await recoverStaleScheduledEditorialPublicationClaims(
      env as never,
      new Date("2026-11-20T12:00:00.000Z"),
    );

    expect(result).toEqual({ examined: 1, released: 0, consumed: 1 });
    expect(runLookups).toEqual([
      [claim.id, claim.scheduled_publish_claimed_at],
    ]);
    expect(updates[0]?.query).toContain(
      "SET scheduled_publish_at=NULL, scheduled_publish_claimed_at=NULL",
    );
    expect(updates[0]?.values).toEqual([
      claim.id,
      claim.scheduled_publish_at,
      claim.scheduled_publish_claimed_at,
    ]);
  });

  it("clears a due reservation when another publication run already owns it", async () => {
    const document = {
      id: "active-run-document",
      status: "approved",
      published_at: null,
      publication_pr_number: null,
      scheduled_publish_at: "2026-11-20T11:00:00.000Z",
      scheduled_publish_claimed_at: null,
    };
    const activeRun = { id: "active-run", state: "queued" };
    const updates: { query: string; values: unknown[] }[] = [];
    class DispatchStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("scheduled_publish_claimed_at IS NOT NULL"))
          return { results: [] as T[] };
        if (this.query.includes("FROM editorial_documents"))
          return { results: [document] as T[] };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_publication_runs"))
          return activeRun as T;
        return null as T | null;
      }

      async run() {
        updates.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      REPORTS: {
        prepare: (query: string) => new DispatchStatement(query),
      },
    };

    const report = vi.fn();
    const result = await dispatchScheduledEditorialPublications(
      env as never,
      report,
    );

    expect(result).toEqual({ requested: 0, due: 1 });
    expect(report).not.toHaveBeenCalled();
    expect(
      updates.some((update) =>
        update.query.includes(
          "SET scheduled_publish_at=NULL, scheduled_publish_claimed_at=NULL",
        ),
      ),
    ).toBe(true);
  });

  it("reports each failed reservation without interrupting later due publications", async () => {
    const due = ["first-document", "second-document"].map((id) => ({
      id,
      status: "approved",
      published_at: null,
      publication_pr_number: null,
      scheduled_publish_at: "2026-11-20T11:00:00.000Z",
      scheduled_publish_claimed_at: null,
    }));
    const releasedIds: string[] = [];
    class DispatchStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        return {
          results: this.query.includes(
            "scheduled_publish_claimed_at IS NOT NULL",
          )
            ? []
            : (due as T[]),
        };
      }

      async first<T>(): Promise<T | null> {
        throw new Error("publication claim database unavailable");
      }

      async run() {
        if (this.query.includes("SET scheduled_publish_claimed_at=NULL"))
          releasedIds.push(String(this.values[0]));
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      REPORTS: { prepare: (query: string) => new DispatchStatement(query) },
    };
    const report = vi.fn();
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(
        dispatchScheduledEditorialPublications(env as never, report),
      ).resolves.toEqual({ requested: 0, due: 2 });
      expect(releasedIds).toEqual(["first-document", "second-document"]);
      expect(report.mock.calls).toEqual([
        [{ status: "warning", code: "partial_failure" }],
        [{ status: "warning", code: "partial_failure" }],
      ]);
    } finally {
      errorLog.mockRestore();
    }
  });

  it("uses the requested document's D1 version pointer for publication status", async () => {
    const queries: string[] = [];
    const bindings: unknown[][] = [];
    const publicationEnv = {
      ...emptyEnv,
      GITHUB_PUBLISH_TOKEN: "test-token",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          return {
            bind: (...values: unknown[]) => {
              bindings.push(values);
              return {
                first: async <T>() => ({ total: 1, published: 1 }) as T,
              };
            },
          };
        },
      },
    };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    try {
      const response = await worker.fetch(
        new Request(
          "http://localhost/api/admin/editor/sync-publication-status?documentId=document-1",
          { method: "POST", headers: { origin: "http://localhost" } },
        ),
        publicationEnv as never,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        published: 1,
        pending: 0,
        total: 1,
      });
      expect(queries[0]).toContain("published_version_id IS NOT NULL");
      expect(queries[0]).toContain("WHERE id = ?");
      expect(bindings[0]).toEqual(["document-1"]);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects unsigned GitHub publication webhooks", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/internal/github-publication-webhook", {
        method: "POST",
        headers: { "x-github-event": "check_run" },
        body: JSON.stringify({ action: "completed" }),
      }),
      { ...emptyEnv, GITHUB_WEBHOOK_SECRET: "test-secret" } as never,
    );

    expect(response.status).toBe(401);
  });

  it("accepts a signed GitHub webhook and limits progress to the matching PR", async () => {
    const body = JSON.stringify({
      action: "completed",
      repository: { full_name: "Atlasez/Atlasez01" },
      check_run: {
        head_sha: "abc123",
        check_suite: { pull_requests: [{ number: 104 }] },
      },
    });
    const queries: string[] = [];
    const env = {
      ...emptyEnv,
      GITHUB_WEBHOOK_SECRET: "test-secret",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          return new EmptyStatement(query);
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/internal/github-publication-webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-github-event": "check_run",
          "x-hub-signature-256": await githubWebhookSignature(
            "test-secret",
            body,
          ),
        },
        body,
      }),
      env as never,
    );

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      event: "check_run",
      processed: 0,
    });
    expect(
      queries.some((query) => query.includes("pull_request_number = ?")),
    ).toBe(true);
  });

  it("serves the locally bundled CodeMirror module used by the article editor", async () => {
    let requestedPath = "";
    const assetEnv = {
      ...emptyEnv,
      ASSETS: {
        fetch: async (request: Request) => {
          requestedPath = new URL(request.url).pathname;
          return new Response("completion module", {
            status: 200,
            headers: { "content-type": "text/javascript" },
          });
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/_astro/admin-codemirror.test.js"),
      assetEnv as never,
    );

    expect(response.status).toBe(200);
    expect(requestedPath).toBe("/_astro/admin-codemirror.test.js");
    await expect(response.text()).resolves.toContain("completion module");
  });

  it("serves the operations guide screen captures", async () => {
    let requestedPath = "";
    const assetEnv = {
      ...emptyEnv,
      ASSETS: {
        fetch: async (request: Request) => {
          requestedPath = new URL(request.url).pathname;
          return new Response("png image", {
            status: 200,
            headers: { "content-type": "image/png" },
          });
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/admin-guide/portal.png"),
      assetEnv as never,
    );

    expect(response.status).toBe(200);
    expect(requestedPath).toBe("/admin-guide/portal.png");
    await expect(response.text()).resolves.toBe("png image");
  });

  it("returns JSON for unexpected API failures instead of a Cloudflare HTML error", async () => {
    const brokenEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: () => {
          throw new Error("no such table: editorial_member_profiles");
        },
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/profile"),
      brokenEnv as never,
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("application/json");
    const data = (await response.json()) as {
      error?: string;
      requestId?: string;
    };
    expect(data.error).toContain("データを読み込めませんでした");
    expect(data.error).not.toContain("no such table");
    expect(data.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("returns empty review request collections for an all-subject manager", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/review-requests"),
      emptyEnv as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      requests: [],
      reviewers: [],
    });
  });

  it("loads only the selected review request with the scoped binding order", async () => {
    let documentQuery = "";
    let documentBindings: unknown[] = [];
    class ScopedStatement extends EmptyStatement {
      bind(...values: unknown[]) {
        if (this.query.includes("FROM editorial_documents d")) {
          documentQuery = this.query;
          documentBindings = values;
        }
        return super.bind(...values);
      }

      async all<T>() {
        if (this.query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [{ subject: "mathematics" }] as T[] };
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return { results: [] as T[] };
        if (this.query.includes("FROM editorial_documents d"))
          return {
            results: [
              {
                id: "doc-1",
                subject: "mathematics",
                category: "algebra",
                title: "原稿",
                updated_by: "member@example.com",
                updated_at: "2026-09-10T00:00:00.000Z",
                reviewer_email: "reviewer@example.com",
                request_note: "確認してください",
                requester_display_name: "作成者",
                reviewer_display_name: "担当者",
              },
            ] as T[],
          };
        if (this.query.includes("FROM report_admin_permissions p"))
          return {
            results: [
              {
                email: "reviewer@example.com",
                display_name: "担当者",
                subjects: "mathematics",
              },
            ] as T[],
          };
        return { results: [] as T[] };
      }
    }

    const response = await worker.fetch(
      new Request(
        "http://admin.example/api/admin/editor/review-requests?documentId=doc-1",
        {
          headers: {
            "Cf-Access-Authenticated-User-Email": "member@example.com",
          },
        },
      ),
      {
        ...emptyEnv,
        ADMIN_AUTH_MODE: "cloudflare-access",
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new ScopedStatement(query),
        },
      } as never,
    );

    expect(response.status).toBe(200);
    const data = (await response.json()) as {
      requests: Array<{ id: string; reviewer_email: string }>;
    };
    expect(data.requests).toHaveLength(1);
    expect(data.requests[0]).toMatchObject({
      id: "doc-1",
      reviewer_email: "reviewer@example.com",
    });
    expect(documentQuery).toContain("AND d.id = ?");
    expect(documentBindings).toEqual([
      "feedback_request_withdrawn",
      "feedback_request_withdrawn",
      "mathematics",
      "doc-1",
      "member@example.com",
    ]);
  });

  it("does not add out-of-scope subject-coordinator documents to the editor list", async () => {
    const documentQueries: string[] = [];
    class ScopedStatement extends EmptyStatement {
      async all<T>() {
        if (this.query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [{ subject: "mathematics" }] as T[] };
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return {
            results: [
              { role: "subject-coordinator", subject: "mathematics" },
            ] as T[],
          };
        if (this.query.includes("FROM editorial_documents")) {
          documentQueries.push(this.query);
          return { results: [] as T[] };
        }
        return { results: [] as T[] };
      }
    }
    const env = {
      ...emptyEnv,
      ADMIN_AUTH_MODE: "cloudflare-access",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ScopedStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/documents?subject=physics",
        {
          headers: { "Cf-Access-Authenticated-User-Email": "math@example.com" },
        },
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    expect(documentQueries).toHaveLength(1);
    expect(documentQueries[0]).toContain("d.subject IN (?)");
    expect(documentQueries[0]).toContain("d.subject = ?");
    expect(documentQueries[0]).not.toContain(
      "publication_review_stage='subject-coordinator'",
    );
  });

  it.each([
    {
      actorRole: "project-leader",
      stage: "subject-coordinator",
      expectedStatus: 403,
    },
    {
      actorRole: "project-leader",
      stage: "project-leader",
      expectedStatus: 200,
    },
    {
      actorRole: "subject-coordinator",
      stage: "project-leader",
      expectedStatus: 403,
    },
    {
      actorRole: "subject-coordinator",
      stage: "subject-coordinator",
      expectedStatus: 200,
    },
  ])(
    "limits direct editorial document access to the assigned review stage ($actorRole / $stage)",
    async ({ actorRole, stage, expectedStatus }) => {
      const documentId = "22222222-2222-4222-8222-222222222222";
      class StageScopedStatement extends EmptyStatement {
        async all<T>() {
          if (
            this.query.includes("SELECT subject FROM report_admin_permissions")
          )
            return { results: [] as T[] };
          if (
            this.query.includes(
              "SELECT role, subject FROM editorial_workflow_roles",
            )
          )
            return {
              results: [
                {
                  role: actorRole,
                  subject:
                    actorRole === "subject-coordinator" ? "mathematics" : "",
                },
              ] as T[],
            };
          return { results: [] as T[] };
        }

        async first<T>() {
          if (this.query.includes("FROM atlasez_project_member_lifecycle"))
            return null as T | null;
          if (this.query.includes("FROM editorial_documents WHERE id = ?"))
            return {
              id: documentId,
              creator_kind: "person",
              source_article_id: null,
              subject: "mathematics",
              category: "algebra",
              locale: "ja",
              slug: "private-draft",
              title: "非公開原稿",
              summary: "審査中の原稿",
              concept_id: "",
              concept_name: null,
              concept_name_en: null,
              concept_is_new: 0,
              body: "非公開本文",
              writing_memo: "運営メモ",
              latex_engine: "katex",
              status: "in-review",
              created_by: "author@example.test",
              updated_by: "author@example.test",
              created_at: "2026-10-12T00:00:00.000Z",
              updated_at: "2026-10-12T00:00:00.000Z",
              reviewed_at: null,
              published_at: null,
              deleted_at: null,
              deleted_by: null,
              scheduled_publish_at: null,
              scheduled_publish_claimed_at: null,
              publication_review_stage: stage,
              publication_review_round: 1,
              publication_pr_number: null,
              publication_pr_url: null,
              publication_branch: null,
              publication_action: null,
              publication_requested_at: null,
              locked_ranges: "[]",
              article_references: "[]",
            } as T;
          return null as T | null;
        }
      }
      const env = {
        ...emptyEnv,
        ADMIN_AUTH_MODE: "cloudflare-access",
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new StageScopedStatement(query),
        },
      };
      const response = await worker.fetch(
        new Request(
          `https://admin.example/api/admin/editor/documents/${documentId}`,
          {
            headers: {
              "Cf-Access-Authenticated-User-Email": "reviewer@example.test",
            },
          },
        ),
        env as never,
      );

      expect(response.status).toBe(expectedStatus);
      if (expectedStatus === 200)
        await expect(response.json()).resolves.toMatchObject({
          document: { id: documentId, body: "非公開本文" },
        });
      else await expect(response.json()).resolves.not.toHaveProperty("body");
    },
  );

  it("lets project leaders inspect a pending deletion request and its revisions read-only", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const requester = "author@example.test";
    const article = {
      id: documentId,
      creator_kind: "person",
      source_article_id: null,
      subject: "mathematics",
      category: "algebra",
      locale: "ja",
      slug: "deletion-review",
      title: "削除審査の記事",
      summary: "審査用の要約",
      concept_id: "",
      concept_name: null,
      concept_name_en: null,
      concept_is_new: 0,
      body: "削除申請の対象本文",
      writing_memo: "編集メモ",
      latex_engine: "katex",
      status: "draft",
      created_by: requester,
      updated_by: requester,
      created_at: "2026-10-12T00:00:00.000Z",
      updated_at: "2026-10-12T00:00:00.000Z",
      reviewed_at: null,
      published_at: null,
      deleted_at: null,
      deleted_by: null,
      current_version_id: "version-current",
      published_version_id: null,
      scheduled_publish_at: null,
      scheduled_publish_claimed_at: null,
      publication_review_stage: null,
      publication_review_round: 0,
      publication_pr_number: null,
      publication_pr_url: null,
      publication_branch: null,
      publication_action: null,
      publication_requested_at: null,
      locked_ranges: "[]",
      article_references: "[]",
    };
    class DeletionReviewStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [] as T[] };
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return {
            results: [{ role: "project-leader", subject: "" }] as T[],
          };
        if (this.query.includes("FROM editorial_document_revisions r"))
          return {
            results: [
              {
                id: "version-current",
                title: "削除審査の記事",
                summary: "審査用の要約",
                body: "削除申請の対象本文",
                status: "draft",
                saved_by: requester,
                saved_at: "2026-10-12T00:00:00.000Z",
                snapshot_json: null,
                is_current_version: 1,
                is_published_version: 0,
                saved_by_display_name: requester,
                saved_by_avatar_url: "",
              },
            ] as T[],
          };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM atlasez_project_member_lifecycle"))
          return null as T | null;
        if (this.query.includes("FROM editorial_document_deletion_requests r"))
          return this.values[1] === requester
            ? (null as T | null)
            : ({ can_read: 1 } as T);
        if (this.query.includes("FROM editorial_documents WHERE id = ?"))
          return article as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      ADMIN_AUTH_MODE: "cloudflare-access",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new DeletionReviewStatement(query),
      },
    };
    const headers = {
      "Cf-Access-Authenticated-User-Email": "leader@example.test",
    };

    const documentResponse = await worker.fetch(
      new Request(
        `https://admin.example/api/admin/editor/documents/${documentId}`,
        { headers },
      ),
      env as never,
    );
    expect(documentResponse.status).toBe(200);
    await expect(documentResponse.json()).resolves.toMatchObject({
      document: {
        id: documentId,
        body: "削除申請の対象本文",
        read_only: true,
      },
      comments: [],
    });

    const revisionsResponse = await worker.fetch(
      new Request(
        `https://admin.example/api/admin/editor/documents/${documentId}/revisions`,
        { headers },
      ),
      env as never,
    );
    expect(revisionsResponse.status).toBe(200);
    await expect(revisionsResponse.json()).resolves.toMatchObject({
      revisions: [{ id: "version-current", body: "削除申請の対象本文" }],
      feedbackRequests: [],
    });
  });

  it("does not grant deletion-review article access to the requester", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    class RequesterStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return {
            results: [{ role: "project-leader", subject: "" }] as T[],
          };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM atlasez_project_member_lifecycle"))
          return null as T | null;
        if (this.query.includes("FROM editorial_document_deletion_requests r"))
          return this.values[1] === "requester@example.test"
            ? (null as T | null)
            : ({ can_read: 1 } as T);
        if (this.query.includes("FROM editorial_documents WHERE id = ?"))
          return {
            id: documentId,
            subject: "physics",
            status: "draft",
            publication_review_stage: null,
            created_by: "requester@example.test",
            deleted_at: null,
          } as T;
        return null as T | null;
      }
    }
    const response = await worker.fetch(
      new Request(
        `https://admin.example/api/admin/editor/documents/${documentId}`,
        {
          headers: {
            "Cf-Access-Authenticated-User-Email": "requester@example.test",
          },
        },
      ),
      {
        ...emptyEnv,
        ADMIN_AUTH_MODE: "cloudflare-access",
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new RequesterStatement(query),
        },
      } as never,
    );

    expect(response.status).toBe(403);
  });

  it("returns all article scope for the designated primary operator", async () => {
    const documentQueries: string[] = [];
    class GlobalStatement extends EmptyStatement {
      async all<T>() {
        if (this.query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [{ subject: "*" }] as T[] };
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return { results: [] as T[] };
        if (this.query.includes("SELECT d.id, d.creator_kind")) {
          documentQueries.push(this.query);
          return {
            results: [
              {
                id: "global-doc",
                subject: "physics",
                category: "mechanics",
                title: "全分野で確認できる記事",
                updated_at: "2026-09-10T00:00:00.000Z",
              },
            ] as T[],
          };
        }
        return { results: [] as T[] };
      }
    }

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/documents", {
        headers: {
          "Cf-Access-Authenticated-User-Email": "Ukyoukay0@gmail.com",
        },
      }),
      {
        ...emptyEnv,
        ADMIN_AUTH_MODE: "cloudflare-access",
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new GlobalStatement(query),
        },
      } as never,
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      documents: Array<{ id: string }>;
      scope: { email: string; allSubjects: boolean; isManager: boolean };
    };
    expect(payload.documents).toHaveLength(1);
    expect(payload.scope).toMatchObject({
      email: "ukyoukay0@gmail.com",
      allSubjects: true,
      isManager: true,
    });
    expect(documentQueries).toHaveLength(1);
    expect(documentQueries[0]).not.toContain("d.subject IN");
  });

  it("loads review assignments only when the article list requests review mode", async () => {
    const queries: string[] = [];
    class ReviewAssignmentStatement extends EmptyStatement {
      async all<T>() {
        queries.push(this.query);
        if (this.query.includes("SELECT subject FROM report_admin_permissions"))
          return { results: [{ subject: "*" }] as T[] };
        if (
          this.query.includes(
            "SELECT role, subject FROM editorial_workflow_roles",
          )
        )
          return { results: [] as T[] };
        if (this.query.includes("SELECT d.id, d.creator_kind"))
          return {
            results: [
              {
                id: "review-doc",
                subject: "physics",
                category: "mechanics",
                title: "査読担当の表示確認",
                updated_at: "2026-09-10T00:00:00.000Z",
              },
            ] as T[],
          };
        if (this.query.includes("FROM editorial_feedback_task_links"))
          return {
            results: [
              {
                document_id: "review-doc",
                reviewer_email: "reviewer@example.test",
              },
            ] as T[],
          };
        return { results: [] as T[] };
      }
    }
    const env = {
      ...emptyEnv,
      ADMIN_AUTH_MODE: "cloudflare-access",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ReviewAssignmentStatement(query),
      },
    };
    const fetchList = async (query = "") =>
      worker.fetch(
        new Request(`http://localhost/api/admin/editor/documents${query}`, {
          headers: {
            "Cf-Access-Authenticated-User-Email": "Ukyoukay0@gmail.com",
          },
        }),
        env as never,
      );

    const ordinaryResponse = await fetchList();
    expect(ordinaryResponse.status).toBe(200);
    const ordinaryPayload = (await ordinaryResponse.json()) as {
      documents: Array<Record<string, unknown>>;
    };
    expect(ordinaryPayload.documents[0]?.reviewer_email).toBeNull();
    expect(
      queries.some((query) =>
        query.includes("FROM editorial_feedback_task_links"),
      ),
    ).toBe(false);
    const ordinaryDocumentQuery = queries.find((query) =>
      query.includes("SELECT d.id, d.creator_kind"),
    );
    expect(ordinaryDocumentQuery).toContain("JOIN editorial_member_profiles");
    expect(ordinaryDocumentQuery).toContain(
      "substr(cp.avatar_url, 1, 5)='data:' THEN ''",
    );
    expect(ordinaryDocumentQuery).toContain(
      "substr(up.avatar_url, 1, 5)='data:' THEN ''",
    );

    queries.length = 0;
    const reviewResponse = await fetchList("?includeReviewAssignments=1");
    expect(reviewResponse.status).toBe(200);
    const reviewPayload = (await reviewResponse.json()) as {
      documents: Array<Record<string, unknown>>;
    };
    expect(reviewPayload.documents[0]?.reviewer_email).toBe(
      "reviewer@example.test",
    );
    expect(
      queries.some((query) =>
        query.includes("FROM editorial_feedback_task_links"),
      ),
    ).toBe(true);
  });

  it("bounds collaboration presence lookups for large article lists", async () => {
    const presenceRequests: string[] = [];
    const documents = Array.from({ length: 20 }, (_, index) => ({
      id: `document-${index}`,
      source_article_id: null,
      subject: "mathematics",
      category: "group-theory",
      locale: "ja",
      slug: `article-${index}`,
      title: `記事${index}`,
      summary: "要約",
      concept_id: "math.group-theory.example",
      latex_engine: "katex",
      status: "draft",
      created_by: "local-editor@atlasez.test",
      updated_by: "local-editor@atlasez.test",
      created_at: "2026-09-01T00:00:00.000Z",
      updated_at: `2026-09-${String(20 - index).padStart(2, "0")}T00:00:00.000Z`,
      reviewed_at: null,
      published_at: null,
      deleted_at: null,
      deleted_by: null,
      scheduled_publish_at: null,
      publication_review_stage: null,
      created_by_display_name: "ローカル編集者",
      updated_by_display_name: "ローカル編集者",
      created_by_avatar_url: "",
      updated_by_avatar_url: "",
      publication_pr_number: null,
      publication_pr_url: null,
      publication_branch: null,
      publication_action: null,
      publication_requested_at: null,
    }));
    class PresenceStatement extends EmptyStatement {
      async all<T>() {
        if (this.query.includes("FROM editorial_documents d"))
          return { results: documents as T[] };
        return { results: [] as T[] };
      }
    }
    const env = {
      ...emptyEnv,
      EDITORIAL_COLLABORATION: {
        idFromName: (name: string) => name,
        get: (name: string) => ({
          fetch: async () => {
            presenceRequests.push(name);
            return new Response(JSON.stringify({ participants: [] }), {
              status: 200,
              headers: { "content-type": "application/json" },
            });
          },
        }),
      },
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new PresenceStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/documents?presence=1"),
      env as never,
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      documents: Array<{ active_editors: unknown[] }>;
    };
    expect(payload.documents).toHaveLength(20);
    expect(presenceRequests).toHaveLength(16);
  });

  it("does not allow a new document to skip directly to feedback-complete", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/documents", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          subject: "mathematics",
          category: "group-theory",
          locale: "ja",
          slug: "direct-approval",
          title: "直接承認テスト",
          summary: "直接承認を拒否するテスト",
          conceptId: "math.group-theory.group-definition",
          body: "本文です。",
          latexEngine: "katex",
          status: "approved",
        }),
      }),
      emptyEnv as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error:
        "フィードバック済みには直接変更できません。フィードバック依頼を完了し、公開審査の承認を受けてください。",
    });
  });

  it("does not allow an in-progress document to be updated as feedback-complete", async () => {
    class ExistingDocumentStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return {
            subject: "mathematics",
            status: "in-review",
            title: "フィードバック中",
            summary: "要約",
            concept_id: "math.group-theory.group-definition",
            body: "本文です。",
            writing_memo: "",
            category: "group-theory",
            locale: "ja",
            slug: "in-review",
            latex_engine: "katex",
            published_at: null,
            scheduled_publish_at: null,
            scheduled_publish_claimed_at: null,
            publication_review_stage: null,
            publication_review_round: 0,
            locked_ranges: "[]",
            article_references: "[]",
          } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ExistingDocumentStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/documents/22222222-2222-4222-8222-222222222222",
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            subject: "mathematics",
            category: "group-theory",
            locale: "ja",
            slug: "in-review",
            title: "フィードバック中",
            summary: "要約",
            conceptId: "math.group-theory.group-definition",
            body: "本文です。",
            latexEngine: "katex",
            status: "approved",
          }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error:
        "フィードバック済みには直接変更できません。フィードバック依頼を完了し、公開審査の承認を受けてください。",
    });
  });

  it("stores new concept metadata with a draft document", async () => {
    class CapturedStatement extends EmptyStatement {
      values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }
    }
    const inserted = new CapturedStatement(
      `INSERT INTO editorial_documents VALUES (${Array.from({ length: 28 }, () => "?").join(", ")})`,
    );
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) =>
          query.includes("INSERT INTO editorial_documents")
            ? inserted
            : new EmptyStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/documents", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          subject: "mathematics",
          category: "group-theory",
          locale: "ja",
          slug: "group-center",
          title: "群の中心",
          summary: "群の中心を説明します。",
          conceptId: "math.group-theory.group-center",
          conceptName: "群の中心",
          conceptNameEn: "The Center of a Group",
          registerConcept: true,
          body: "本文です。",
          latexEngine: "katex",
          status: "draft",
        }),
      }),
      env as never,
    );

    expect(response.status).toBe(201);
    expect(inserted.values.slice(8, 12)).toEqual([
      "math.group-theory.group-center",
      "群の中心",
      "The Center of a Group",
      1,
    ]);
  });

  it("links an outline item only when subject, category, and slug all match", async () => {
    const queries: string[] = [];
    const bindings: unknown[][] = [];
    class CapturedStatement extends EmptyStatement {
      bind(...values: unknown[]) {
        super.bind(...values);
        bindings.push(values);
        return this;
      }
      async first<T>() {
        if (this.query.includes("kind='subject'"))
          return { id: "subject" } as T;
        if (this.query.includes("kind='category'"))
          return { id: "category" } as T;
        if (this.query.includes("FROM editorial_outline_entries"))
          return { id: outlineId } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          queries.push(query);
          return new CapturedStatement(query);
        },
      },
    };
    const outlineId = "00000000-0000-0000-0000-000000000010";
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/documents", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          subject: "subject-1234abcd",
          category: "machine-learning",
          locale: "ja",
          slug: "concentration-inequality",
          title: "集中不等式",
          summary: "要約",
          conceptId: "informatics.machine-learning.concentration-inequality",
          body: "本文です。",
          latexEngine: "katex",
          status: "draft",
          outlineId,
        }),
      }),
      env as never,
    );

    expect(response.status).toBe(201);
    const linkQuery = queries.find(
      (query) =>
        query.includes("UPDATE editorial_outline_entries SET document_id") &&
        query.includes("WHERE id=? AND project_id"),
    );
    expect(linkQuery).toContain("category_slug=? AND slug=?");
    const linkBindings = bindings.find(
      (values) =>
        values.includes(outlineId) &&
        values.includes("subject-1234abcd") &&
        values.includes("machine-learning"),
    );
    expect(linkBindings).toEqual(
      expect.arrayContaining([
        outlineId,
        "subject-1234abcd",
        "machine-learning",
        "concentration-inequality",
      ]),
    );
  });

  it("creates multiple subject coordinator assignments in one request", async () => {
    class CapturedStatement extends EmptyStatement {
      values: unknown[] = [];

      bind(...values: unknown[]) {
        this.values = values;
        return this;
      }
    }
    let batched: CapturedStatement[] = [];
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new CapturedStatement(query),
        batch: async (statements: unknown[]) => {
          batched = statements as CapturedStatement[];
          return batched.map(() => ({ meta: { changes: 1 }, results: [] }));
        },
      },
    };

    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editorial-workflow-roles", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: "coordinator@example.com",
          role: "subject-coordinator",
          subjects: ["mathematics", "physics", "mathematics"],
        }),
      }),
      env as never,
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ ok: true, added: 2 });
    expect(batched).toHaveLength(2);
    expect(batched.map((statement) => statement.values[2])).toEqual([
      "mathematics",
      "physics",
    ]);
  });

  it("reports an unconfigured GitHub publication integration before publishing", async () => {
    const response = await worker.fetch(
      new Request("http://localhost/api/admin/editor/publication-integration"),
      emptyEnv as never,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      ready: false,
      configured: false,
      repository: "Atlasez/Atlasez01",
    });
  });

  it("checks the publication repository branch and write permission", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          default_branch: "main",
          archived: false,
          permissions: { pull: true, push: true },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const response = await worker.fetch(
        new Request(
          "http://localhost/api/admin/editor/publication-integration",
        ),
        {
          ...emptyEnv,
          GITHUB_PUBLISH_TOKEN: "test-token",
          EDITORIAL_RELEASE_WEBHOOK_SECRET: "release-secret",
          CLOUDFLARE_WORKERS_READ_TOKEN: "read-only-token",
        } as never,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        ready: true,
        repository: "Atlasez/Atlasez01",
        defaultBranch: "main",
        canWrite: true,
        canCreatePullRequest: true,
        automaticMerge: false,
        automationReady: false,
      });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("names the missing public release settings separately", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          default_branch: "main",
          archived: false,
          permissions: { pull: true, push: true },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const response = await worker.fetch(
        new Request(
          "http://localhost/api/admin/editor/publication-integration",
        ),
        { ...emptyEnv, GITHUB_PUBLISH_TOKEN: "test-token" } as never,
      );

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data).toMatchObject({
        ready: false,
        canWrite: true,
        missingRequirements: [
          "EDITORIAL_RELEASE_WEBHOOK_SECRET",
          "CLOUDFLARE_WORKERS_READ_TOKEN",
        ],
        error: expect.stringContaining("EDITORIAL_RELEASE_WEBHOOK_SECRET"),
      });
      expect(data).toMatchObject({
        error: expect.stringContaining("CLOUDFLARE_WORKERS_READ_TOKEN"),
      });
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("reconciles the stored article catalog with the live learning-site graph", async () => {
    const liveDocumentId = "22222222-2222-4222-8222-222222222221";
    const removedDocumentId = "22222222-2222-4222-8222-222222222222";
    const documents = [
      {
        id: liveDocumentId,
        source_article_id: "ja-mathematics-homomorphism-theorem",
        subject: "mathematics",
        category: "group-theory",
        locale: "ja",
        slug: "homomorphism-theorem",
        title: "準同型定理",
        status: "draft",
        published_at: "2026-08-31T14:30:34.329Z",
        updated_at: "2026-08-31T14:30:34.329Z",
        created_at: "2026-08-31T14:30:34.329Z",
      },
      {
        id: removedDocumentId,
        source_article_id: "ja-mathematics-removed-article",
        subject: "mathematics",
        category: "group-theory",
        locale: "ja",
        slug: "removed-article",
        title: "公開終了記事",
        status: "draft",
        published_at: "2026-08-31T14:30:34.329Z",
        updated_at: "2026-08-31T14:30:34.329Z",
        created_at: "2026-08-31T14:30:34.329Z",
      },
    ];
    const storedRows = [
      {
        path: "src/content/articles/ja/mathematics/group-theory/homomorphism-theorem.md",
        identity_key: "ja/mathematics/group-theory/homomorphism-theorem",
        repository: "Atlasez/Atlasez01",
        locale: "ja",
        subject: "mathematics",
        category: "group-theory",
        slug: "homomorphism-theorem",
        source_article_id: "ja-mathematics-homomorphism-theorem",
        git_sha: null,
        title: "準同型定理",
        summary: "",
        concept_id: "mathematics.group-theory.homomorphism-theorem",
        public_status: "editorial-only",
        document_id: liveDocumentId,
        last_seen_at: "2026-08-31T14:30:34.329Z",
        registered_at: null,
        registered_by: null,
        source_kind: "editorial-document",
        source_ref: null,
        source_checksum: null,
        source_checksum_algorithm: "sha256",
        source_body_checksum: null,
        source_fetched_at: null,
        source_authority: "editorial-draft",
        registration_method: "editorial-document",
        identity_status: "unverified",
      },
      {
        path: "src/content/articles/ja/mathematics/group-theory/removed-article.md",
        identity_key: "ja/mathematics/group-theory/removed-article",
        repository: "Atlasez/Atlasez01",
        locale: "ja",
        subject: "mathematics",
        category: "group-theory",
        slug: "removed-article",
        source_article_id: "ja-mathematics-removed-article",
        git_sha: "old-sha",
        title: "公開終了記事",
        summary: "",
        concept_id: "mathematics.group-theory.removed-article",
        public_status: "published",
        document_id: removedDocumentId,
        last_seen_at: "2026-08-31T14:30:34.329Z",
        registered_at: null,
        registered_by: null,
        source_kind: "github-published-markdown",
        source_ref: null,
        source_checksum: "old-checksum",
        source_checksum_algorithm: "sha256",
        source_body_checksum: null,
        source_fetched_at: null,
        source_authority: "reference-only",
        registration_method: "catalog-observation",
        identity_status: "verified",
      },
    ];
    const batches: Array<Array<{ query?: string }>> = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          nodes: [
            {
              id: "mathematics.group-theory.homomorphism-theorem",
              articles: {
                ja: [
                  {
                    articleId: "ja-mathematics-homomorphism-theorem",
                    title: "準同型定理",
                    path: "atlas/ja/mathematics/group-theory/homomorphism-theorem/",
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const env = {
      ...emptyEnv,
      PUBLIC_ANALYTICS_ORIGIN: "https://atlasez.org",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          statement.all = async <T>() => {
            if (query.includes("FROM editorial_documents"))
              return { results: documents as T[] };
            if (query.includes("FROM editorial_article_catalog"))
              return { results: storedRows as T[] };
            return { results: [] as T[] };
          };
          return statement;
        },
        batch: async (statements: unknown[]) => {
          batches.push(statements as Array<{ query?: string }>);
          return statements.map(() => ({ meta: { changes: 1 } }));
        },
      },
    };

    try {
      const response = await worker.fetch(
        new Request("http://localhost/api/admin/editor/catalog"),
        env as never,
      );
      const data = (await response.json()) as {
        catalog: Array<{
          public_status: string;
          editorial_document_id: string | null;
        }>;
      };

      expect(response.status).toBe(200);
      expect(data.catalog).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            public_status: "published",
            editorial_document_id: liveDocumentId,
          }),
          expect.objectContaining({
            public_status: "not-found",
            editorial_document_id: removedDocumentId,
          }),
        ]),
      );
      const syncedStatements = batches.flat();
      expect(
        syncedStatements.some((statement) =>
          statement.query?.includes("public_status = 'published'"),
        ),
      ).toBe(true);
      expect(
        syncedStatements.some((statement) =>
          statement.query?.includes("public_status = 'not-found'"),
        ),
      ).toBe(true);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("uses the installation token permission for GitHub App integrations", async () => {
    const importKeyMock = vi
      .spyOn(crypto.subtle, "importKey")
      .mockResolvedValue({} as CryptoKey);
    const signMock = vi
      .spyOn(crypto.subtle, "sign")
      .mockResolvedValue(new Uint8Array([0]).buffer);
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: "installation-token",
            permissions: { contents: "write", pull_requests: "write" },
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            default_branch: "main",
            archived: false,
            permissions: { pull: false, push: false },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ login: "editorial-reviewer" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ permissions: { pull: true, push: true } }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    try {
      const response = await worker.fetch(
        new Request(
          "http://localhost/api/admin/editor/publication-integration",
        ),
        {
          ...emptyEnv,
          GITHUB_APP_ID: "4768541",
          GITHUB_APP_INSTALLATION_ID: "157671744",
          GITHUB_PUBLISH_TOKEN: "review-token",
          GITHUB_APP_PRIVATE_KEY:
            "-----BEGIN PRIVATE KEY-----\nAQ==\n-----END PRIVATE KEY-----",
          EDITORIAL_RELEASE_WEBHOOK_SECRET: "release-secret",
          CLOUDFLARE_WORKERS_READ_TOKEN: "read-only-token",
        } as never,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        ready: true,
        canWrite: true,
        automaticMerge: true,
        automaticReview: true,
        preflightReady: true,
        preflightMode: "pull_request_ci",
        automationReady: true,
      });
    } finally {
      importKeyMock.mockRestore();
      signMock.mockRestore();
      fetchMock.mockRestore();
    }
  });

  it("exposes feedback progress and allows review for a newer version of a published article", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: "2026-08-30T00:00:00.000Z",
      current_version_id: "new-saved-version",
      published_version_id: "previous-published-version",
      publication_review_stage: null,
      publication_review_round: 0,
    };
    class PublicationStateStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            results: [
              {
                task_id: "task-1",
                assignee_email: "reviewer@example.com",
                status: "done",
              },
              {
                task_id: "task-2",
                assignee_email: "reviewer@example.com",
                status: "doing",
              },
              {
                task_id: "task-3",
                assignee_email: "second@example.com",
                status: "done",
              },
            ] as T[],
          };
        if (this.query.includes("FROM editorial_workflow_roles"))
          return { results: [] as T[] };
        return { results: [] as T[] };
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new PublicationStateStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      feedbackTaskTotal: 2,
      feedbackTaskDone: 1,
      feedbackComplete: false,
      canCompleteWriting: true,
      canDecide: false,
      managerOverride: true,
    });
  });

  it("starts publication review for a saved version newer than the published version", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "draft",
      created_by: "local-editor@atlasez.test",
      published_at: "2026-08-30T00:00:00.000Z",
      current_version_id: "new-saved-version",
      published_version_id: "previous-published-version",
      publication_review_stage: null,
      publication_review_round: 0,
      deleted_at: null,
      updated_at: "2026-08-31T00:00:00.000Z",
    };
    const executed: { query: string; values: unknown[] }[] = [];
    class PublishedVersionReviewStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            results: [
              {
                task_id: "feedback-task",
                assignee_email: "reviewer@example.com",
                status: "done",
              },
            ] as T[],
          };
        if (this.query.includes("role = 'project-leader'"))
          return { results: [{ email: "leader@example.com" }] as T[] };
        return { results: [] as T[] };
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new PublishedVersionReviewStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      status: "in-review",
      stage: "project-leader",
    });
    expect(
      executed.some(
        ({ query }) =>
          query.includes("current_version_id <> published_version_id") &&
          query.includes("UPDATE editorial_documents"),
      ),
    ).toBe(true);
  });

  it("does not change feedback assignments for deleted articles", async () => {
    const documentId = "55555555-5555-4555-8555-555555555555";
    const document = {
      subject: "mathematics",
      status: "in-review",
      publication_review_stage: null,
      title: "削除済みの記事",
      created_by: "local-editor@atlasez.test",
      deleted_at: "2026-08-30T00:00:00.000Z",
    };
    let batchCalled = false;
    class ArchivedAssignmentStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ArchivedAssignmentStatement(query),
        batch: async () => {
          batchCalled = true;
          return [];
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: ["*"] }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: "削除済みの記事のフィードバック担当者は変更できません。",
    });
    expect(batchCalled).toBe(false);
  });

  it("does not treat an empty reviewer assignment as a completed feedback request", async () => {
    const documentId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    let batchCalled = false;
    class EmptyReviewersStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return {
            subject: "mathematics",
            status: "in-review",
            publication_review_stage: null,
            title: "依頼取り下げテスト",
            created_by: "local-editor@atlasez.test",
            deleted_at: null,
          } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new EmptyReviewersStatement(query),
        batch: async () => {
          batchCalled = true;
          return [];
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: [] }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("依頼先を1人以上選択してください"),
    });
    expect(batchCalled).toBe(false);
  });

  it("guards feedback assignment writes if an article is deleted after it is read", async () => {
    const documentId = "66666666-6666-4666-8666-666666666666";
    const document = {
      subject: "mathematics",
      status: "in-review",
      publication_review_stage: null,
      title: "フィードバック中の記事",
      created_by: "local-editor@atlasez.test",
      deleted_at: null,
    };
    const batchQueries: string[] = [];
    class ConcurrentAssignmentStatement extends EmptyStatement {
      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (
          this.query.includes("SELECT 1 AS found FROM report_admin_permissions")
        )
          return { found: 1 } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ConcurrentAssignmentStatement(query),
        batch: async (statements: ConcurrentAssignmentStatement[]) => {
          batchQueries.push(
            ...statements.map((statement) => statement.queryText),
          );
          return [
            { meta: { changes: 0 } },
            ...statements.slice(1).map(() => ({ meta: { changes: 0 } })),
          ];
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: ["reviewer@example.com"] }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    expect(batchQueries[0]).toContain("deleted_at IS NULL");
    expect(batchQueries.slice(1)).toHaveLength(5);
    const recipientDeleteIndex = batchQueries.findIndex((query) =>
      query.includes("DELETE FROM editorial_review_assignment_recipients"),
    );
    const recipientInsertIndex = batchQueries.findIndex((query) =>
      query.includes("INSERT INTO editorial_review_assignment_recipients"),
    );
    const taskLinkInsertIndex = batchQueries.findIndex((query) =>
      query.includes("INSERT INTO editorial_feedback_task_links"),
    );
    expect(recipientDeleteIndex).toBeGreaterThan(0);
    expect(recipientInsertIndex).toBeGreaterThan(recipientDeleteIndex);
    expect(taskLinkInsertIndex).toBeGreaterThan(recipientInsertIndex);
    expect(
      batchQueries
        .slice(1)
        .every((query) => query.includes("deleted_at IS NULL")),
    ).toBe(true);
    expect(batchQueries[0]).toContain("editorial_feedback_task_links");
    expect(batchQueries[0]).toContain("assignee_email");
  });

  it("rejects a second active feedback request for the same reviewer", async () => {
    const documentId = "66666666-6666-4666-8666-666666666666";
    const document = {
      subject: "mathematics",
      status: "in-review",
      publication_review_stage: null,
      title: "フィードバック重複テスト",
      created_by: "local-editor@atlasez.test",
      deleted_at: null,
    };
    let batchCalled = false;
    class DuplicateAssignmentStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (this.query.includes("FROM report_admin_permissions"))
          return { found: 1 } as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            results: [
              { assignee_email: "Reviewer@Example.com" },
              { assignee_email: "other@example.com, reviewer@example.com" },
            ] as T[],
          };
        return { results: [] as T[] };
      }
    }
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: ["reviewer@example.com"] }),
        },
      ),
      {
        ...emptyEnv,
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new DuplicateAssignmentStatement(query),
          batch: async () => {
            batchCalled = true;
            return [];
          },
        },
      } as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("未完了のフィードバック依頼があります"),
    });
    expect(batchCalled).toBe(false);
  });

  it("withdraws the requester's active feedback task and returns its article to draft when it was the last request", async () => {
    const documentId = "77777777-7777-4777-8777-777777777777";
    const taskId = "88888888-8888-4888-8888-888888888888";
    const executed: string[] = [];
    const executedBindings: unknown[][] = [];
    class FeedbackWithdrawalStatement extends EmptyStatement {
      bindings: unknown[] = [];

      bind(...values: unknown[]) {
        this.bindings = values;
        return super.bind(...values);
      }

      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return {
            subject: "mathematics",
            status: "in-review",
            publication_review_stage: null,
            title: "フィードバック中の記事",
            updated_at: "2026-11-20T00:00:00.000Z",
            deleted_at: null,
          } as T;
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            title: "フィードバック依頼：フィードバック中の記事",
            created_by: "local-editor@atlasez.test",
            status: "open",
            updated_at: "2026-11-20T00:01:00.000Z",
          } as T;
        if (this.query.includes("FROM workflow_transition_events"))
          return null as T | null;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new FeedbackWithdrawalStatement(query),
        batch: async (statements: FeedbackWithdrawalStatement[]) => {
          executed.push(...statements.map((statement) => statement.queryText));
          executedBindings.push(
            ...statements.map((statement) => statement.bindings),
          );
          return statements.map((_, index) => ({
            meta: { changes: index === 3 || index === 4 ? 0 : 1 },
          }));
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}/${taskId}/withdraw`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            expectedUpdatedAt: "2026-11-20T00:00:00.000Z",
          }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      withdrawn: true,
      documentStatus: "draft",
    });
    expect(executed).toHaveLength(7);
    expect(executed[0]).toContain("UPDATE editorial_tasks SET status='done'");
    expect(executed[1]).toContain("workflow_transition_events");
    expect(executedBindings[1].join("|")).toContain(
      "feedback_request_withdrawn",
    );
    expect(executed[2]).toContain("INSERT INTO admin_audit_log");
    expect(executed[3]).toContain("workflow_transition_events");
    expect(executed[4]).toContain("workflow_transition_events");
    expect(executed[5]).toContain("NOT EXISTS");
    expect(executed[6]).toContain("workflow_transition_events");
    expect(executedBindings[6].join("|")).toContain("document");
  });

  it("keeps an article in feedback when another feedback request remains", async () => {
    const documentId = "99999999-9999-4999-8999-999999999999";
    const taskId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    class FeedbackWithdrawalStatement extends EmptyStatement {
      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return {
            subject: "mathematics",
            status: "in-review",
            publication_review_stage: null,
            title: "複数依頼の記事",
            updated_at: "2026-11-20T00:00:00.000Z",
            deleted_at: null,
          } as T;
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            title: "フィードバック依頼：複数依頼の記事",
            created_by: "local-editor@atlasez.test",
            status: "doing",
            updated_at: "2026-11-20T00:01:00.000Z",
          } as T;
        if (this.query.includes("FROM workflow_transition_events"))
          return null as T | null;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new FeedbackWithdrawalStatement(query),
        batch: async () =>
          [1, 1, 1, 0, 0, 0, 0].map((changes) => ({ meta: { changes } })),
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}/${taskId}/withdraw`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            expectedUpdatedAt: "2026-11-20T00:00:00.000Z",
          }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      withdrawn: true,
      documentStatus: "in-review",
    });
  });

  it("requires a saved version before accepting an article deletion request", async () => {
    const documentId = "33333333-3333-4333-8333-333333333333";
    let batchCalled = false;
    class UnsavedDocumentStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return {
            id: documentId,
            subject: "mathematics",
            title: "未保存の記事",
            created_by: "local-editor@atlasez.test",
            current_version_id: null,
            updated_at: "2026-11-22T00:00:00.000Z",
            deleted_at: null,
          } as T;
        return null as T | null;
      }
    }
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/deletion-request`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reason: "重複記事" }),
        },
      ),
      {
        ...emptyEnv,
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new UnsavedDocumentStatement(query),
          batch: async () => {
            batchCalled = true;
            return [];
          },
        },
      } as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "保存済みの版がない記事には削除を申請できません。記事を保存してからお試しください。",
    });
    expect(batchCalled).toBe(false);
  });

  it("approves a logical article deletion and records linked feedback as cancelled", async () => {
    const documentId = "33333333-3333-4333-8333-333333333333";
    const requestId = "44444444-4444-4444-8444-444444444444";
    const executed: string[] = [];
    class DeletionApprovalStatement extends EmptyStatement {
      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (
          this.query.includes(
            "FROM editorial_document_deletion_requests r JOIN editorial_documents d",
          )
        )
          return {
            id: requestId,
            document_id: documentId,
            requested_version_id: "version-7",
            requested_by: "requester@example.com",
            status: "pending",
            current_version_id: "version-7",
            title: "未公開の記事",
            published_at: null,
            published_version_id: null,
            publication_review_stage: null,
            scheduled_publish_at: null,
            publication_action: null,
            publication_pr_number: null,
            deleted_at: null,
          } as T;
        return null as T | null;
      }

      async run() {
        executed.push(this.query);
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new DeletionApprovalStatement(query),
        batch: async (statements: DeletionApprovalStatement[]) => {
          executed.push(...statements.map((statement) => statement.queryText));
          return statements.map(() => ({ meta: { changes: 1 } }));
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/deletion-requests/${requestId}`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ decision: "approved", reason: "重複記事" }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      status: "approved",
    });
    expect(executed[0]).toContain(
      "UPDATE editorial_documents SET deleted_at=?",
    );
    expect(executed[1]).toContain("SET status='approved'");
    expect(executed[2]).toContain("cancelled_at=?");
    expect(executed[2]).toContain("記事削除の承認に伴う取消");
    expect(executed[2]).not.toContain("SET status='done'");
    expect(
      executed.some((query) =>
        query.includes("DELETE FROM editorial_documents"),
      ),
    ).toBe(false);
  });

  it("fails closed when a publication-linked article cannot be matched to the active Cloudflare release", async () => {
    const documentId = "55555555-5555-4555-8555-555555555555";
    const requestId = "66666666-6666-4666-8666-666666666666";
    let batchCalled = false;
    class UnverifiedReleaseStatement extends EmptyStatement {
      async first<T>() {
        if (
          this.query.includes(
            "FROM editorial_document_deletion_requests r JOIN editorial_documents d",
          )
        )
          return {
            id: requestId,
            document_id: documentId,
            requested_version_id: "version-7",
            requested_by: "requester@example.com",
            status: "pending",
            current_version_id: "version-7",
            source_article_id: "ja-mathematics-article",
            locale: "ja",
            subject: "mathematics",
            category: "algebra",
            slug: "published-fixture",
            title: "公開履歴がある記事",
            published_at: null,
            published_version_id: null,
            publication_review_stage: null,
            scheduled_publish_at: null,
            publication_action: null,
            publication_pr_number: null,
            deleted_at: null,
          } as T;
        return null as T | null;
      }
    }
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/deletion-requests/${requestId}`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ decision: "approved" }),
        },
      ),
      {
        ...emptyEnv,
        REPORTS: {
          ...emptyEnv.REPORTS,
          prepare: (query: string) => new UnverifiedReleaseStatement(query),
          batch: async () => {
            batchCalled = true;
            return [];
          },
        },
      } as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: "deletion_publication_state_unavailable",
    });
    expect(batchCalled).toBe(false);
  });

  it("allows deletion after the active 100-percent release and D1 history confirm the article is absent", async () => {
    const documentId = "77777777-7777-4777-8777-777777777777";
    const requestId = "88888888-8888-4888-8888-888888888888";
    const versionId = "99999999-9999-4999-8999-999999999999";
    const deploymentId = "deployment-7";
    const executed: string[] = [];
    class VerifiedReleaseStatement extends EmptyStatement {
      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (
          this.query.includes(
            "FROM editorial_document_deletion_requests r JOIN editorial_documents d",
          )
        )
          return {
            id: requestId,
            document_id: documentId,
            requested_version_id: "article-version-7",
            requested_by: "requester@example.com",
            status: "pending",
            current_version_id: "article-version-7",
            source_article_id: "ja-mathematics-article",
            locale: "ja",
            subject: "mathematics",
            category: "algebra",
            slug: "published-fixture",
            title: "公開停止済みの記事",
            published_at: null,
            published_version_id: null,
            publication_review_stage: null,
            scheduled_publish_at: null,
            publication_action: null,
            publication_pr_number: null,
            deleted_at: null,
          } as T;
        if (this.query.includes("AS found")) return { found: 1 } as T;
        if (this.query.includes("FROM editorial_release_candidates c"))
          return { version_id: versionId } as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_release_candidate_articles"))
          return { results: [{ article_status: "draft" }] as T[] };
        return { results: [] as T[] };
      }

      async run() {
        executed.push(this.query);
        return { meta: { changes: 1 } };
      }
    }
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: {
            deployments: [
              {
                id: deploymentId,
                versions: [{ version_id: versionId, percentage: 100 }],
              },
            ],
          },
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    try {
      const response = await worker.fetch(
        new Request(
          `http://localhost/api/admin/editor/deletion-requests/${requestId}`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost",
              "content-type": "application/json",
            },
            body: JSON.stringify({ decision: "approved" }),
          },
        ),
        {
          ...emptyEnv,
          CLOUDFLARE_WORKERS_READ_TOKEN: "read-only-token",
          REPORTS: {
            ...emptyEnv.REPORTS,
            prepare: (query: string) => new VerifiedReleaseStatement(query),
            batch: async (statements: VerifiedReleaseStatement[]) => {
              executed.push(
                ...statements.map((statement) => statement.queryText),
              );
              return statements.map(() => ({ meta: { changes: 1 } }));
            },
          },
        } as never,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        ok: true,
        status: "approved",
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining("/workers/scripts/atlasez01/deployments"),
        expect.objectContaining({
          headers: expect.objectContaining({
            authorization: "Bearer read-only-token",
          }),
        }),
      );
      expect(executed[0]).toContain(
        "UPDATE editorial_documents SET deleted_at=?",
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("rejects a document action after deletion", async () => {
    const documentId = "44444444-4444-4444-8444-444444444444";
    const executed: string[] = [];
    class DeletedDocumentStatement extends EmptyStatement {
      async first<T>() {
        return { deleted_at: "2026-08-30T00:00:00.000Z" } as T;
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new DeletedDocumentStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );
    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toMatchObject({
      error: "削除済みの記事は操作できません。",
    });
    expect(executed).toEqual([]);
  });

  it("does not start publication review for a deleted article", async () => {
    const documentId = "55555555-5555-4555-8555-555555555555";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      publication_review_stage: null,
      deleted_at: "2026-08-30T00:00:00.000Z",
    };
    const executed: string[] = [];
    class DeletedPublicationStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new DeletedPublicationStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toMatchObject({
      error: "削除済みの記事は操作できません。",
    });
    expect(executed).toEqual([]);
  });

  it("blocks publication review until every feedback task is complete", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      publication_review_stage: null,
      publication_review_round: 0,
    };
    const executed: string[] = [];
    class PublicationStartStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            results: [
              {
                task_id: "task-1",
                assignee_email: "reviewer@example.com",
                status: "done",
              },
              {
                task_id: "task-2",
                assignee_email: "reviewer@example.com",
                status: "doing",
              },
              {
                task_id: "task-3",
                assignee_email: "second@example.com",
                status: "done",
              },
            ] as T[],
          };
        if (this.query.includes("FROM editorial_workflow_roles"))
          return { results: [] as T[] };
        return { results: [] as T[] };
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new PublicationStartStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      feedbackTaskTotal: 2,
      feedbackTaskDone: 1,
    });
    expect(executed).toEqual([]);
  });

  it("requires feedback tasks before a draft can enter publication review", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "draft",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      publication_review_stage: null,
      publication_review_round: 0,
    };
    const executed: string[] = [];
    class DraftPublicationStartStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (this.query.includes("FROM editorial_feedback_task_links"))
          return { total: 0, done: 0 } as T;
        return null as T | null;
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new DraftPublicationStartStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "フィードバック依頼がありません。先にフィードバックを依頼してください。",
    });
    expect(executed).toEqual([]);
  });

  it("requires a project leader even when a subject coordinator is configured", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      publication_review_stage: null,
      publication_review_round: 0,
    };
    const executed: string[] = [];
    class RolePublicationStartStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_feedback_task_links link"))
          return {
            results: [
              {
                task_id: "task-1",
                assignee_email: "reviewer@example.com",
                status: "done",
              },
            ] as T[],
          };
        if (this.query.includes("role = 'subject-coordinator'"))
          return { results: [{ email: "coordinator@example.com" }] as T[] };
        if (this.query.includes("role = 'project-leader'"))
          return { results: [] as T[] };
        return { results: [] as T[] };
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new RolePublicationStartStatement(query),
      },
    };

    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "プロジェクトリーダーが設定されていないため、公開審査を開始できません。",
    });
    expect(executed).toEqual([]);
  });

  it("serves an editorial asset with its saved MIME type and filename", async () => {
    const assetId = "11111111-1111-4111-8111-111111111111";
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const assetEnv = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => {
          const statement = new EmptyStatement(query);
          if (!query.includes("FROM editorial_assets a")) return statement;
          return Object.assign(statement, {
            first: async () => ({
              id: assetId,
              document_id: "22222222-2222-4222-8222-222222222222",
              filename: "diagram.png",
              media_type: "image/png",
              bytes: bytes.byteLength,
              data: bytes,
              subject: "mathematics",
              status: "draft",
            }),
          });
        },
      },
    };

    const response = await worker.fetch(
      new Request(`http://localhost/api/admin/editor/assets/${assetId}`),
      assetEnv as never,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe(
      'inline; filename="diagram.png"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("stores approved comment tags independently from the comment body", async () => {
    const executed: { query: string; values: unknown[] }[] = [];
    const collaborationNotifications: Request[] = [];
    class RecordingStatement extends EmptyStatement {
      private values: unknown[] = [];

      constructor(private readonly sql: string) {
        super(sql);
      }

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async first<T>() {
        if (
          this.sql.includes(
            "SELECT subject, status, publication_review_stage FROM editorial_documents",
          )
        )
          return {
            subject: "mathematics",
            status: "draft",
            publication_review_stage: null,
          } as T;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.sql, values: this.values });
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      EDITORIAL_COLLABORATION: {
        idFromName: () => ({}),
        get: () => ({
          fetch: async (request: Request) => {
            collaborationNotifications.push(request);
            return new Response(JSON.stringify({ ok: true }), { status: 200 });
          },
        }),
      },
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new RecordingStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/documents/22222222-2222-4222-8222-222222222222/comments",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify({
            body: "定義を補足してください。",
            tags: ["定義不足", "例・図の追加"],
            selections: [],
          }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(201);
    const tagInserts = executed.filter((entry) =>
      entry.query.includes("INSERT INTO editorial_comment_tags"),
    );
    expect(tagInserts.map((entry) => entry.values.at(-1))).toEqual([
      "定義不足",
      "例・図の追加",
    ]);
    const commentInsert = executed.find((entry) =>
      entry.query.includes("INSERT INTO editorial_comments"),
    );
    expect(commentInsert?.values).toContain("定義を補足してください。");
    expect(commentInsert?.values).not.toContain("[定義不足]");
    expect(collaborationNotifications).toHaveLength(1);
    expect(collaborationNotifications[0]?.method).toBe("POST");
    await expect(collaborationNotifications[0]?.json()).resolves.toEqual({
      type: "comments-changed",
    });
  });

  it("accepts a tag-only comment while rejecting a completely empty comment", async () => {
    class CommentStatement extends EmptyStatement {
      constructor(private readonly sql: string) {
        super(sql);
      }

      async first<T>() {
        if (
          this.sql.includes(
            "SELECT subject, status, publication_review_stage FROM editorial_documents",
          )
        )
          return {
            subject: "mathematics",
            status: "draft",
            publication_review_stage: null,
          } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new CommentStatement(query),
      },
    };
    const request = (payload: unknown) =>
      new Request(
        "http://localhost/api/admin/editor/documents/22222222-2222-4222-8222-222222222222/comments",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify(payload),
        },
      );

    const tagOnly = await worker.fetch(
      request({ body: "", tags: ["根拠確認"], selections: [] }),
      env as never,
    );
    expect(tagOnly.status).toBe(201);

    const empty = await worker.fetch(
      request({ body: "", tags: [], selections: [] }),
      env as never,
    );
    expect(empty.status).toBe(400);
  });

  it("rejects comment tags outside the supported review taxonomy", async () => {
    const response = await worker.fetch(
      new Request(
        "http://localhost/api/admin/editor/documents/22222222-2222-4222-8222-222222222222/comments",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "http://localhost",
          },
          body: JSON.stringify({
            body: "確認してください。",
            tags: ["任意タグ"],
          }),
        },
      ),
      emptyEnv as never,
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "選択できないコメントタグが含まれています。",
    });
  });

  it("creates an article publication PR without writing to main", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const document = {
      id: documentId,
      source_article_id: null,
      subject: "mathematics",
      category: "overview",
      locale: "ja",
      slug: "test-article",
      title: "テスト記事",
      summary: "テスト用の要約",
      concept_id: "mathematics.overview.test",
      body: "本文です。",
      writing_memo: "",
      latex_engine: "katex",
      status: "approved",
      created_by: "local-editor@atlasez.test",
      updated_by: "local-editor@atlasez.test",
      created_at: "2026-08-28T00:00:00.000Z",
      updated_at: "2026-08-28T00:00:00.000Z",
      reviewed_at: "2026-08-28T00:00:00.000Z",
      published_at: null,
      current_version_id: publicationVersionId,
      published_version_id: null,
      scheduled_publish_at: null,
      scheduled_publish_claimed_at: null,
      publication_review_stage: null,
      publication_review_round: 0,
      publication_pr_number: null,
      publication_pr_url: null,
      publication_branch: null,
      publication_action: null,
      publication_requested_at: null,
      deleted_at: null,
      locked_ranges: "[]",
      article_references: "[]",
    };
    const executed: { query: string; values: unknown[] }[] = [];
    let publicationRunInsertCount = 0;
    const publicationRun = {
      id: "33333333-3333-4333-8333-333333333333",
      document_id: documentId,
      action: "publish" as const,
      state: "queued" as const,
      attempt: 0,
      pull_request_number: null,
      pull_request_url: null,
      branch: null,
      head_sha: null,
      merge_sha: null,
      last_check_at: null,
      next_attempt_at: null,
      error_code: null,
      error_message: null,
      idempotency_key: `${documentId}:publish:test`,
      lease_until: null,
      failure_kind: null,
      check_name: null,
      check_url: null,
      diagnostic_url: null,
      created_by: "local-editor@atlasez.test",
      created_at: "2026-08-28T00:00:00.000Z",
      updated_at: "2026-08-28T00:00:00.000Z",
    };
    let currentPublicationRun: typeof publicationRun | null = null;
    class PublishStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_document_revisions"))
          return publicationRevision({ ...document, status: "draft" }) as T;
        if (this.query.includes("SELECT 1 AS blocked FROM editorial_documents"))
          return null as T | null;
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (this.query.includes("FROM editorial_publication_runs"))
          return currentPublicationRun as T | null;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        if (
          this.query.includes(
            "INSERT OR IGNORE INTO editorial_publication_runs",
          )
        ) {
          publicationRunInsertCount += 1;
          if (publicationRunInsertCount === 1) return { meta: { changes: 0 } };
          publicationRun.id = String(this.values[0]);
          currentPublicationRun = publicationRun;
        }
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      ...emptyEnv,
      GITHUB_PUBLISH_TOKEN: "test-token",
      GITHUB_REPOSITORY: "Atlasez/Atlasez01",
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new PublishStatement(query),
      },
    };
    const requests: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/git/ref/heads/main"))
          return new Response(JSON.stringify({ object: { sha: "base-sha" } }));
        if (
          url.includes("/git/ref/heads/") &&
          !url.endsWith("/git/ref/heads/main")
        )
          return new Response("Not found", { status: 404 });
        if (url.endsWith("/git/refs") && init?.method === "POST")
          return new Response(JSON.stringify({ ref: "refs/heads/editorial" }), {
            status: 201,
          });
        if (url.includes("/contents/") && !init?.method)
          return new Response("Not found", { status: 404 });
        if (url.includes("/contents/") && init?.method === "PUT")
          return new Response(
            JSON.stringify({ content: { sha: "article-sha" } }),
            { status: 201 },
          );
        if (url.includes("/pulls?")) return new Response(JSON.stringify([]));
        if (url.endsWith("/pulls") && init?.method === "POST")
          return new Response(
            JSON.stringify({
              number: 321,
              html_url: "https://github.com/Atlasez/Atlasez01/pull/321",
            }),
            { status: 201 },
          );
        throw new Error(`Unexpected GitHub request: ${url}`);
      },
    );
    try {
      const response = await worker.fetch(
        new Request(
          `http://localhost/api/admin/editor/documents/${documentId}/publish`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost",
              "content-type": "application/json",
            },
            body: "{}",
          },
        ),
        env as never,
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        ok: true,
        pending: true,
        pullRequestNumber: 321,
        pullRequestUrl: "https://github.com/Atlasez/Atlasez01/pull/321",
      });
      const savedRevision = JSON.parse(
        publicationRevision({ ...document, status: "draft" }).snapshot_json,
      ) as Record<string, unknown>;
      const runInsert = executed.find((entry) =>
        entry.query.includes(
          "INSERT OR IGNORE INTO editorial_publication_runs",
        ),
      );
      const publicationRunInserts = executed.filter((entry) =>
        entry.query.includes(
          "INSERT OR IGNORE INTO editorial_publication_runs",
        ),
      );
      expect(publicationRunInserts).toHaveLength(2);
      expect(
        publicationRunInserts.every(
          ({ query, values }) =>
            query.includes(
              "editorial_documents d WHERE d.id=? AND d.deleted_at IS NULL",
            ) && values.at(-1) === documentId,
        ),
      ).toBe(true);
      expect(runInsert?.values[5]).toBe(savedRevision.updated_at);
      expect(runInsert?.values[6]).toBe(
        await publicationSnapshotHash(savedRevision),
      );
      const secondResponse = await worker.fetch(
        new Request(
          `http://localhost/api/admin/editor/documents/${documentId}/publish`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost",
              "content-type": "application/json",
            },
            body: "{}",
          },
        ),
        env as never,
      );
      expect(secondResponse.status).toBe(200);
      await expect(secondResponse.json()).resolves.toMatchObject({
        ok: true,
        pending: true,
        publicationRun: { id: publicationRun.id },
      });
      expect(
        requests.filter(
          (request) =>
            request.url.endsWith("/pulls") && request.init?.method === "POST",
        ),
      ).toHaveLength(1);
      expect(
        requests.some(
          (request) =>
            request.url.includes("/actions/workflows/") &&
            request.url.endsWith("/dispatches"),
        ),
      ).toBe(false);
      const contentWrites = requests.filter(
        (request) =>
          request.url.includes("/contents/") && request.init?.method === "PUT",
      );
      expect(contentWrites).toHaveLength(1);
      expect(contentWrites[0]?.url).toContain(
        "/contents/src/content/articles/jpn/mathematics/overview/test-article.md",
      );
      const articleWrite = JSON.parse(String(contentWrites[0]?.init?.body));
      expect(articleWrite.branch).toMatch(/^editorial\/published-/);
      expect(articleWrite.branch).not.toBe("main");
      const pullRequest = requests.find((request) =>
        request.url.endsWith("/pulls"),
      );
      const pullRequestBody = JSON.parse(String(pullRequest?.init?.body));
      expect(pullRequestBody.base).toBe("main");
      expect(pullRequestBody.head).toBe(articleWrite.branch);
      expect(
        executed.some(
          (entry) =>
            entry.query.includes("publication_action = ?") &&
            entry.values.includes("publish"),
        ),
      ).toBe(true);

      // 本番のWorkerExecutionContextでは外部GitHub処理を待受後へ移し、
      // 公開受付が外部APIの遅延でタイムアウトしないことを確認する。
      currentPublicationRun = null;
      requests.length = 0;
      const background: Promise<unknown>[] = [];
      const acceptedResponse = await worker.fetch(
        new Request(
          `http://localhost/api/admin/editor/documents/${documentId}/publish`,
          {
            method: "POST",
            headers: {
              origin: "http://localhost",
              "content-type": "application/json",
            },
            body: "{}",
          },
        ),
        env as never,
        {
          waitUntil: (promise: Promise<unknown>) => background.push(promise),
        } as never,
      );
      expect(acceptedResponse.status).toBe(202);
      await expect(acceptedResponse.json()).resolves.toMatchObject({
        ok: true,
        pending: true,
        accepted: true,
        publicationRun: { id: publicationRun.id },
      });
      expect(background).toHaveLength(1);
      await Promise.all(background);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to commit statuses when the Checks API is unavailable", async () => {
    const documentId = "88888888-8888-4888-8888-888888888888";
    const run = {
      id: "99999999-9999-4999-8999-999999999999",
      document_id: documentId,
      action: "publish" as const,
      state: "checks_pending" as const,
      snapshot_version_id: publicationVersionId,
      attempt: 0,
      pull_request_number: 777,
      pull_request_url: "https://github.com/Atlasez/Atlasez01/pull/777",
      branch: "editorial/published-status-fallback",
      head_sha: null,
      merge_sha: null,
      last_check_at: null,
      next_attempt_at: null,
      error_code: null,
      error_message: null,
      idempotency_key: "status-fallback",
      lease_until: null,
      failure_kind: null,
      check_name: null,
      check_url: null,
      diagnostic_url: null,
      created_by: "local-editor@atlasez.test",
      created_at: "2026-08-30T00:00:00.000Z",
      updated_at: "2026-08-30T00:00:00.000Z",
    };
    const executed: { query: string; values: unknown[] }[] = [];
    class StatusFallbackStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_publication_runs"))
          return { results: [run] as T[] };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_document_revisions"))
          return publicationRevision() as T;
        if (this.query.includes("FROM editorial_documents"))
          return { id: documentId } as T;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const requests: string[] = [];
    const importKeyMock = vi
      .spyOn(crypto.subtle, "importKey")
      .mockResolvedValue({} as CryptoKey);
    const signMock = vi
      .spyOn(crypto.subtle, "sign")
      .mockResolvedValue(new Uint8Array([0]).buffer);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith("/access_tokens"))
        return new Response(
          JSON.stringify({
            token: "installation-token",
            permissions: { contents: "write", pull_requests: "write" },
          }),
          { status: 201 },
        );
      if (url.endsWith("/pulls/777"))
        return new Response(
          JSON.stringify({
            number: 777,
            state: "open",
            user: { login: "publisher-bot" },
            head: { sha: "status-head" },
            draft: false,
            mergeable_state: "clean",
          }),
        );
      if (url.includes("/check-runs?"))
        return new Response("forbidden", { status: 403 });
      if (url.endsWith("/status"))
        return new Response(
          JSON.stringify({
            state: "success",
            total_count: 1,
            statuses: [
              {
                context: "content-ci",
                state: "success",
                target_url:
                  "https://github.com/Atlasez/Atlasez01/actions/runs/777",
              },
            ],
          }),
        );
      if (url.endsWith("/user"))
        return new Response(JSON.stringify({ login: "editorial-reviewer" }));
      if (url.includes("/pulls/777/reviews?"))
        return new Response(JSON.stringify([]));
      if (url.endsWith("/pulls/777/reviews"))
        return new Response(
          JSON.stringify({ state: "APPROVED", commit_id: "status-head" }),
          { status: 200 },
        );
      if (url.endsWith("/pulls/777/merge"))
        return new Response(
          JSON.stringify({ merged: true, sha: "status-merge" }),
        );
      throw new Error(`Unexpected GitHub request: ${url}`);
    });
    try {
      const pending: Promise<unknown>[] = [];
      await worker.scheduled(
        { cron: "*/1 * * * *" },
        {
          ...emptyEnv,
          GITHUB_APP_ID: "4768541",
          GITHUB_APP_INSTALLATION_ID: "157671744",
          GITHUB_APP_PRIVATE_KEY:
            "-----BEGIN PRIVATE KEY-----\nAQ==\n-----END PRIVATE KEY-----",
          GITHUB_REVIEW_TOKEN: "review-token",
          REPORTS: {
            ...emptyEnv.REPORTS,
            prepare: (query: string) => new StatusFallbackStatement(query),
          },
        } as never,
        { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
      );
      await Promise.all(pending);
      expect(requests.some((url) => url.endsWith("/status"))).toBe(true);
      expect(
        executed.some((entry) => entry.values.includes("deploy_pending")),
      ).toBe(true);
    } finally {
      importKeyMock.mockRestore();
      signMock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("approves the checked PR from the admin workflow before merging it", async () => {
    const documentId = "22222222-2222-4222-8222-222222222222";
    const run = {
      id: "33333333-3333-4333-8333-333333333333",
      document_id: documentId,
      action: "publish" as const,
      state: "checks_pending" as const,
      snapshot_version_id: publicationVersionId,
      attempt: 0,
      pull_request_number: 321,
      pull_request_url: "https://github.com/Atlasez/Atlasez01/pull/321",
      branch: "editorial/published-test",
      head_sha: null,
      merge_sha: null,
      last_check_at: null,
      next_attempt_at: null,
      error_code: null,
      error_message: null,
      created_by: "local-editor@atlasez.test",
      created_at: "2026-08-30T00:00:00.000Z",
      updated_at: "2026-08-30T00:00:00.000Z",
    };
    const document = { id: documentId };
    const executed: { query: string; values: unknown[] }[] = [];
    class PublicationRunStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_publication_runs"))
          return { results: [run] as T[] };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_document_revisions"))
          return publicationRevision() as T;
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const importKeyMock = vi
      .spyOn(crypto.subtle, "importKey")
      .mockResolvedValue({} as CryptoKey);
    const signMock = vi
      .spyOn(crypto.subtle, "sign")
      .mockResolvedValue(new Uint8Array([0]).buffer);
    const requests: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        requests.push({ url, init });
        if (url.endsWith("/access_tokens") && init?.method === "POST")
          return new Response(
            JSON.stringify({
              token: "installation-token",
              permissions: { contents: "write", pull_requests: "write" },
            }),
            { status: 201 },
          );
        if (url.endsWith("/pulls/321") && !init?.method)
          return new Response(
            JSON.stringify({
              number: 321,
              state: "open",
              user: { login: "publisher-bot" },
              head: { sha: "head-sha" },
              draft: false,
              mergeable_state: "clean",
            }),
          );
        if (url.includes("/check-runs?"))
          return new Response(
            JSON.stringify({
              check_runs: [
                { name: "content", status: "completed", conclusion: "success" },
              ],
            }),
          );
        if (url.endsWith("/user"))
          return new Response(JSON.stringify({ login: "editorial-reviewer" }));
        if (url.includes("/pulls/321/reviews?"))
          return new Response(JSON.stringify([]));
        if (url.endsWith("/pulls/321/reviews") && init?.method === "POST")
          return new Response(
            JSON.stringify({ state: "APPROVED", commit_id: "head-sha" }),
            { status: 200 },
          );
        if (url.endsWith("/pulls/321/merge") && init?.method === "PUT")
          return new Response(
            JSON.stringify({ merged: true, sha: "merge-sha" }),
            { status: 200 },
          );
        throw new Error(`Unexpected GitHub request: ${url}`);
      },
    );
    const pending: Promise<unknown>[] = [];
    try {
      const response = await worker.scheduled(
        { cron: "*/1 * * * *" },
        {
          ...emptyEnv,
          GITHUB_APP_ID: "4768541",
          GITHUB_APP_INSTALLATION_ID: "157671744",
          GITHUB_APP_PRIVATE_KEY:
            "-----BEGIN PRIVATE KEY-----\nAQ==\n-----END PRIVATE KEY-----",
          GITHUB_REVIEW_TOKEN: "review-token",
          REPORTS: {
            ...emptyEnv.REPORTS,
            prepare: (query: string) => new PublicationRunStatement(query),
          },
        } as never,
        { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
      );

      expect(response).toBeUndefined();
      await Promise.all(pending);
      const review = requests.find(
        (request) =>
          request.url.endsWith("/pulls/321/reviews") &&
          request.init?.method === "POST",
      );
      expect(review).toBeDefined();
      expect(JSON.parse(String(review?.init?.body))).toMatchObject({
        event: "APPROVE",
      });
      expect(
        requests.some(
          (request) =>
            request.url.endsWith("/pulls/321/merge") &&
            request.init?.method === "PUT",
        ),
      ).toBe(true);
      expect(
        executed.some((entry) => entry.values.includes("deploy_pending")),
      ).toBe(true);
    } finally {
      importKeyMock.mockRestore();
      signMock.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("classifies transient CI failures and stores the check log for retry", async () => {
    const documentId = "44444444-4444-4444-8444-444444444444";
    const run = {
      id: "55555555-5555-4555-8555-555555555555",
      document_id: documentId,
      action: "publish" as const,
      state: "checks_pending" as const,
      snapshot_version_id: publicationVersionId,
      attempt: 0,
      pull_request_number: 654,
      pull_request_url: "https://github.com/Atlasez/Atlasez01/pull/654",
      branch: "editorial/published-transient",
      head_sha: null,
      merge_sha: null,
      last_check_at: null,
      next_attempt_at: null,
      error_code: null,
      error_message: null,
      idempotency_key: "run-555",
      lease_until: null,
      failure_kind: null,
      check_name: null,
      check_url: null,
      diagnostic_url: null,
      created_by: "local-editor@atlasez.test",
      created_at: "2026-08-30T00:00:00.000Z",
      updated_at: "2026-08-30T00:00:00.000Z",
    };
    const executed: { query: string; values: unknown[] }[] = [];
    class TransientPublicationStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_publication_runs"))
          return { results: [run] as T[] };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_document_revisions"))
          return publicationRevision() as T;
        if (this.query.includes("FROM editorial_documents"))
          return { id: documentId } as T;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith("/pulls/654"))
        return new Response(
          JSON.stringify({
            number: 654,
            state: "open",
            user: { login: "publisher-bot" },
            head: { sha: "transient-head" },
            draft: false,
            mergeable_state: "clean",
          }),
        );
      if (url.includes("/check-runs?"))
        return new Response(
          JSON.stringify({
            check_runs: [
              {
                id: 654,
                name: "content-check",
                status: "completed",
                conclusion: "timed_out",
                html_url:
                  "https://github.com/Atlasez/Atlasez01/actions/runs/654",
                details_url:
                  "https://github.com/Atlasez/Atlasez01/actions/runs/654/job/765",
              },
            ],
          }),
        );
      if (url.endsWith("/check-runs/654"))
        return new Response(
          JSON.stringify({ output: { summary: "CI verify" } }),
        );
      if (url.endsWith("/check-runs/654/annotations?per_page=50"))
        return new Response(JSON.stringify([]));
      if (url.endsWith("/actions/jobs/765/logs"))
        return new Response(
          "2026-08-30T00:00:00.000Z ##[group]Run node scripts/validate-content.mjs\n" +
            "2026-08-30T00:00:01.000Z コンテンツ検証エラー: 1件\n" +
            "2026-08-30T00:00:01.000Z  - /home/runner/work/Atlasez01/Atlasez01/src/content/articles/jpn/mathematics/test.md: 存在しない概念 example.category.concept を参照\n",
        );
      throw new Error(`Unexpected GitHub request: ${url}`);
    });
    const pending: Promise<unknown>[] = [];
    try {
      await worker.scheduled(
        { cron: "*/1 * * * *" },
        {
          ...emptyEnv,
          GITHUB_PUBLISH_TOKEN: "test-token",
          REPORTS: {
            ...emptyEnv.REPORTS,
            prepare: (query: string) =>
              new TransientPublicationStatement(query),
          },
        } as never,
        { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
      );
      await Promise.all(pending);

      expect(requests.some((url) => url.includes("/check-runs?"))).toBe(true);
      const publicationUpdates = executed.filter((entry) =>
        entry.query.includes("UPDATE editorial_publication_runs"),
      );
      expect(
        publicationUpdates.some(
          (entry) =>
            entry.values.includes("retry_wait") &&
            entry.values.includes("ci") &&
            entry.values.includes("ci_transient_failure") &&
            entry.values.some(
              (value) =>
                value ===
                "https://github.com/Atlasez/Atlasez01/actions/runs/654/job/765",
            ),
        ),
      ).toBe(true);
      expect(
        publicationUpdates.some(
          (entry) =>
            entry.values.includes(
              "src/content/articles/jpn/mathematics/test.md",
            ) &&
            entry.values.includes("node scripts/validate-content.mjs") &&
            entry.values.includes(
              "記事の概念IDを、運営サイトで登録済みの概念IDへ修正して保存し、公開処理を再試行してください。",
            ),
        ),
      ).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops a publication run when its article snapshot is stale", async () => {
    const documentId = "66666666-6666-4666-8666-666666666666";
    const run = {
      id: "77777777-7777-4777-8777-777777777777",
      document_id: documentId,
      action: "publish" as const,
      state: "checks_pending" as const,
      snapshot_version_id: publicationVersionId,
      attempt: 0,
      pull_request_number: 321,
      pull_request_url: "https://github.com/Atlasez/Atlasez01/pull/321",
      branch: "editorial/published-stale",
      head_sha: null,
      merge_sha: null,
      last_check_at: null,
      next_attempt_at: null,
      error_code: null,
      error_message: null,
      idempotency_key: "stale-run",
      lease_until: null,
      failure_kind: null,
      check_name: null,
      check_url: null,
      diagnostic_url: null,
      preflight_run_id: null,
      preflight_requested_at: null,
      snapshot_updated_at: "2026-08-30T00:00:00.000Z",
      snapshot_hash: "hash-of-an-older-version",
      created_by: "local-editor@atlasez.test",
      created_at: "2026-08-30T00:00:00.000Z",
      updated_at: "2026-08-30T00:00:00.000Z",
    };
    const document = {
      id: documentId,
      subject: "mathematics",
      category: "overview",
      locale: "ja",
      slug: "stale-article",
      title: "更新済み記事",
      summary: "概要",
      concept_id: "mathematics.overview.stale",
      body: "新しい本文",
      article_references: "[]",
      latex_engine: "katex" as const,
      status: "approved" as const,
      updated_at: "2026-08-30T00:01:00.000Z",
    };
    const executed: { query: string; values: unknown[] }[] = [];
    class StalePublicationStatement extends EmptyStatement {
      private values: unknown[] = [];

      bind(...values: unknown[]) {
        super.bind(...values);
        this.values = values;
        return this;
      }

      async all<T>() {
        if (this.query.includes("FROM editorial_publication_runs"))
          return { results: [run] as T[] };
        return { results: [] as T[] };
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_document_revisions"))
          return publicationRevision({
            ...document,
            updated_at: "2026-08-30T00:00:00.000Z",
            title: "保存済みの古い版",
            body: "古い本文",
          }) as T;
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (this.query.includes("FROM editorial_publication_runs"))
          return { document_id: documentId } as T;
        return null as T | null;
      }

      async run() {
        executed.push({ query: this.query, values: this.values });
        return { meta: { changes: 1 } };
      }
    }
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      requests.push(String(input));
      throw new Error("GitHub should not be called for a stale run");
    });
    const pending: Promise<unknown>[] = [];
    try {
      await worker.scheduled(
        { cron: "*/1 * * * *" },
        {
          ...emptyEnv,
          REPORTS: {
            ...emptyEnv.REPORTS,
            prepare: (query: string) => new StalePublicationStatement(query),
          },
        } as never,
        { waitUntil: (promise: Promise<unknown>) => pending.push(promise) },
      );
      await Promise.all(pending);
      expect(requests).toHaveLength(0);
      expect(
        executed.some((entry) =>
          entry.values.includes("publication_version_unavailable"),
        ),
      ).toBe(true);
      expect(
        executed.some((entry) => entry.values.includes("needs_operator")),
      ).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("does not change feedback assignments for archived articles", async () => {
    const documentId = "55555555-5555-4555-8555-555555555555";
    const document = {
      subject: "mathematics",
      status: "in-review",
      publication_review_stage: null,
      title: "アーカイブ済みの記事",
      created_by: "local-editor@atlasez.test",
      archived_at: "2026-08-30T00:00:00.000Z",
    };
    let batchCalled = false;
    class ArchivedAssignmentStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ArchivedAssignmentStatement(query),
        batch: async () => {
          batchCalled = true;
          return [];
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: ["*"] }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "アーカイブ中の記事のフィードバック担当者は変更できません。先に一覧から復元してください。",
    });
    expect(batchCalled).toBe(false);
  });

  it("guards feedback assignment writes if an article is archived after it is read", async () => {
    const documentId = "66666666-6666-4666-8666-666666666666";
    const document = {
      subject: "mathematics",
      status: "in-review",
      publication_review_stage: null,
      title: "フィードバック中の記事",
      created_by: "local-editor@atlasez.test",
      archived_at: null,
    };
    const batchQueries: string[] = [];
    class ConcurrentAssignmentStatement extends EmptyStatement {
      get queryText() {
        return this.query;
      }

      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        if (
          this.query.includes("SELECT 1 AS found FROM report_admin_permissions")
        )
          return { found: 1 } as T;
        return null as T | null;
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ConcurrentAssignmentStatement(query),
        batch: async (statements: ConcurrentAssignmentStatement[]) => {
          batchQueries.push(
            ...statements.map((statement) => statement.queryText),
          );
          return [
            { meta: { changes: 0 } },
            ...statements.slice(1).map(() => ({ meta: { changes: 0 } })),
          ];
        },
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/review-requests/${documentId}`,
        {
          method: "PATCH",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: JSON.stringify({ reviewerEmails: ["reviewer@example.com"] }),
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    expect(batchQueries[0]).toContain("archived_at IS NULL");
    expect(batchQueries.slice(1)).toHaveLength(5);
    const recipientDeleteIndex = batchQueries.findIndex((query) =>
      query.includes("DELETE FROM editorial_review_assignment_recipients"),
    );
    const recipientInsertIndex = batchQueries.findIndex((query) =>
      query.includes("INSERT INTO editorial_review_assignment_recipients"),
    );
    const taskLinkInsertIndex = batchQueries.findIndex((query) =>
      query.includes("INSERT INTO editorial_feedback_task_links"),
    );
    expect(recipientDeleteIndex).toBeGreaterThan(0);
    expect(recipientInsertIndex).toBeGreaterThan(recipientDeleteIndex);
    expect(taskLinkInsertIndex).toBeGreaterThan(recipientInsertIndex);
    expect(
      batchQueries
        .slice(1)
        .every((query) => query.includes("archived_at IS NULL")),
    ).toBe(true);
    expect(batchQueries[0]).toContain("editorial_feedback_task_links");
    expect(batchQueries[0]).toContain("assignee_email");
  });

  it("requires an approval request to archive a feedback-stage article", async () => {
    const documentId = "33333333-3333-4333-8333-333333333333";
    const executed: string[] = [];
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      published_version_id: null as string | null,
      publication_review_stage: null as
        "subject-coordinator" | "project-leader" | null,
      scheduled_publish_at: null,
      archived_at: null,
      archived_by: null,
      archive_expires_at: null,
    };
    class ArchiveStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("SELECT id, subject, status, created_by"))
          return document as T;
        return null as T | null;
      }

      async run() {
        executed.push(this.query);
        return { meta: { changes: 1 } };
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ArchiveStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/archive`,
        { method: "POST", headers: { origin: "http://localhost" } },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("承認申請"),
    });
    expect(executed).toEqual([]);

    document.published_version_id = "published-revision";
    executed.length = 0;
    const publishedResponse = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/archive`,
        { method: "POST", headers: { origin: "http://localhost" } },
      ),
      env as never,
    );
    expect(publishedResponse.status).toBe(400);
    expect(executed).toEqual([]);

    document.published_version_id = null;
    document.publication_review_stage = "subject-coordinator";
    executed.length = 0;
    const reviewStageResponse = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/archive`,
        { method: "POST", headers: { origin: "http://localhost" } },
      ),
      env as never,
    );
    expect(reviewStageResponse.status).toBe(400);
    expect(executed).toEqual([]);
  });

  it("does not start publication review for an archived article", async () => {
    const documentId = "44444444-4444-4444-8444-444444444444";
    const document = {
      id: documentId,
      subject: "mathematics",
      status: "in-review",
      created_by: "local-editor@atlasez.test",
      published_at: null,
      publication_review_stage: null,
      archived_at: "2026-08-30T00:00:00.000Z",
    };
    const executed: string[] = [];
    class ArchivedPublicationStatement extends EmptyStatement {
      async first<T>() {
        if (this.query.includes("FROM editorial_documents"))
          return document as T;
        return null as T | null;
      }

      async run() {
        executed.push(this.query);
        return {};
      }
    }
    const env = {
      ...emptyEnv,
      REPORTS: {
        ...emptyEnv.REPORTS,
        prepare: (query: string) => new ArchivedPublicationStatement(query),
      },
    };
    const response = await worker.fetch(
      new Request(
        `http://localhost/api/admin/editor/documents/${documentId}/publication-review`,
        {
          method: "POST",
          headers: {
            origin: "http://localhost",
            "content-type": "application/json",
          },
          body: "{}",
        },
      ),
      env as never,
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error:
        "アーカイブ中の原稿は公開審査へ進められません。先に一覧から復元してください。",
    });
    expect(executed).toEqual([]);
  });
});
