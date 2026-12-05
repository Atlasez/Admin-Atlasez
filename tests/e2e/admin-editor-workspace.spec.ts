import { expect, test, type Page } from "../helpers/verification-test";
import * as Y from "yjs";

const editorDocumentListRoute = /\/api\/admin\/editor\/documents(?:\?.*)?$/;

const documentItem = {
  id: "doc-1",
  source_article_id: null,
  subject: "mathematics",
  category: "group-theory",
  locale: "ja",
  slug: "group-definition",
  title: "群の定義",
  summary: "群の定義を説明します。",
  concept_id: "math.group-theory.group-definition",
  body: "## 群\n\n群の本文です。",
  writing_memo: "参考文献を確認する",
  latex_engine: "uplatex",
  status: "draft",
  created_by: "alice@example.com",
  updated_by: "alice@example.com",
  created_at: "2026-08-20T00:00:00.000Z",
  updated_at: "2026-08-20T00:00:00.000Z",
  reviewed_at: null,
  published_at: null,
};

const comments = [
  {
    id: "comment-1",
    parent_comment_id: null,
    body: "@Bob 定義を確認してください。",
    created_by: "alice@example.com",
    author_display_name: "Alice",
    created_at: "2026-08-20T00:00:00.000Z",
    selection_start: null,
    selection_end: null,
    selection_text: null,
    selections: [],
    tags: ["定義不足"],
    acknowledged_at: "2026-08-20T01:00:00.000Z",
    acknowledged_by: "alice@example.com",
    acknowledged_by_emails: ["alice@example.com"],
    unacknowledged_by_emails: ["bob@example.com"],
    resolved_at: null,
    resolved_by: null,
    action_actor_counts: {
      acknowledge: [
        {
          actor_email: "alice@example.com",
          actor_display_name: "Alice",
          count: 1,
        },
      ],
      unacknowledge: [
        { actor_email: "bob@example.com", actor_display_name: "Bob", count: 1 },
      ],
    },
  },
  {
    id: "reply-1",
    parent_comment_id: "comment-1",
    body: "確認しました。",
    created_by: "bob@example.com",
    author_display_name: "Bob",
    created_at: "2026-08-20T01:10:00.000Z",
    selection_start: null,
    selection_end: null,
    selection_text: null,
    selections: [],
    tags: ["根拠確認"],
    acknowledged_at: null,
    acknowledged_by: null,
    acknowledged_by_emails: [],
    unacknowledged_by_emails: [],
    action_actor_counts: {
      acknowledge: [
        {
          actor_email: "carol@example.com",
          actor_display_name: "Carol",
          count: 1,
        },
      ],
      unacknowledge: [],
    },
    resolved_at: null,
    resolved_by: null,
  },
];

async function mockAdminApi(
  page: Page,
  scope = {
    email: "alice@example.com",
    subjects: ["mathematics"],
    isManager: true,
  },
  document: Record<string, unknown> = documentItem,
  feedbackRequests: Record<string, unknown>[] = [],
) {
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    let payload: unknown = {};
    if (url.pathname === "/api/admin/editor/documents") {
      payload = {
        documents: [document],
        mentionNames: ["Alice", "Bob"],
        scope,
      };
    } else if (url.pathname === "/api/admin/editor/taxonomy") {
      payload = { catalog: [] };
    } else if (url.pathname === "/api/admin/editor/documents/doc-1") {
      payload = { document, comments };
    } else if (url.pathname === "/api/admin/article-reports") {
      const articleId = url.searchParams.get("articleId");
      payload = {
        reports:
          articleId === document.source_article_id
            ? [
                {
                  id: "report-1",
                  article_title: "群の定義",
                  article_id: articleId,
                  report_type: "error",
                  details: `本文の不等式 x < 0 を確認してください。\nhttps://${"a".repeat(120)}.example/path`,
                  status: "new",
                  created_at: "2026-08-20T00:00:00.000Z",
                },
              ]
            : [],
        pagination: { limit: 200, hasMore: false, nextCursor: null },
      };
    } else if (url.pathname.endsWith("/assets")) {
      payload = { assets: [] };
    } else if (url.pathname === "/api/admin/personal-workspace") {
      payload = { privateNote: "", updatedAt: null };
    } else if (url.pathname.endsWith("/revisions")) {
      payload = { revisions: [], feedbackRequests };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });
}

async function useReviewPane(page: Page) {
  await page.addInitScript(() => {
    const visible = ["writing", "preview", "review"];
    localStorage.setItem(
      "atlasez-editor-pane-layout",
      JSON.stringify({ visible, rows: [visible] }),
    );
  });
}

async function openMetadataDialog(page: Page) {
  await expect(
    page.locator('[data-editor-workspace][data-editor-initialized="true"]'),
  ).toBeVisible();
  const settings = page.locator("[data-metadata]");
  const button = page.locator("[data-open-metadata-dialog]");
  if ((await settings.getAttribute("open")) === null) {
    await settings.locator(":scope > summary").click();
  }
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator("[data-metadata-dialog]")).toBeVisible();
}

test("E-5: 記事設定には担当分野だけを表示する", async ({ page }) => {
  await mockAdminApi(page, {
    email: "alice@example.com",
    subjects: ["mathematics"],
    isManager: false,
  });
  await page.goto("./admin/editor/?new=1", { waitUntil: "domcontentloaded" });

  const subject = page.locator('select[name="subject"]');
  await expect(subject).toBeVisible();
  await expect(subject).toHaveValue("mathematics");
  await expect(subject.locator("option")).toHaveCount(1);
  await expect(subject.locator("option")).toHaveText("数学");

  const settings = page.locator("details.metadata");
  const personalNotebook = page.locator("details.personal-notebook");
  await expect(settings.locator(":scope > summary")).toContainText("記事設定");
  await expect(personalNotebook.locator("summary")).toHaveText("自分用メモ帳");
  await settings.locator(":scope > summary").click();
  await expect(settings).not.toHaveAttribute("open", "");
  await personalNotebook.locator("summary").click();
  await expect(personalNotebook).toHaveAttribute("open", "");
});

test("記事の詳細設定は必要なときだけポップアップで表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  await expect(page.locator("[data-metadata-dialog]")).toBeHidden();
  await expect(page.getByText("上級者向け")).toHaveCount(0);
  await openMetadataDialog(page);
  await expect(page.locator('[name="slug"]')).toBeVisible();
  await expect(page.locator(".concept-id-advanced summary")).toHaveText(
    "概念IDを確認・編集",
  );
  await page.locator("[data-close-metadata-dialog]").click();
  await expect(page.locator("[data-metadata-dialog]")).toBeHidden();
});

test("記事タイトルを強調し、詳細設定の長い値を折り返す", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await openMetadataDialog(page);

  const titleStyle = await page
    .locator(".metadata-title input")
    .evaluate((input) => {
      const style = getComputedStyle(input);
      const field = input.closest(".metadata-title");
      return {
        fontSize: Number.parseFloat(style.fontSize),
        fontWeight: Number(style.fontWeight),
        gridColumn: field ? getComputedStyle(field).gridColumn : "",
      };
    });
  expect(titleStyle.fontSize).toBeGreaterThan(14);
  expect(titleStyle.fontWeight).toBeGreaterThanOrEqual(600);
  expect(titleStyle.gridColumn).toBe("1 / -1");

  await page.locator(".concept-id-advanced summary").click();
  await page
    .locator('[name="conceptId"]')
    .fill(`kanji.nature.${"x".repeat(150)}`);
  const previewLayout = await page
    .locator(".concept-id-preview")
    .evaluate((preview) => ({
      overflowWrap: getComputedStyle(preview).overflowWrap,
      clientWidth: preview.clientWidth,
      scrollWidth: preview.scrollWidth,
    }));
  expect(previewLayout.overflowWrap).toBe("anywhere");
  expect(previewLayout.clientWidth).toBeGreaterThan(0);
  expect(previewLayout.scrollWidth).toBeLessThanOrEqual(
    previewLayout.clientWidth + 1,
  );
});

test("削除は記事編集画面から申請し、申請中は公開・審査操作を止める", async ({
  page,
}) => {
  await mockAdminApi(page, undefined, {
    ...documentItem,
    current_version_id: "version-1",
  });
  let requested = false;
  let submittedReason = "";
  await page.route(
    "**/api/admin/editor/documents/doc-1/deletion-request",
    async (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { reason?: string };
        submittedReason = body.reason ?? "";
        requested = true;
        await route.fulfill({
          json: {
            ok: true,
            request: {
              id: "request-1",
              requested_version_id: "version-1",
              requested_by: "alice@example.com",
              status: "pending",
            },
          },
        });
        return;
      }
      await route.fulfill({
        json: {
          request: requested
            ? {
                id: "request-1",
                requested_version_id: "version-1",
                requested_by: "alice@example.com",
                status: "pending",
              }
            : null,
          canRequest: true,
          deleted: false,
        },
      });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  const requestButton = page.locator("[data-request-deletion]");
  await expect(requestButton).toBeVisible();
  await requestButton.click();
  const dialog = page.locator("[data-deletion-request-dialog]");
  await dialog.locator("[data-deletion-request-reason]").fill("重複記事のため");
  await dialog.locator("[data-deletion-request-submit]").click();

  await expect(page.locator("[data-deletion-request-state]")).toContainText(
    "削除申請中です",
  );
  await expect(requestButton).toBeDisabled();
  await expect(page.locator("[data-publish-document]")).toBeDisabled();
  await expect(page.locator("[data-request-review]")).toBeDisabled();
  expect(requested).toBe(true);
  expect(submittedReason).toBe("重複記事のため");
});

test("削除申請中に版を保存すると申請が無効になり編集操作を再開できる", async ({
  page,
}) => {
  const savedDocument = { ...documentItem, current_version_id: "version-1" };
  await mockAdminApi(page, undefined, savedDocument);
  let requested = false;
  let currentVersionId = "version-1";
  let patchCount = 0;
  let deletionRequestStateLoads = 0;
  await page.route(
    "**/api/admin/editor/documents/doc-1/deletion-request",
    async (route) => {
      if (route.request().method() === "POST") {
        requested = true;
        await route.fulfill({
          json: {
            ok: true,
            request: {
              id: "request-1",
              requested_version_id: "version-1",
              requested_by: "alice@example.com",
              status: "pending",
            },
          },
        });
        return;
      }
      deletionRequestStateLoads += 1;
      const stale = requested && currentVersionId !== "version-1";
      await route.fulfill({
        json: {
          request: requested
            ? {
                id: "request-1",
                requested_version_id: "version-1",
                requested_by: "alice@example.com",
                status: stale ? "stale" : "pending",
                decision_reason: stale ? "申請後に版が更新されました。" : "",
              }
            : null,
          canRequest: true,
          deleted: false,
        },
      });
    },
  );
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patchCount += 1;
    Object.assign(savedDocument, route.request().postDataJSON());
    currentVersionId = "version-2";
    savedDocument.current_version_id = currentVersionId;
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-11-23T00:00:00.000Z" },
    });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("[data-request-deletion]").click();
  await page.locator("[data-deletion-request-submit]").click();
  await expect(page.locator("[data-request-review]")).toBeDisabled();

  await page.locator("details.metadata > summary").click();
  await page.locator('[name="title"]').fill("群の定義・更新");
  await expect.poll(() => patchCount).toBe(1);
  await expect.poll(() => deletionRequestStateLoads).toBeGreaterThanOrEqual(3);
  await expect(page.locator("[data-deletion-request-state]")).toContainText(
    "申請後に版が更新されました。",
  );
  await expect(page.locator("[data-request-deletion]")).toHaveText(
    "削除を再申請",
  );
  await expect(page.locator("[data-request-review]")).toBeEnabled();
});

test("記事編集画面で該当記事の問題報告を確認できる", async ({ page }) => {
  const sourceArticleId = "ja-mathematics-group-definition";
  await mockAdminApi(
    page,
    {
      email: "alice@example.com",
      subjects: ["mathematics"],
      isManager: true,
    },
    { ...documentItem, source_article_id: sourceArticleId },
  );
  await page.goto("./admin/editor/?document=doc-1");

  const reports = page.locator("[data-article-reports]");
  await reports.locator(":scope > summary").click();
  await expect(reports.locator("[data-article-report-count]")).toHaveText(
    "1件",
  );
  await expect(reports.locator(".article-report-card")).toContainText("未確認");
  await expect(reports.locator(".article-report-card")).toContainText(
    "本文の不等式 x < 0 を確認してください。",
  );
  const reportDetails = reports.locator(".article-report-card p");
  await expect(reportDetails).toHaveCSS("white-space", "pre-wrap");
  await expect(reportDetails).toHaveCSS("overflow-wrap", "anywhere");
  await expect(reports.locator("[data-article-report-manage]")).toHaveAttribute(
    "href",
    `/admin/reports/?articleId=${sourceArticleId}`,
  );
});

test("目次ページを廃止し、新規記事作成は直接開始する", async ({ page }) => {
  await mockAdminApi(page);
  const removedPage = await page.goto("./admin/editor/outline/");
  expect(removedPage?.status()).toBe(404);

  await page.goto("./admin/editor/?new=1&from=articles");
  await expect(page.locator("[data-document-form]")).toBeVisible();
  await expect(page.locator('input[name="title"]')).toHaveValue("");
  await expect(page.locator("[data-new-document-choice]")).toHaveCount(0);
  await expect(page.getByText("学習サイトの目次", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: /目次/ })).toHaveCount(0);

  await page.goto("./admin/editor/");
  await page.getByRole("button", { name: "新規原稿を作成" }).click();
  await expect(page.locator("[data-document-form]")).toBeVisible();
  await expect(page.locator('input[name="title"]')).toHaveValue("");
});

test("分野情報APIの失敗時は読み込み中を残さず、再試行で表示を復旧する", async ({
  page,
}, testInfo) => {
  let taxonomyFailed = false;
  await page.route("**/api/admin/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/admin/genre-overviews") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          members: [],
          overviews: [],
          editableSubjects: [],
          canEditAll: true,
          scope: { coordinatorSubjects: ["*"] },
        }),
      });
      return;
    }
    if (pathname === "/api/admin/genre-role-catalog") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ catalog: [], assignments: [] }),
      });
      return;
    }
    if (pathname === "/api/admin/editor/taxonomy") {
      if (!taxonomyFailed) {
        taxonomyFailed = true;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "分野データを読み込めませんでした。" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          catalog: [
            {
              id: "subject-information",
              kind: "subject",
              subject_slug: "",
              slug: "information",
              name: "情報",
              description: "",
              sort_order: 10,
              status: "active",
              publication_status: "preparing",
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });

  await page.goto("./admin/genre-roles/?project=atlas");
  const retryNotice = page.locator("[data-admin-load-error]");
  await expect(retryNotice).toBeVisible();
  await expect(page.locator("[data-genre-roles]")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator("[data-content]")).toContainText(
    "分野データを読み込めませんでした。",
  );
  await expect(page.locator("[data-taxonomy-content]")).toContainText(
    "再試行してください。",
  );
  await expect(page.locator("[data-taxonomy-content]")).not.toContainText(
    "読み込み中",
  );
  await expect(page.locator("[data-genre-roles] .loading")).toHaveCount(0);
  await expect(page.locator("[data-catalog-select]")).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("genre-roles-load-error.png"),
    fullPage: true,
  });

  await retryNotice.getByRole("button", { name: "再試行" }).click();
  await expect(retryNotice).toBeHidden();
  await expect(page.locator("[data-taxonomy-content]")).toContainText("情報");
  await expect(page.locator("[data-catalog-select]")).toBeEnabled();
  await expect(page.locator("[data-genre-roles]")).toHaveAttribute(
    "data-admin-load-state",
    "ready",
  );
  await expect(page.locator("[data-genre-roles] .loading")).toHaveCount(0);
});

test("分野・カテゴリを管理し、新規原稿の選択肢へ反映する", async ({
  page,
}, testInfo) => {
  const taxonomy: Array<Record<string, unknown>> = [];
  let sequence = 0;
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/editor/taxonomy") {
      if (request.method() === "POST") {
        const body = JSON.parse(request.postData() ?? "{}");
        const kind = body.kind as string;
        const subject = kind === "category" ? String(body.subject ?? "") : "";
        const slug = String(body.slug ?? "") || `${kind}-${++sequence}`;
        taxonomy.push({
          id: slug,
          kind,
          subject_slug: subject,
          slug,
          name: body.name,
          description: body.description ?? "",
          sort_order: Number(body.sortOrder ?? 0),
          status: "active",
        });
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            kind,
            subject,
            slug,
            name: body.name,
          }),
        });
        return;
      }
      if (request.method() === "PATCH") {
        const body = JSON.parse(request.postData() ?? "{}");
        if (body.action === "reorder" && Array.isArray(body.items)) {
          for (const item of body.items) {
            const entry = taxonomy.find(
              (candidate) => candidate.id === item.id,
            );
            if (entry) entry.sort_order = Number(item.sortOrder ?? 0);
          }
        }
        if (body.action === "update" && body.id) {
          const entry = taxonomy.find((candidate) => candidate.id === body.id);
          if (entry) {
            entry.name = body.name ?? entry.name;
            entry.slug = body.slug ?? entry.slug;
            entry.description = body.description ?? entry.description;
          }
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ catalog: taxonomy }),
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          documents: [],
          scope: { subjects: [], isManager: true },
        }),
      });
      return;
    }
    if (url.pathname === "/api/admin/genre-overviews") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          members: [
            {
              email: "manager@example.com",
              display_name: "運営担当",
              role: "manager",
            },
          ],
          overviews: [],
          editableSubjects: [],
          canEditAll: true,
          scope: { coordinatorSubjects: ["*"] },
        }),
      });
      return;
    }
    if (url.pathname === "/api/admin/genre-role-catalog") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ catalog: [], assignments: [] }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({}),
    });
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("./admin/genre-roles/?project=atlas");
  await expect(
    page.getByRole("link", { name: "運営者・担当分野管理" }),
  ).toHaveCount(0);
  await expect(page.locator("[data-content]")).not.toContainText("運営統括");
  const taxonomyForm = page.locator("[data-taxonomy-form]");
  const managementFormWidths = await page
    .locator(".management-tools")
    .evaluate((tools) => {
      const forms = [...tools.querySelectorAll("form")];
      return {
        catalog: forms[0]?.getBoundingClientRect().width ?? 0,
        taxonomy: forms[2]?.getBoundingClientRect().width ?? 0,
      };
    });
  expect(managementFormWidths.taxonomy).toBeGreaterThan(
    managementFormWidths.catalog * 1.8,
  );
  await taxonomyForm.locator('select[name="kind"]').selectOption("subject");
  await taxonomyForm.locator('input[name="name"]').fill("情報");
  await taxonomyForm.getByRole("button", { name: "追加" }).click();
  await expect(taxonomyForm.locator("[data-taxonomy-message]")).toHaveText(
    /追加しました/,
  );

  await taxonomyForm.locator('select[name="kind"]').selectOption("category");
  await taxonomyForm
    .locator('select[name="subject"]')
    .selectOption("subject-1");
  await taxonomyForm.locator('input[name="name"]').fill("機械学習");
  await taxonomyForm.getByRole("button", { name: "追加" }).click();
  await expect(page.getByText("機械学習", { exact: true })).toBeVisible();
  await taxonomyForm.locator('select[name="kind"]').selectOption("category");
  await taxonomyForm
    .locator('select[name="subject"]')
    .selectOption("subject-1");
  await taxonomyForm.locator('input[name="name"]').fill("統計学");
  await taxonomyForm.getByRole("button", { name: "追加" }).click();
  await expect(page.getByText("統計学", { exact: true })).toBeVisible();
  const taxonomyFilter = page.locator("[data-taxonomy-filter]");
  await expect(taxonomyFilter).toBeVisible();
  await expect(taxonomyFilter.locator('option[value="subject-1"]')).toHaveCount(
    1,
  );
  await taxonomyFilter.selectOption("subject-1");
  await expect(page).toHaveURL(/taxonomySubject=subject-1/);
  await expect(
    page.locator("[data-taxonomy-content] .taxonomy-lane"),
  ).toHaveCount(1);
  await expect(page.locator("[data-taxonomy-content]")).toContainText(
    "機械学習",
  );
  await page.reload();
  await expect(taxonomyFilter).toHaveValue("subject-1");
  await expect(
    page.locator("[data-taxonomy-content] .taxonomy-lane"),
  ).toHaveCount(1);
  await taxonomyFilter.selectOption("");
  await expect(
    page.locator("[data-taxonomy-content] .taxonomy-lane"),
  ).not.toHaveCount(0);
  const taxonomyLayout = await page
    .locator("[data-taxonomy-content]")
    .evaluate((root) => {
      const lanes = [...root.querySelectorAll<HTMLElement>(".taxonomy-lane")];
      const categories = [
        ...root.querySelectorAll<HTMLElement>(".taxonomy-category"),
      ];
      return {
        maxLaneHeight: Math.max(
          ...lanes.map((lane) => lane.getBoundingClientRect().height),
        ),
        maxCategoryHeight: Math.max(
          ...categories.map(
            (category) => category.getBoundingClientRect().height,
          ),
        ),
        minCategoryMetaWidth: Math.min(
          ...categories.map(
            (category) =>
              category
                .querySelector<HTMLElement>(".taxonomy-category__label")
                ?.getBoundingClientRect().width ?? 0,
          ),
        ),
      };
    });
  expect(taxonomyLayout.maxLaneHeight).toBeLessThan(600);
  expect(taxonomyLayout.maxCategoryHeight).toBeLessThan(130);
  expect(taxonomyLayout.minCategoryMetaWidth).toBeGreaterThan(100);
  await page.screenshot({
    path: testInfo.outputPath("genre-roles-fixed.png"),
    fullPage: true,
  });
  // タイトルをクリックすると、カード内で表示名をすぐ編集できる。
  const quickEdit = page.locator(
    '[data-inline-edit-taxonomy][aria-label="機械学習の表示名を編集"]',
  );
  await quickEdit.click();
  const quickEditor = page.locator('[data-taxonomy-editor="category-2"]');
  await expect(quickEditor).toBeVisible();
  await quickEditor.locator('input[name="name"]').fill("機械学習（基礎）");
  await quickEditor.getByRole("button", { name: "保存" }).click();
  await expect(
    page.getByText("機械学習（基礎）", { exact: true }),
  ).toBeVisible();
  // ドラッグ中のポインター位置（カード下半分）どおりに、後ろへ挿入される。
  const waitForReorderSave = () =>
    page.waitForResponse((response) => {
      const request = response.request();
      if (
        request.method() !== "PATCH" ||
        !response.url().includes("/api/admin/editor/taxonomy")
      ) {
        return false;
      }
      try {
        return request.postDataJSON()?.action === "reorder";
      } catch {
        return false;
      }
    });
  const reorderSaves = Promise.all([
    waitForReorderSave(),
    waitForReorderSave(),
  ]);
  const dragPosition = await page.evaluate(() => {
    const source = document.querySelector<HTMLElement>(
      '[data-taxonomy-id="category-2"]',
    );
    const target = document.querySelector<HTMLElement>(
      '[data-taxonomy-id="category-3"]',
    );
    if (!source || !target) throw new Error("カテゴリカードが見つかりません。");
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer }),
    );
    const rect = target.getBoundingClientRect();
    const clientY = rect.top + rect.height * 0.75;
    target.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, clientY, dataTransfer }),
    );
    target.dispatchEvent(
      new DragEvent("drop", { bubbles: true, clientY, dataTransfer }),
    );
    source.dispatchEvent(
      new DragEvent("dragend", { bubbles: true, dataTransfer }),
    );
    return {
      position: target.dataset.dropPosition ?? "",
      order: [
        ...document.querySelectorAll<HTMLElement>(
          "[data-taxonomy-content] .taxonomy-card",
        ),
      ].map((item) => item.dataset.taxonomyId),
    };
  });
  expect(dragPosition.position).toBe("after");
  expect(dragPosition.order).toEqual(["category-3", "category-2"]);
  await reorderSaves;
  // 並び順は画面内のDOMだけでなく、再読み込み後もAPIから復元される。
  await page.reload();
  await expect(
    page.locator("[data-taxonomy-content] .taxonomy-card").nth(0),
  ).toContainText("統計学");

  await page.goto("./admin/editor/?new=1");
  const editorSubject = page.locator('select[name="subject"]');
  const editorCategory = page.locator('select[name="category"]');
  await expect(page.locator("[data-document-form]")).toBeVisible();
  await expect(editorSubject.locator('option[value="subject-1"]')).toHaveText(
    "情報",
  );
  await editorSubject.selectOption("subject-1");
  await expect(editorCategory.locator('option[value="category-2"]')).toHaveText(
    "機械学習（基礎）",
  );
  await expect(page.getByRole("link", { name: "目次を開く" })).toHaveCount(0);
  await expect(page.getByText("目次から作成", { exact: true })).toHaveCount(0);
  await expect(page.getByText("学習サイトの目次", { exact: true })).toHaveCount(
    0,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./admin/genre-roles/?project=atlas");
  await expect(page.locator("[data-taxonomy-filter]")).toBeVisible();
  const mobileOverflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBe(false);
  await page.screenshot({
    path: testInfo.outputPath("genre-roles-fixed-mobile.png"),
    fullPage: true,
  });
});

test("タスク管理の完了チェックボックスはコンパクトなサイズで表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/operations/?project=atlas");
  const taskCheckbox = page.locator("[data-task-show-completed]");
  const taskBox = await taskCheckbox.boundingBox();
  expect(taskBox?.width).toBeLessThanOrEqual(20);
  expect(taskBox?.height).toBeLessThanOrEqual(20);
});

test("既存記事では設定を要約表示し、本文までの占有高を抑える", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1367, height: 768 });
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");

  const settings = page.locator("details.metadata");
  await expect(settings).not.toHaveAttribute("open", "");
  await expect(page.locator("[data-metadata-summary]")).toContainText("数学");
  const collapsed = await page.evaluate(() => ({
    toolbar: document
      .querySelector(".document-toolbar")
      ?.getBoundingClientRect().height,
    settings: document.querySelector(".metadata")?.getBoundingClientRect()
      .height,
    toolbarJustifyContent: getComputedStyle(
      document.querySelector(".toolbar-actions")!,
    ).justifyContent,
    documentActionsJustifyContent: getComputedStyle(
      document.querySelector(".document-actions")!,
    ).justifyContent,
  }));
  expect(collapsed.toolbar).toBeLessThan(115);
  expect(collapsed.settings).toBeLessThan(55);
  expect(["flex-start", "flow-start"]).toContain(
    collapsed.toolbarJustifyContent,
  );
  expect(["flex-start", "flow-start"]).toContain(
    collapsed.documentActionsJustifyContent,
  );

  await settings.locator(":scope > summary").click();
  await expect(settings).toHaveAttribute("open", "");
  expect(
    await settings.evaluate(
      (element) => element.getBoundingClientRect().height,
    ),
  ).toBeLessThan(390);
});

test("公開前テスト機能は入力を確認し、保存・公開APIを呼ばない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");
  const testTools = page.locator(".editor-test-tools");
  await expect(testTools).not.toHaveAttribute("open", "");
  await testTools.locator(":scope > summary").click();
  await expect(page.locator("[data-run-editorial-preflight]")).toBeVisible();
  await expect(page.locator("[data-preview]")).toHaveAttribute(
    "data-preview-status",
    "ready",
  );

  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method()) &&
      request.url().includes("/api/admin/")
    ) {
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    }
  });
  await page.locator("[data-run-editorial-preflight]").click();

  const dialog = page.locator("[data-editorial-preflight]");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("入力内容の確認（試験）");
  await expect(dialog).toContainText("保存・公開・通信を行いません");
  await expect(
    dialog.locator("[data-editorial-preflight-summary]"),
  ).toContainText("確認事項なし");
  expect(writes).toEqual([]);
});

test("個別記事を開いたときは未選択用の開始パネルを表示しない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");
  await expect(page.locator("[data-document-form]")).toBeVisible();
  await expect(page.locator("[data-editor-empty]")).toBeHidden();
});

test("個別記事の読み込み失敗時も未選択画面を誤表示しない", async ({ page }) => {
  await mockAdminApi(page);
  await page.route(editorDocumentListRoute, async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "原稿一覧を読み込めませんでした。" }),
    });
  });
  await page.goto("./admin/editor/?document=doc-1");
  await expect(page.locator("[data-editor-empty]")).toBeHidden();
  await expect(page.locator("[data-import-source]")).toHaveCount(0);
  await expect(page.locator("[data-admin-load-error]")).toBeVisible();
});

test("記事読み込み中の表示は編集パネル中央に固定される", async ({ page }) => {
  await mockAdminApi(page);
  await page.route(editorDocumentListRoute, async (route) => {
    // Keep the request pending long enough to observe the reserved loading
    // layout even on a fast CI runner. `page.goto` below only waits for the
    // initial document, so the editor-starting marker is guaranteed to be
    // present before the response resolves.
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.fulfill({
      json: {
        documents: [documentItem],
        mentionNames: ["Alice", "Bob"],
        scope: {
          email: "alice@example.com",
          subjects: ["mathematics"],
          isManager: true,
        },
      },
    });
  });
  await page.goto("./admin/editor/?document=doc-1", {
    waitUntil: "domcontentloaded",
  });
  const layout = await page
    .locator(".editor-workspace[data-editor-starting] .editor-panel")
    .evaluate((panel) => {
      const style = getComputedStyle(panel, "::after");
      return {
        panelWidth: panel.getBoundingClientRect().width,
        minHeight: panel.getBoundingClientRect().height,
        display: style.display,
        inset: style.inset,
        transform: style.transform,
        textAlign: style.textAlign,
      };
    });
  expect(layout.panelWidth).toBeGreaterThan(0);
  expect(layout.minHeight).toBeGreaterThanOrEqual(736);
  expect(layout.display).toBe("grid");
  expect(layout.inset).toBe("0px");
  expect(layout.transform).toBe("none");
  expect(layout.textAlign).toBe("center");
});

test("公開操作は処理中の二重送信を防ぐ", async ({ page }) => {
  const approvedDocument = { ...documentItem, status: "approved" };
  await mockAdminApi(page, undefined, approvedDocument);
  let publishRequests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/admin/editor/documents/doc-1/publish"))
      publishRequests += 1;
  });
  await page.goto("./admin/editor/?document=doc-1");
  // 後続の文書取得で公開ボタンが表示されても、初期化前のクリックは
  // ダイアログのイベント登録前に落ちる可能性があるため、編集WSの
  // 初期化完了とボタン表示を待ってから操作する。
  await expect(
    page.locator('[data-editor-workspace][data-editor-initialized="true"]'),
  ).toBeVisible();
  await expect(page.locator("[data-editor-workspace]")).not.toHaveAttribute(
    "data-editor-starting",
    "",
  );
  const publishButton = page.getByRole("button", { name: "公開する" });
  await expect(publishButton).toBeVisible();
  await publishButton.click();
  const confirm = page
    .locator("[data-approval-dialog]")
    .locator("[data-approval-confirm]");
  await expect(confirm).toBeVisible();
  await confirm.click();
  // 公開処理の開始直後に同じ確認イベントが届いても、二重送信を
  // 受け付けないことをDOMイベントで確認する。ダイアログが閉じた後の
  // Locator二重クリックはPlaywrightの待機タイムアウトを招くため使わない。
  await page.locator("[data-approval-dialog]").evaluate((dialog) => {
    const button = dialog.querySelector<HTMLButtonElement>(
      'button[value="yes"]',
    );
    button?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(() => publishRequests).toBe(1);
});

test("記事の初回作成者と編集者アイコンを表示し、プレビューを章単位で折りたためる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-document-creator]")).toHaveText(
    "初回作成者：alice",
  );
  await expect(
    page.locator("[data-document-editors] .document-editor-avatar"),
  ).toHaveCount(1);
  await expect(page.locator(".preview-chapter")).toHaveCount(1);
  await expect(page.locator(".preview-chapter > summary")).toHaveText("群");
  await page.locator(".preview-chapter > summary").click();
  await expect(page.locator(".preview-chapter")).not.toHaveAttribute(
    "open",
    "",
  );
});

for (const [creatorKind, expectedCreator] of [
  ["organization", "Atlasez運営"],
  ["person", "取り込み実行者の個人名"],
] as const) {
  test(`${creatorKind}の作成主体と個人の編集履歴を分けて表示する`, async ({
    page,
  }) => {
    const creator = "取り込み実行者の個人名";
    const latestEditor = "編集担当者";
    const revisionEditor = "以前の編集担当者";
    const document = {
      ...documentItem,
      source_article_id: "mathematics/group-theory/group-definition",
      creator_kind: creatorKind,
      created_by_display_name: creator,
      updated_by: "bob@example.com",
      updated_by_display_name: latestEditor,
      updated_by_avatar_url: "/images/editor-provenance-bob.svg",
    };
    await mockAdminApi(page, undefined, document);
    await page.route("**/api/admin/editor/documents/doc-1/revisions", (route) =>
      route.fulfill({
        json: {
          revisions: [
            {
              id: "revision-previous",
              title: document.title,
              summary: document.summary,
              body: document.body,
              status: document.status,
              saved_by: "carol@example.com",
              saved_by_display_name: revisionEditor,
              saved_by_avatar_url: "/images/editor-provenance-carol.svg",
              saved_at: "2026-08-19T00:00:00Z",
            },
          ],
          feedbackRequests: [],
        },
      }),
    );
    await page.route("**/images/editor-provenance-*.svg", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
      }),
    );
    await page.goto("./admin/editor/?document=doc-1");
    await expect(page.locator("[data-document-creator]")).toHaveText(
      `初回作成者：${expectedCreator}`,
    );
    if (creatorKind === "organization")
      await expect(page.locator("[data-document-creator]")).not.toContainText(
        creator,
      );
    const editors = page.locator("[data-document-editors]");
    await expect(editors.locator(".document-editor-avatar")).toHaveCount(2);
    await expect(editors).toHaveAttribute(
      "aria-label",
      `編集履歴：${latestEditor}、${revisionEditor}`,
    );
    await expect(
      editors.locator(`[aria-label="${latestEditor}が編集"] img`),
    ).toHaveAttribute("src", document.updated_by_avatar_url);
    await expect(
      editors.locator(`[aria-label="${revisionEditor}が編集"] img`),
    ).toHaveAttribute("src", "/images/editor-provenance-carol.svg");
  });
}

test("本文の数式設定とロック操作は必要なときだけ開く", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const mathTools = page.locator("details.writing-tools");
  const lockTools = page.locator("details.editor-lock-bar");
  await expect(mathTools).not.toHaveAttribute("open", "");
  await expect(lockTools).not.toHaveAttribute("open", "");
  await expect(mathTools.locator("[data-insert-math=inline]")).toBeHidden();
  await expect(lockTools.locator("[data-lock-selection]")).toBeHidden();

  await mathTools.locator(":scope > summary").click();
  await expect(mathTools).toHaveAttribute("open", "");
  await expect(mathTools.locator("[data-insert-math=inline]")).toBeVisible();

  await lockTools.locator(":scope > summary").click();
  await expect(lockTools).toHaveAttribute("open", "");
  await expect(lockTools.locator("[data-lock-selection]")).toBeVisible();
});

test("概念名を選ぶと内部IDが自動設定され、利用者はIDを覚えなくてよい", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  await page.locator('select[name="category"]').selectOption("group-theory");
  await openMetadataDialog(page);
  const picker = page.locator("[data-concept-picker]");
  await expect(
    picker.locator('option[value="math.group-theory.group-definition"]'),
  ).toHaveCount(1);
  await picker.selectOption("math.group-theory.group-definition");
  await expect(page.locator('[name="conceptId"]')).toHaveValue(
    "math.group-theory.group-definition",
  );
  await expect(page.locator("[data-concept-id-preview]")).toContainText(
    "内部ID：math.group-theory.group-definition",
  );
  await expect(page.locator(".concept-id-advanced")).not.toHaveAttribute(
    "open",
  );
});

test("新規記事には概念IDを初期値として設定する", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await expect(
    page.locator('[data-editor-workspace][data-editor-initialized="true"]'),
  ).toBeVisible();

  await openMetadataDialog(page);
  const slug = page.locator('[name="slug"]');
  await expect(slug).toHaveValue(/^new-article-[a-z0-9-]+$/);
  const draftSlug = await slug.inputValue();
  expect(draftSlug).toMatch(/^new-article-[a-z0-9-]+$/);
  await expect(page.locator('[name="conceptId"]')).toHaveValue(
    `math.overview.${draftSlug}`,
  );
  await slug.fill("new-definition");
  await expect(page.locator('[name="conceptId"]')).toHaveValue(
    "math.overview.new-definition",
  );
});

test("新しい概念を選ぶと記事と一緒に学習地図へ登録するIDを作成できる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  await page.locator('[name="subject"]').selectOption("mathematics");
  await page.locator('[name="category"]').selectOption("group-theory");
  await page.locator('[name="title"]').fill("群の中心");
  await openMetadataDialog(page);
  await page.locator('[name="slug"]').fill("group-center");
  await page.locator("[data-concept-picker]").selectOption("__new_concept__");

  await expect(page.locator('[name="conceptId"]')).toHaveValue(
    "math.group-theory.group-center",
  );
  await expect(page.locator("[data-register-concept]")).toBeChecked();
  await expect(page.locator('[name="conceptName"]')).toHaveValue("群の中心");
  await expect(
    page.locator("[data-concept-registration-fields]"),
  ).toBeVisible();
  await expect(page.locator("[data-concept-id-preview]")).toContainText(
    "公開PRで学習地図へ追加",
  );
});

test("フィードバック済みは公開審査の承認前に状態選択できない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  await openMetadataDialog(page);
  const status = page.locator('[name="status"]');
  await expect(status).toHaveValue("draft");
  await expect(status.locator('option[value="approved"]')).toHaveAttribute(
    "disabled",
    "",
  );
  await expect(page.locator("[data-status-help]")).toContainText(
    "公開審査で承認されたときに自動で設定",
  );
});

test("未完了の依頼から状態操作へ移動し、完了後に審査ボタンが有効になる", async ({
  page,
}) => {
  const feedbackRequest = {
    task_id: "feedback-task-1",
    title: "フィードバック依頼：記事の確認",
    details: "本文を確認してください。",
    status: "open",
    assignee_email: "alice@example.com",
    created_by: "alice@example.com",
    created_at: "2026-08-28T00:00:00.000Z",
    updated_at: "2026-08-28T00:00:00.000Z",
    participation: {
      started_count: 0,
      started_by: [],
      started_by_me: false,
      can_start: true,
      completion_confirmed_count: 0,
      completion_confirmed_by: [],
      completion_confirmed_by_me: false,
      can_confirm_completion: true,
      completion_rule_label: "担当者兼依頼者本人の確認で完了",
      completion_progress_label: "担当者の確認 0名 / 1名",
    },
    canUpdate: true,
  };
  let feedbackDone = false;
  await mockAdminApi(
    page,
    undefined,
    { ...documentItem, status: "in-review" },
    [feedbackRequest],
  );
  await page.route(
    "**/api/admin/editor/documents/doc-1/publication-review",
    async (route) =>
      route.fulfill({
        json: {
          canCompleteWriting: true,
          canDecide: false,
          feedbackTaskTotal: 1,
          feedbackTaskDone: feedbackDone ? 1 : 0,
          feedbackComplete: feedbackDone,
        },
      }),
  );
  await page.route(
    "**/api/admin/operations/tasks/feedback-task-1",
    async (route) => {
      const action = route.request().postDataJSON() as {
        started?: boolean;
        completionConfirmed?: boolean;
      };
      if (action.started === true) feedbackRequest.status = "doing";
      if (action.completionConfirmed === true) {
        feedbackDone = true;
        feedbackRequest.status = "done";
      }
      await route.fulfill({
        json: {
          ok: true,
          status: feedbackRequest.status,
          completion: { completed: feedbackDone },
        },
      });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  const completeButton = page.locator("[data-complete-writing]");
  const feedbackLink = page.locator("[data-feedback-task-link]");
  await expect(
    page.getByRole("button", { name: "追加でフィードバックを依頼" }),
  ).toBeVisible();
  await expect(completeButton).toBeDisabled();
  await expect(feedbackLink).toBeVisible();
  await feedbackLink.click();

  const task = page.locator(".feedback-request-history-item");
  const start = task.getByRole("button", { name: "着手済みにする" });
  await expect(start).toBeFocused();
  await start.click();
  await task.getByRole("button", { name: "完了を確認" }).click();

  await expect(completeButton).toBeEnabled();
  await expect(feedbackLink).toBeHidden();
});

test("公開審査段階がない原稿では運営管理者にも代理承認を表示しない", async ({
  page,
}) => {
  await mockAdminApi(page, undefined, { ...documentItem, status: "in-review" });
  await page.route(
    "**/api/admin/editor/documents/doc-1/publication-review",
    async (route) =>
      route.fulfill({
        json: {
          stage: null,
          canCompleteWriting: true,
          canDecide: false,
          managerOverride: true,
          feedbackTaskTotal: 1,
          feedbackTaskDone: 0,
          feedbackComplete: false,
        },
      }),
  );

  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-publication-review]")).toBeHidden();
  await expect(page.locator("[data-complete-writing]")).toBeDisabled();
});

test("公開審査の競合エラーを審査ダイアログ内に表示する", async ({ page }) => {
  await mockAdminApi(page, undefined, { ...documentItem, status: "in-review" });
  await page.route(
    "**/api/admin/editor/documents/doc-1/publication-review",
    async (route) => {
      const isGet = route.request().method() === "GET";
      await route.fulfill({
        status: isGet ? 200 : 409,
        json: isGet
          ? {
              stage: "project-leader",
              canCompleteWriting: false,
              canDecide: true,
              managerOverride: true,
              feedbackTaskTotal: 1,
              feedbackTaskDone: 1,
              feedbackComplete: true,
            }
          : { error: "この原稿は公開審査中ではありません。" },
      });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("[data-publication-review]").click();
  const dialog = page.locator("[data-publication-review-dialog]");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "承認する" }).click();

  await expect(dialog.locator("[data-publication-review-message]")).toHaveText(
    "この原稿は公開審査中ではありません。",
  );
  await expect(dialog).toBeVisible();
});

test("公開連携の確認事項をポップアップで確認できる", async ({ page }) => {
  await mockAdminApi(page);
  await page.route(
    "**/api/admin/editor/publication-integration",
    async (route) => {
      await route.fulfill({
        json: {
          ready: true,
          configured: true,
          canWrite: true,
          automationReady: false,
          repository: "Atlasez/Atlasez01",
          automationError: "GitHub Appの接続を確認してください。",
        },
      });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  const integrationTrigger = page.locator("[data-publication-integration]");
  await expect(integrationTrigger).toHaveText("公開連携要確認");
  const details = page.locator("[data-publication-details-dialog]");
  await integrationTrigger.click();
  await expect(details).toBeVisible();
  await expect(
    details.locator("[data-publication-integration-state]"),
  ).toHaveText("要確認");
  await expect(
    details.locator("[data-publication-integration-message]"),
  ).toContainText("GitHub Appの接続を確認してください。");
  await expect(
    details.locator("[data-publication-integration-repository]"),
  ).toHaveText("Atlasez/Atlasez01");
});

test("公開Runの失敗原因・CIログ・再試行導線を表示する", async ({ page }) => {
  await page.setViewportSize({ width: 1367, height: 768 });
  const failedDocument = {
    ...documentItem,
    status: "approved" as const,
    publication_pr_number: 321,
    publication_pr_url: "https://github.com/Atlasez/Atlasez01/pull/321",
    publication_branch: "editorial/published-doc-1-run-1",
    publication_action: "publish" as const,
    publication_run: {
      id: "run-1",
      state: "failed",
      action: "publish" as const,
      attempt: 3,
      error_code: "ci_failed",
      error_message: "CIが失敗しました（content-check）。",
      failure_kind: "ci",
      check_name: "content-check",
      check_url: "https://github.com/Atlasez/Atlasez01/actions/runs/123",
      diagnostic_url: "https://github.com/Atlasez/Atlasez01/pull/321",
      failure_detail: "存在しない概念 example.category.concept を参照",
      failure_step: "node scripts/validate-content.mjs",
      failure_file:
        "src/content/articles/jpn/mathematics/overview/test-mathematics.md",
      failure_line: 8,
      failure_column: null,
      failure_suggestion:
        "記事の概念IDを、運営サイトで登録済みの概念IDへ修正して保存し、公開処理を再試行してください。",
    },
  };
  await mockAdminApi(page, undefined, failedDocument);
  await page.goto("./admin/editor/?document=doc-1");

  const publicationRun = page.locator("[data-publication-run]");
  await expect(publicationRun).toHaveAttribute(
    "aria-label",
    /同期状態：自動公開失敗/,
  );
  await expect(publicationRun).toHaveText("同期エラー");
  const details = page.locator("[data-publication-details-dialog]");
  await expect(details).toBeHidden();
  await publicationRun.click();
  await expect(details).toBeVisible();
  await expect(
    details.locator("[data-publication-details-run-state]"),
  ).toHaveText("自動公開失敗");
  await expect(details.locator("[data-publication-run-label]")).toContainText(
    "CIが失敗しました（content-check）。［原因：CI］（ci_failed）",
  );
  await expect(details.locator("[data-publication-link] a")).toHaveCount(2);
  await expect(details.locator("[data-publication-link] a").nth(0)).toHaveText(
    "公開PRを確認",
  );
  await expect(details.locator("[data-publication-link] a").nth(1)).toHaveText(
    "CIログ（content-check）",
  );
  await expect(
    details.locator("[data-publication-link] a").nth(1),
  ).toHaveAttribute(
    "href",
    "https://github.com/Atlasez/Atlasez01/actions/runs/123",
  );
  const publicationDiagnostic = details.locator(
    "[data-publication-diagnostic]",
  );
  await expect(publicationDiagnostic).toBeVisible();
  await publicationDiagnostic.locator("summary").click();
  await expect(publicationDiagnostic).toContainText(
    "node scripts/validate-content.mjs",
  );
  await expect(publicationDiagnostic).toContainText(
    "src/content/articles/jpn/mathematics/overview/test-mathematics.md:8",
  );
  await expect(publicationDiagnostic).toContainText(
    "存在しない概念 example.category.concept を参照",
  );
  await expect(publicationDiagnostic).toContainText("登録済みの概念IDへ修正");
  await expect(
    page.getByRole("button", { name: "公開を再試行" }),
  ).toBeVisible();
});

test("公開PRのCI確認中を視覚表示し、最終更新時刻を示す", async ({ page }) => {
  const pendingDocument = {
    ...documentItem,
    status: "approved" as const,
    publication_pr_number: 321,
    publication_pr_url: "https://github.com/Atlasez/Atlasez01/pull/321",
    publication_action: "publish" as const,
    publication_run: {
      id: "run-pending-1",
      state: "checks_pending",
      action: "publish" as const,
      attempt: 1,
      error_message: "公開用PRを作成しました。CIを自動確認しています。",
      last_check_at: "2026-08-31T01:23:00.000Z",
    },
  };
  await mockAdminApi(page, undefined, pendingDocument);
  await page.goto("./admin/editor/?document=doc-1");

  const publicationRun = page.locator("[data-publication-run]");
  await expect(publicationRun).toHaveAttribute("aria-busy", "true");
  await expect(publicationRun).toHaveAttribute(
    "aria-label",
    /同期状態：自動検証中/,
  );
  await expect(publicationRun).toHaveText("同期中");
  await expect(
    publicationRun.locator(".publication-run-indicator"),
  ).toBeVisible();
  const details = page.locator("[data-publication-details-dialog]");
  await publicationRun.click();
  await expect(details).toBeVisible();
  await expect(
    details.locator("[data-publication-details-run-state]"),
  ).toHaveText("自動検証中");
  await expect(details.locator("[data-publication-run-label]")).toContainText(
    "CIを自動確認しています",
  );
  await expect(details.locator("[data-publication-run-updated]")).toContainText(
    "最終更新：",
  );
});

test("公開予約済みの日時を編集画面へ表示する", async ({ page }) => {
  const scheduledDocument = {
    ...documentItem,
    status: "approved" as const,
    scheduled_publish_at: "2026-09-10T03:00:00.000Z",
  };
  await mockAdminApi(page, undefined, scheduledDocument);
  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-publication-state]")).toHaveText(
    "公開予約済み（2026/09/10 12:00）",
  );
  await expect(
    page.getByRole("button", { name: "公開予約を変更" }),
  ).toBeVisible();
});

test("自動保存中に公開予約ダイアログを開いても入力中の日時を保持する", async ({
  page,
}) => {
  const approvedDocument = {
    ...documentItem,
    status: "approved" as const,
    published_at: null,
    scheduled_publish_at: null,
    publication_pr_url: null,
  };
  await mockAdminApi(page, undefined, approvedDocument);
  let firstPatchStarted!: () => void;
  const firstPatchStartedPromise = new Promise<void>((resolve) => {
    firstPatchStarted = resolve;
  });
  let releaseFirstPatch!: () => void;
  const firstPatchGate = new Promise<void>((resolve) => {
    releaseFirstPatch = resolve;
  });
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    firstPatchStarted();
    await firstPatchGate;
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-11-04T00:00:00.000Z" },
    });
  });

  await page.goto("./admin/editor/?document=doc-1");
  const scheduleButton = page.getByRole("button", { name: "公開予約" });
  await expect(scheduleButton).toBeVisible();
  const body = page.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  await body.fill("$$x$$");
  await firstPatchStartedPromise;
  await scheduleButton.click();
  const scheduleDialog = page.locator("[data-schedule-dialog]");
  await expect(scheduleDialog).toBeVisible();
  const scheduleAt = scheduleDialog.locator("[data-schedule-at]");
  await scheduleAt.fill("2026-11-11T12:34");

  releaseFirstPatch();
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );
  await expect(scheduleAt).toHaveValue("2026-11-11T12:34");
});

test("公開済み記事の未反映変更は運営サイトから再公開できる", async ({
  page,
}) => {
  const failedPublishedDocument = {
    ...documentItem,
    status: "approved" as const,
    updated_at: "2026-08-31T01:34:00.000Z",
    published_at: "2026-08-30T01:34:00.000Z",
    current_version_id: "version-current",
    published_version_id: "version-published",
    publication_run: {
      id: "run-published-1",
      state: "failed",
      action: "publish" as const,
      snapshot_version_id: "version-current",
      attempt: 3,
      error_code: "ci_failed",
      error_message: "CIが失敗しました（verify）。",
      failure_kind: "ci",
      failure_detail: "未対応の directive `defi` です。",
      failure_step: "npm run check:math-directives",
      failure_file:
        "src/content/articles/jpn/mathematics/overview/test-mathematics.md",
      failure_line: 27,
      failure_column: null,
      failure_suggestion: "対応するdirectiveへ修正して再試行してください。",
    },
  };
  await mockAdminApi(page, undefined, failedPublishedDocument);
  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-publication-state]")).toHaveText(
    "自動公開失敗",
  );
  await expect(page.locator("[data-workflow-help]")).toContainText(
    "公開中の版は維持されています",
  );
  await expect(
    page.getByRole("button", { name: "更新公開を再試行" }),
  ).toBeVisible();
});

test("非公開RunのCI失敗後も公開状態と再試行ボタンを維持する", async ({
  page,
}) => {
  const failedUnpublishDocument = {
    ...documentItem,
    published_at: "2026-08-30T00:00:00.000Z",
    publication_pr_number: 654,
    publication_pr_url: "https://github.com/Atlasez/Atlasez01/pull/654",
    publication_branch: "editorial/draft-doc-1-run-1",
    publication_action: "unpublish" as const,
    publication_run: {
      id: "run-unpublish-1",
      state: "failed",
      action: "unpublish" as const,
      attempt: 1,
      error_code: "ci_failed",
      error_message: "CIが失敗しました（content-check）。",
      failure_kind: "ci",
      check_name: "content-check",
      check_url: "https://github.com/Atlasez/Atlasez01/actions/runs/654",
      diagnostic_url: "https://github.com/Atlasez/Atlasez01/pull/654",
    },
  };
  await mockAdminApi(page, undefined, failedUnpublishDocument);
  let unpublishPosts = 0;
  await page.route(
    "**/api/admin/editor/documents/doc-1/unpublish",
    async (route) => {
      unpublishPosts += 1;
      await route.fulfill({
        json: {
          ok: true,
          pending: true,
          publicationRun: failedUnpublishDocument.publication_run,
        },
      });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  await expect(
    page.getByRole("button", { name: "非公開処理を再試行" }),
  ).toBeVisible();
  await expect(page.locator("[data-publication-state]")).toHaveText(
    "自動非公開化失敗",
  );
  await page.locator('[name="documentId"]').evaluate((input) => {
    (input as HTMLInputElement).value = "";
  });
  await page.getByRole("button", { name: "非公開処理を再試行" }).click();
  await page.locator('[data-unpublish-dialog] button[value="yes"]').click();
  await expect.poll(() => unpublishPosts).toBe(1);
});

test("新規原稿では存在しない公開審査URLを呼ばず、枠の高さを調整できる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.route(
    "**/api/admin/editor/documents//publication-review",
    async (route) => {
      await route.fulfill({ status: 404, json: { error: "Not found" } });
    },
  );
  await page.goto("./admin/editor/?new=1");

  await expect(page.locator(".document-form")).toBeVisible();
  await expect(page.locator("[data-save-message]")).not.toContainText(
    "サーバーエラーが発生しました",
  );

  const handle = page.locator('[data-pane-resize="writing"]');
  await expect(handle).toHaveAttribute("title", /ドラッグして本文枠/);
  await handle.press("Home");
  await expect(handle).toHaveAttribute("aria-valuenow", "240");
  await expect(page.locator('[data-editor-pane="writing"]')).toHaveClass(
    /is-pane-resized/,
  );
  await handle.press("ArrowDown");
  await expect(handle).toHaveAttribute("aria-valuenow", "264");
  await handle.dblclick();
  await expect(page.locator('[data-editor-pane="writing"]')).not.toHaveClass(
    /is-pane-resized/,
  );
});

test("長文のDirective境界でも本文の重ね合わせ表示が行順を崩さない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const source = [
    ...Array.from({ length: 350 }, (_, index) => `本文 ${index + 1}`),
    ":::",
    "",
    "",
    "::: proof",
    "",
    "証明本文です。",
    ":::",
  ].join("\n");
  await page.locator("textarea[data-body]").evaluate((element, value) => {
    (element as HTMLTextAreaElement).value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }, source);

  await expect(page.locator("[data-locked-range-markup]")).toBeHidden();
  await expect(page.locator("[data-locked-range-markup]")).toHaveText("");
  await expect(
    page.locator(".cm-line").filter({ hasText: "::: proof" }),
  ).toHaveCount(1);
});

test("本文の:::入力からDirective候補を補完でき、コードフェンス内では表示しない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const body = page.locator("textarea[data-body]");
  await body.fill(":::");
  const suggestions = page.locator("#article-directive-suggestions");
  await expect(suggestions).toBeVisible();
  await expect(suggestions.locator('[role="option"]').first()).toContainText(
    ":::defi",
  );
  await page.getByRole("heading", { name: "プレビュー" }).click();
  await expect(suggestions).toBeHidden();
  await body.fill(":::");
  await expect(suggestions).toBeVisible();
  const suggestionBounds = await suggestions.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top,
      bottom: rect.bottom,
      viewportHeight: window.innerHeight,
    };
  });
  expect(suggestionBounds.top).toBeGreaterThanOrEqual(0);
  expect(suggestionBounds.bottom).toBeLessThanOrEqual(
    suggestionBounds.viewportHeight,
  );
  await page.screenshot({
    path: "test-results/editor-directive-suggestions.png",
    fullPage: true,
  });
  await body.press("Enter");
  await expect(body).toHaveValue(":::defi ");
  await expect(suggestions).toBeHidden();

  await body.fill("```\n:::\n```");
  await expect(suggestions).toBeHidden();
});

test("CodeMirror本文から外側をクリックするとDirective候補を閉じる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const editor = page.locator(".body-codemirror .cm-content");
  const suggestions = page.locator("#article-directive-suggestions");
  await editor.click();
  await page.keyboard.type(":::");
  await expect(suggestions).toBeVisible();
  await page.getByRole("heading", { name: "プレビュー" }).click();
  await expect(suggestions).toBeHidden();
  await page.screenshot({
    path: "test-results/editor-directive-suggestions-dismissed.png",
    fullPage: true,
  });
});

test("共同編集の初期同期ではDirective候補を自動表示しない", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const body = page.locator("textarea[data-body]");
  const suggestions = page.locator("#article-directive-suggestions");
  await body.evaluate((element) => {
    (element as HTMLTextAreaElement).value = ":::";
    element.dispatchEvent(
      new CustomEvent("input", {
        bubbles: true,
        detail: { source: "collaboration" },
      }),
    );
  });
  await body.focus();
  await expect(suggestions).toBeHidden();
});

test("本文欄を拡張してもCodeMirrorが欄全体を使う", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const handle = page.locator('[data-pane-resize="writing"]');
  await handle.press("End");
  await expect(page.locator('[data-editor-pane="writing"]')).toHaveClass(
    /is-pane-resized/,
  );
  const surface = page.locator("[data-body-surface]");
  await expect(surface).toHaveAttribute("data-codemirror-ready", "true");

  const heights = await surface.evaluate((surface) => ({
    surface: surface.clientHeight,
    codemirror:
      surface.querySelector<HTMLElement>(".body-codemirror")?.clientHeight ?? 0,
  }));
  expect(Math.abs(heights.surface - heights.codemirror)).toBeLessThanOrEqual(1);
});

test("E-12: 1段目の枠を上へ移動すると単独行を全面表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");

  const writing = page.locator('[data-editor-pane="writing"]');
  const preview = page.locator('[data-editor-pane="preview"]');
  const review = page.locator('[data-editor-pane="review"]');
  await writing.locator('[data-edge="top"]').click();

  await expect(writing).toHaveCSS("grid-row-start", "1");
  await expect(writing).toHaveCSS("grid-column-start", "1");
  await expect(writing).toHaveCSS("grid-column-end", "span 2");
  await expect(preview).toHaveCSS("grid-row-start", "2");
  await expect(preview).toHaveCSS("grid-column-start", "1");
  await expect(review).toHaveCSS("grid-row-start", "2");
  await expect(review).toHaveCSS("grid-column-start", "2");
});

test("E-4: 必須の記事設定にアスタリスクとrequired属性を表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  await expect(page.locator(".required-mark")).toHaveCount(8);
  await expect(page.locator(".field-heading > .required-mark")).toHaveCount(8);
  for (const name of [
    "title",
    "summary",
    "subject",
    "category",
    "slug",
    "conceptId",
  ]) {
    await expect(page.locator(`[name="${name}"]`)).toHaveAttribute(
      "required",
      "",
    );
  }
});

test("E-6: ダークモードでMarkdown本文を読める配色にする", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-pref-bg", "dark"),
  );

  const colors = await page
    .locator('.cm-content[aria-label="本文（Markdown）"]')
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        text: style.color,
        caret: style.caretColor,
      };
    });
  expect(colors.background).not.toBe("rgb(255, 255, 255)");
  expect(colors.text).not.toBe("rgba(0, 0, 0, 0)");
  expect(colors.caret).toBe("rgb(255, 255, 255)");

  const lockedMarkColors = await page
    .locator("[data-locked-range-markup]")
    .evaluate((element) => {
      element.innerHTML = '<mark class="locked-range-mark">ロック範囲</mark>';
      const mark = element.querySelector("mark");
      if (!mark) return null;
      const style = getComputedStyle(mark);
      return {
        background: style.backgroundColor,
        border: style.borderLeftColor,
      };
    });
  expect(lockedMarkColors?.background).not.toBe("rgb(255, 255, 0)");
  expect(lockedMarkColors?.border).toBe("rgb(255, 122, 135)");
});

test("E-6b: ダークモードで編集ツールバーの状態UIを読み分けられる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await page.locator(".document-toolbar").waitFor({ state: "visible" });
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-pref-bg", "dark"),
  );

  const toolbarColors = await page
    .locator(".document-toolbar")
    .evaluate((element) => {
      const toolbar = getComputedStyle(element);
      const statusPill = getComputedStyle(
        element.querySelector(".document-status-pill")!,
      );
      const statusText = getComputedStyle(
        element.querySelector(".document-status-pill strong")!,
      );
      return {
        toolbarBackground: toolbar.backgroundColor,
        statusBackground: statusPill.backgroundColor,
        statusText: statusText.color,
      };
    });

  await expect(page.locator(".engine-control")).toHaveText("プレビュー：KaTeX");
  await expect(page.locator(".engine-control select")).toHaveCount(0);
  expect(toolbarColors.toolbarBackground).not.toBe("rgb(255, 255, 255)");
  expect(toolbarColors.statusBackground).toBe("rgb(25, 25, 25)");
  expect(toolbarColors.statusText).toBe("rgba(255, 255, 255, 0.92)");
});

test("E-6c: ダークモード解除時に公開連携の状態UIをライト配色へ戻す", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");

  const colors = await page
    .locator(".publication-integration-status")
    .evaluate((element) => {
      (element as HTMLElement).hidden = false;
      element.dataset.state = "ready";
      document.documentElement.setAttribute("data-pref-bg", "dark");
      const dark = getComputedStyle(element);
      const darkColors = {
        background: dark.backgroundColor,
        text: dark.color,
      };
      document.documentElement.removeAttribute("data-pref-bg");
      const light = getComputedStyle(element);
      return {
        dark: darkColors,
        light: { background: light.backgroundColor, text: light.color },
      };
    });

  expect(colors.dark.background).toBe("rgb(32, 42, 36)");
  expect(colors.dark.text).toBe("rgb(197, 239, 211)");
  expect(colors.light.background).not.toBe(colors.dark.background);
  expect(colors.light.text).toBe("rgb(36, 100, 58)");
});

test("E-6d: 処理中の公開状態カードをダーク／ライト両テーマで読みやすくする", async ({
  page,
}) => {
  const queuedDocument = {
    ...documentItem,
    publication_run: {
      id: "run-queued",
      state: "queued",
      action: "publish" as const,
      attempt: 1,
      error_code: null,
      error_message: null,
      failure_kind: null,
      check_name: null,
      check_url: null,
      diagnostic_url: null,
      failure_detail: null,
      failure_step: null,
      failure_file: null,
      failure_line: null,
      failure_column: null,
      started_at: "2026-11-12T00:00:00.000Z",
      updated_at: "2026-11-12T00:00:00.000Z",
      last_check_at: "2026-11-12T00:00:00.000Z",
    },
  };
  await mockAdminApi(page, undefined, queuedDocument);
  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("[data-publication-run]").waitFor({ state: "visible" });

  const colors = await page
    .locator("[data-publication-run]")
    .evaluate((element) => {
      const status = element as HTMLElement;
      document.documentElement.setAttribute("data-pref-bg", "dark");
      const dark = getComputedStyle(status);
      const darkColors = { background: dark.backgroundColor, text: dark.color };
      document.documentElement.removeAttribute("data-pref-bg");
      const light = getComputedStyle(status);
      return {
        dark: darkColors,
        light: { background: light.backgroundColor, text: light.color },
      };
    });

  expect(colors.dark.background).toBe("rgb(32, 39, 44)");
  expect(colors.dark.text).toBe("rgb(199, 231, 247)");
  expect(colors.light.background).not.toBe(colors.dark.background);
  expect(colors.light.text).toBe("rgb(36, 82, 124)");
});

test("E-6e: コメントとフィードバックの状態チップを暗色テーマに合わせる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");

  const colors = await page.evaluate(() => {
    const workspace = document.querySelector<HTMLElement>(".editor-workspace");
    if (!workspace) throw new Error("編集画面がありません。");

    const fixture = document.createElement("div");
    fixture.className = "review-panel";
    fixture.innerHTML = [
      '<span class="thread-status is-pending">未確認</span>',
      '<span class="thread-status is-acknowledged">確認済み</span>',
      '<span class="thread-status is-resolved">解決済み</span>',
      '<span class="feedback-request-status is-open">未対応</span>',
      '<span class="feedback-request-status is-doing">対応中</span>',
      '<span class="feedback-request-status is-done">完了</span>',
    ].join("");
    workspace.append(fixture);
    document.documentElement.dataset.prefBg = "dark";

    const read = (selector: string) => {
      const element = fixture.querySelector<HTMLElement>(selector);
      if (!element) throw new Error(`状態チップがありません: ${selector}`);
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, text: style.color };
    };
    return {
      pending: read(".thread-status.is-pending"),
      acknowledged: read(".thread-status.is-acknowledged"),
      resolved: read(".thread-status.is-resolved"),
      open: read(".feedback-request-status.is-open"),
      doing: read(".feedback-request-status.is-doing"),
      done: read(".feedback-request-status.is-done"),
    };
  });

  expect(colors.pending.background).toBe("rgb(74, 58, 27)");
  expect(colors.acknowledged.background).toBe("rgb(32, 39, 44)");
  expect(colors.resolved.background).toBe("rgb(32, 42, 36)");
  expect(colors.open.background).toBe(colors.pending.background);
  expect(colors.doing.background).toBe(colors.acknowledged.background);
  expect(colors.done.background).toBe(colors.resolved.background);
});

test("E-7: 未保存の変更があると戻る・離脱を警告する", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await page.locator('[name="title"]').fill("未保存のタイトル");

  const prevented = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    return !window.dispatchEvent(event);
  });
  expect(prevented).toBe(true);
});

test("戻るの離脱確認前に別窓を閉じない", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  const popupPromise = page.waitForEvent("popup");
  await page
    .locator('.pane-layout-controls [data-pane-popout="writing"]')
    .click();
  const popup = await popupPromise;
  await page.locator('[name="title"]').fill("未保存のタイトル");

  const state = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    const canceled = !window.dispatchEvent(event);
    return {
      canceled,
      writingHidden: document
        .querySelector('[data-editor-pane="writing"]')
        ?.hasAttribute("hidden"),
    };
  });
  expect(state.canceled).toBe(true);
  expect(state.writingHidden).toBe(true);
  await expect.poll(() => popup.isClosed()).toBe(false);
  await popup.close();
});

test("インライン数式・表示数式を本文と別窓へ挿入できる", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await page.locator("details.writing-tools > summary").click();
  const body = page.locator("[data-body]");
  await body.fill("本文");
  await body.focus();
  await body.evaluate((element) =>
    (element as HTMLTextAreaElement).setSelectionRange(2, 2),
  );
  await page.locator('[data-insert-math="inline"]').click();
  await expect(body).toHaveValue("本文$ $");
  await expect
    .poll(() =>
      body.evaluate(
        (element) => (element as HTMLTextAreaElement).selectionStart,
      ),
    )
    .toBe(4);

  await body.focus();
  await body.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
  await page.locator('[data-insert-math="display"]').click();
  await expect(body).toHaveValue("本文$ $\n$$\n\\boxed{ }\n$$\n");

  const popupPromise = page.waitForEvent("popup");
  await page
    .locator('.pane-layout-controls [data-pane-popout="writing"]')
    .click();
  const popup = await popupPromise;
  const popupBody = popup.locator("[data-body]");
  await popupBody.fill("別窓本文");
  await popupBody.focus();
  await popupBody.evaluate((element) =>
    (element as HTMLTextAreaElement).setSelectionRange(4, 4),
  );
  await popup.locator('[data-insert-math="inline"]').click();
  await expect(popupBody).toHaveValue("別窓本文$ $");
  await expect(body).toHaveValue("別窓本文$ $");
  await popupBody.focus();
  await popupBody.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
  await popup.locator('[data-insert-math="display"]').click();
  await expect(popupBody).toHaveValue("別窓本文$ $\n$$\n\\boxed{ }\n$$\n");
  await popup.close();
});

test("漢字記事を見出し単位で編集し、縦書き・点字を自動保存できる", async ({
  page,
}) => {
  const existingBody = [
    "## 岩石・砂",
    "",
    "### いわ",
    "",
    "#### 【一字】",
    "",
    "| 岩 | いわ |  |",
    "| --- | --- | --- |",
    "| 巌 | いわお |",
    "| 嵒 |",
    "",
    "#### 【熟語】",
    "",
    "岩石・砂岩",
    "",
    "---",
    "",
    "### いし",
    "",
    "#### 【一字】",
    "",
    "| 石 | いし |",
    "| --- | --- |",
    "| 礫 | こいし | つぶて |",
    "",
    "#### 【熟語】",
    "",
    "石英・岩石",
    "",
    "---",
    "",
    "### すな",
    "",
    "#### 【一字】",
    "",
    "| 砂 | すな |",
    "| --- | --- |",
    "| 沙 | いさご |",
    "",
    "#### 【熟語】",
    "",
    "砂利・砂岩",
    "",
    "---",
    "",
    "©2024 Atlasez",
  ].join("\n");
  const kanjiDocument = {
    ...documentItem,
    subject: "kanji",
    category: "nature",
    slug: "rocks-sand",
    title: "岩石・砂",
    summary: "岩石・砂に関する漢字",
    concept_id: "kanji.nature.rocks-sand",
    body: existingBody,
  };
  await mockAdminApi(
    page,
    { email: "alice@example.com", subjects: ["kanji"], isManager: true },
    kanjiDocument,
  );
  const savedBodies: string[] = [];
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const payload = route.request().postDataJSON() as { body?: string };
    if (typeof payload.body === "string") savedBodies.push(payload.body);
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-12-01T00:00:00.000Z" },
    });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("details.writing-tools > summary").click();

  const body = page.locator("[data-body]");
  const openButton = page.getByRole("button", {
    name: "漢字・古文／漢文・点字",
  });
  await expect(openButton).toBeVisible();
  await openButton.click();
  const dialog = page.getByRole("dialog", { name: "日本語記事の作成・編集" });
  await expect(dialog).toBeVisible();

  await dialog.locator("[data-scan-kanji-sections]").click();
  await dialog.locator("[data-kanji-existing-section]").selectOption({
    label: "### すな",
  });
  await dialog.locator("[data-load-kanji-section]").click();
  await expect(dialog.locator("[data-kanji-section-heading]")).toHaveValue(
    "すな",
  );
  await dialog
    .locator("[data-kanji-single-entries]")
    .fill("砂 | すな\n沙 | いさご\n漠 | すなはら");
  await dialog.locator("[data-kanji-compound-entries]").fill("砂利・砂岩");
  await expect(dialog.locator("[data-insert-japanese-article]")).toHaveText(
    "選択した見出しを置き換える",
  );
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect(body).toHaveValue(
    /## 岩石・砂[\s\S]*### いわ[\s\S]*### いし[\s\S]*### すな[\s\S]*#### 【熟語】[\s\S]*砂利・砂岩[\s\S]*©2024 Atlasez/,
  );
  await expect(
    page.locator("[data-japanese-authoring-inline-status]"),
  ).toContainText("本文へ挿入しました");
  await expect(page.locator("[data-preview]")).toContainText("砂利・砂岩");

  await openButton.click();
  await dialog.locator('[data-japanese-tool-tab="vertical"]').click();
  const verticalWorkspace = dialog.locator(".japanese-vertical-workspace");
  const desktopTracks = await verticalWorkspace.evaluate(
    (element) =>
      getComputedStyle(element).gridTemplateColumns.split(" ").length,
  );
  expect(desktopTracks).toBe(2);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileTracks = await verticalWorkspace.evaluate(
    (element) =>
      getComputedStyle(element).gridTemplateColumns.split(" ").length,
  );
  expect(mobileTracks).toBe(1);
  await page.setViewportSize({ width: 1280, height: 900 });
  await dialog
    .locator("[data-vertical-source]")
    .fill("昔（むかし）の話。竹取の翁ありけり。");
  await expect(dialog.locator("[data-vertical-preview]")).toContainText(
    "昔（むかし）の話。",
  );
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect(body).toHaveValue(
    /### 本文\n\n昔（むかし）の話。竹取の翁ありけり。/,
  );
  await expect(body).not.toHaveValue(/:::vertical|｜昔《むかし》/);
  await expect(page.locator("[data-preview]")).toContainText(
    "昔（むかし）の話。",
  );
  await expect(page.locator("[data-preview] ruby")).toHaveCount(0);

  await openButton.click();
  await dialog.locator('[data-japanese-tool-tab="braille"]').click();
  await dialog.locator("[data-braille-kana-source]").fill("あ");
  await expect(dialog.locator("[data-braille-kana-preview]")).toHaveText("⠁");
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect(body).toHaveValue(/⠁/);

  await openButton.click();
  await dialog.locator('[data-japanese-tool-tab="braille"]').click();
  await dialog.locator('[data-braille-mode="direct"]').click();
  const dotGrid = dialog.locator(".japanese-dot-buttons");
  const gridTracks = await dotGrid.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      columns: style.gridTemplateColumns.split(" ").length,
      rows: style.gridTemplateRows.split(" ").length,
    };
  });
  expect(gridTracks).toEqual({ columns: 2, rows: 3 });
  const directSource = dialog.locator("[data-braille-direct-source]");
  await directSource.focus();
  await page.keyboard.down("f");
  await page.keyboard.down("d");
  await page.keyboard.up("f");
  await page.keyboard.up("d");
  await expect(directSource).toHaveValue("⠃");
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect(body).toHaveValue(/⠃/);
  await expect.poll(() => savedBodies.at(-1) ?? "").toContain("⠃");
  expect(savedBodies.at(-1)).toContain("## 岩石・砂");
  expect(savedBodies.at(-1)).toContain("### いし");
  expect(savedBodies.at(-1)).toContain("砂利・砂岩");
  expect(savedBodies.at(-1)).toContain("⠃");
});

test("現在公開中の漢字記事形式を原稿上で部分編集し、複数読みの順序を保存できる", async ({
  page,
}) => {
  const existingBody = [
    "## いわ",
    "",
    "### 〖一字〗",
    "",
    "| 漢字 | 読み |",
    "| --- | --- |",
    "| 岩 | いわ |",
    "| 巌 | いわお |",
    "",
    "## いし",
    "",
    "### 〖一字〗",
    "",
    "| 漢字 | 読み |",
    "| --- | --- |",
    "| 石 | いし |",
    "| 礫 | こいし、つぶて |",
    "",
    "## すな",
    "",
    "### 〖一字〗",
    "",
    "| 漢字 | 読み |",
    "| --- | --- |",
    "| 砂 | すな、いさご |",
    "",
    "## 参考文献",
    "",
    "記事末尾を保持する。",
  ].join("\n");
  const kanjiDocument = {
    ...documentItem,
    subject: "kanji",
    category: "nature",
    slug: "rocks-sand",
    title: "岩石・砂",
    summary: "岩石・砂に関する漢字",
    concept_id: "kanji.nature.rocks-sand",
    body: existingBody,
  };
  await mockAdminApi(
    page,
    { email: "alice@example.com", subjects: ["kanji"], isManager: true },
    kanjiDocument,
  );
  let savedBody = "";
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const payload = route.request().postDataJSON() as { body?: string };
    savedBody = payload.body ?? "";
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-12-01T00:00:00.000Z" },
    });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("details.writing-tools > summary").click();
  await page.getByRole("button", { name: "漢字・古文／漢文・点字" }).click();
  const dialog = page.getByRole("dialog", { name: "日本語記事の作成・編集" });
  await dialog.locator("[data-scan-kanji-sections]").click();
  await dialog.locator("[data-kanji-existing-section]").selectOption({
    label: "## いし",
  });
  await dialog.locator("[data-load-kanji-section]").click();

  const entries = dialog.locator("[data-kanji-single-entries]");
  await entries.fill("石 | いし\n礫 | こいし | つぶて\n磊 | ライ");
  await entries.evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    const position = textarea.value.indexOf("磊");
    textarea.setSelectionRange(position, position);
    textarea.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await dialog.locator('[data-move-kanji-entry="up"]').click();
  await expect(entries).toHaveValue(
    "石 | いし\n磊 | ライ\n礫 | こいし | つぶて",
  );
  await expect(dialog.locator("[data-kanji-source-preview]")).toContainText(
    "| 礫 | こいし、つぶて |",
  );

  await dialog.locator("[data-insert-japanese-article]").click();
  const body = page.locator("[data-body]");
  await expect(body).toHaveValue(
    /## いわ[\s\S]*## いし[\s\S]*## すな[\s\S]*記事末尾を保持する。/,
  );
  await expect.poll(() => savedBody).toContain("## いわ");
  expect(savedBody).toContain("## すな");
  expect(savedBody).toContain("### 〖一字〗");
  expect(savedBody).toContain("記事末尾を保持する。");
  expect(savedBody.indexOf("磊")).toBeLessThan(savedBody.indexOf("礫"));
});

test("古文・漢文の標準構成を縦書きで確認し、通常Markdownとして保存できる", async ({
  page,
}) => {
  const kobunDocument = {
    ...documentItem,
    subject: "kobun",
    category: "classical-literature",
    slug: "kaguyahime-childhood",
    title: "かぐや姫の生い立ち",
    summary: "古文本文と解説",
    concept_id: "kobun.classical-literature.kaguyahime-childhood",
    body: "## 2.1.1 かぐや姫の生い立ち#1\n\n### 本文\n\n今は昔。",
  };
  await mockAdminApi(
    page,
    { email: "alice@example.com", subjects: ["kobun"], isManager: true },
    kobunDocument,
  );
  const savedBodies: string[] = [];
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const payload = route.request().postDataJSON() as { body?: string };
    if (typeof payload.body === "string") savedBodies.push(payload.body);
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-12-01T00:00:00.000Z" },
    });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await page.locator("details.writing-tools > summary").click();
  await page.getByRole("button", { name: "漢字・古文／漢文・点字" }).click();
  const dialog = page.getByRole("dialog", { name: "日本語記事の作成・編集" });
  await dialog.locator('[data-japanese-tool-tab="vertical"]').click();
  await dialog
    .locator("[data-vertical-source]")
    .fill("今は昔。竹取の翁ありけり。");
  await dialog.locator("[data-kobun-article-sections] summary").click();
  await dialog
    .locator(
      '[data-kobun-article-sections] [data-vertical-section="translation"]',
    )
    .fill("昔のことだが、竹取の翁がいた。");
  await dialog
    .locator(
      '[data-kobun-article-sections] [data-vertical-section="wordBreakdown"]',
    )
    .fill("翁：名詞。あり：ラ変動詞。");
  await dialog
    .locator('[data-kobun-article-sections] [data-vertical-section="gloss"]')
    .fill("翁：竹取を生業とする人。");
  await dialog
    .locator('[data-kobun-article-sections] [data-vertical-section="grammar"]')
    .fill("けり：過去の助動詞。");
  await dialog
    .locator('[data-kobun-article-sections] [data-vertical-section="analysis"]')
    .fill("竹取物語の冒頭である。");
  await expect(dialog.locator("[data-vertical-preview]")).toContainText(
    "今は昔。竹取の翁ありけり。",
  );
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect(page.locator("[data-preview]")).toContainText("訳例");
  await expect.poll(() => savedBodies.at(-1) ?? "").toContain("### 読解");
  expect(savedBodies.at(-1)).toContain("### 品詞分解");
  expect(savedBodies.at(-1)).toContain("### 文法");
  expect(savedBodies.at(-1)).not.toContain(":::vertical");
  expect(savedBodies.at(-1)).not.toContain("｜今は昔《");

  await page.getByRole("button", { name: "漢字・古文／漢文・点字" }).click();
  await dialog.locator('[data-japanese-tool-tab="vertical"]').click();
  await dialog.locator("[data-vertical-kind]").selectOption("kanbun");
  await expect(dialog.locator("[data-vertical-source-label]")).toHaveText(
    "原文",
  );
  await dialog.locator("[data-vertical-source]").fill("子曰。不亦説乎。");
  await dialog.locator("[data-vertical-source]").evaluate((element) => {
    const textarea = element as HTMLTextAreaElement;
    const position = textarea.value.indexOf("説");
    textarea.setSelectionRange(position, position);
  });
  await dialog.locator('[data-vertical-mark="レ"]').click();
  await dialog.locator("[data-kanbun-article-sections] summary").click();
  await dialog
    .locator('[data-kanbun-article-sections] [data-vertical-section="kundoku"]')
    .fill("子曰く、亦た説ばしからずや。");
  await dialog
    .locator(
      '[data-kanbun-article-sections] [data-vertical-section="translation"]',
    )
    .fill("先生はおっしゃった。なんと楽しいことではないか。");
  await dialog
    .locator('[data-kanbun-article-sections] [data-vertical-section="gloss"]')
    .fill("説：よろこぶ。亦：なんと。");
  await dialog
    .locator('[data-kanbun-article-sections] [data-vertical-section="grammar"]')
    .fill("不亦……乎：詠嘆を表す。");
  await dialog
    .locator(
      '[data-kanbun-article-sections] [data-vertical-section="analysis"]',
    )
    .fill("学びの喜びを述べている。");
  await dialog.locator("[data-insert-japanese-article]").click();
  await expect.poll(() => savedBodies.at(-1) ?? "").toContain("### 原文");
  expect(savedBodies.at(-1)).toContain("### 書き下し文");
  expect(savedBodies.at(-1)).toContain("### 現代語訳");
  expect(savedBodies.at(-1)).toContain("### 語句");
  expect(savedBodies.at(-1)).toContain("### 句法");
  expect(savedBodies.at(-1)).toContain("### 読解");
  expect(savedBodies.at(-1)).not.toContain(":::vertical");
  expect(savedBodies.at(-1)).not.toContain("<ruby>");
});

test("LaTeXコマンド補完と入力補助を使える", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  const body = page.locator("[data-body]");
  const editor = page.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  await editor.click();
  await editor.pressSequentially("\\fr");
  const suggestions = page.locator(".latex-suggestions");
  await expect(suggestions).toBeVisible();
  await expect(suggestions.getByRole("option").first()).toContainText("\\frac");
  await editor.press("Enter");
  await expect(body).toHaveValue("\\frac{ }{ }");
  await expect(suggestions).toBeHidden();

  await body.fill("");
  await editor.click();
  await editor.press("Control+Space");
  await expect(suggestions).toBeVisible();
  await expect(body).toHaveValue("\\");
  await suggestions.getByRole("option", { name: /\\sqrt/ }).click();
  await expect(body).toHaveValue("\\sqrt{ }");

  await body.fill("");
  await editor.click();
  await editor.press("{");
  await expect(body).toHaveValue("{}");
  await expect
    .poll(() =>
      body.evaluate(
        (element) => (element as HTMLTextAreaElement).selectionStart,
      ),
    )
    .toBe(1);
  await editor.press("a");
  await editor.press("}");
  await expect(body).toHaveValue("{a}");

  await body.fill("\\begin{aligned}\n\\end{aligned}");
  await expect(editor.locator(".cm-line").nth(1)).toHaveText("\\end{aligned}");
  await editor.press("Control+Home");
  await editor.press("ArrowDown");
  await editor.press("Home");
  await editor.press("Tab");
  await expect(body).toHaveValue("\\begin{aligned}\n  \\end{aligned}");
});

test("本文エディタはMarkdown・:::ブロック・LaTeXを構文色分けする", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const editor = page.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  await editor.fill(
    "## 見出し\n\n:::defi 定義\n\n$\\alpha + \\beta$ と $$\\frac{a}{b}$$\n\n<!-- メモ -->",
  );

  await expect(page.locator(".cm-atlas-directive")).toHaveCount(1);
  await expect(page.locator(".cm-atlas-math-command")).toHaveCount(3);
  await expect(page.locator(".cm-atlas-math-delimiter")).toHaveCount(4);
  await expect(page.locator(".cm-atlas-comment")).toHaveCount(1);
  await expect(editor).toContainText("見出し");
});

test("LaTeX構造スニペットを本文と別窓へ挿入できる", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");
  await page.locator("details.writing-tools > summary").click();
  const body = page.locator("[data-body]");
  const editor = page.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  const expectedStarts: Record<string, string> = {
    frac: "\\frac{ }{ }",
    sqrt: "\\sqrt{ }",
    supsub: "^{ }_{ }",
    matrix: "\\begin{pmatrix}\n",
    cases: "\\begin{cases}\n",
    aligned: "\\begin{aligned}\n",
  };
  for (const [kind, expected] of Object.entries(expectedStarts)) {
    // data-body is the hidden CodeMirror mirror; clear the visible editor so
    // the next snippet starts from an empty document without a stale mirror.
    await editor.fill("");
    await expect(editor).toHaveText("");
    await editor.focus();
    await page.locator(`[data-insert-latex-snippet="${kind}"]`).click();
    await expect(body).toHaveValue(
      new RegExp(`^${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
    );
  }

  const popupPromise = page.waitForEvent("popup");
  await page
    .locator('.pane-layout-controls [data-pane-popout="writing"]')
    .click();
  const popup = await popupPromise;
  const popupBody = popup.locator("[data-body]");
  const popupEditor = popup.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  await popupEditor.fill("");
  await expect(popupEditor).toHaveText("");
  await popup.locator('[data-insert-latex-snippet="matrix"]').click();
  await expect(popupBody).toHaveValue(/\\begin\{pmatrix\}\n/);
  await expect(body).toHaveValue(await popupBody.inputValue());
  await popup.close();
});

test("画像参照を含む未保存の変更を公開前に保存してからPRを作成する", async ({
  page,
}) => {
  const assetId = "55555555-5555-4555-8555-555555555555";
  const approvedDocument = {
    ...documentItem,
    status: "approved" as const,
    body: "## 画像\n\n公開前の本文です。",
  };
  const requests: Array<{ method: string; path: string; body?: unknown }> = [];

  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const body = request.postDataJSON?.() ?? undefined;
    requests.push({ method: request.method(), path: url.pathname, body });
    if (url.pathname === "/api/admin/editor/documents") {
      await route.fulfill({
        json: {
          documents: [approvedDocument],
          mentionNames: [],
          scope: {
            email: "alice@example.com",
            subjects: ["mathematics"],
            isManager: true,
          },
        },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents/doc-1") {
      if (request.method() === "PATCH") {
        await route.fulfill({ json: { ok: true } });
      } else {
        await route.fulfill({
          json: { document: approvedDocument, comments: [] },
        });
      }
      return;
    }
    if (url.pathname.endsWith("/assets")) {
      await route.fulfill({ json: { assets: [] } });
      return;
    }
    if (url.pathname.endsWith("/revisions")) {
      await route.fulfill({ json: { revisions: [] } });
      return;
    }
    if (url.pathname.endsWith("/publication-review")) {
      await route.fulfill({ json: {} });
      return;
    }
    if (url.pathname.endsWith("/publish")) {
      await route.fulfill({ json: { ok: true, pending: true } });
      return;
    }
    await route.fulfill({ json: { ok: true } });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await page
    .locator("[data-body]")
    .fill(`## 画像\n\n![図](asset://${assetId})`);
  await page.getByRole("button", { name: "公開する" }).click();
  await page
    .locator("[data-approval-dialog]")
    .locator("[data-approval-confirm]")
    .click();

  await expect
    .poll(() =>
      requests.findIndex((request) => request.path.endsWith("/publish")),
    )
    .toBeGreaterThan(-1);
  const publishIndex = requests.findIndex((request) =>
    request.path.endsWith("/publish"),
  );
  const saveIndex = requests.findIndex(
    (request) =>
      request.method === "PATCH" &&
      request.path === "/api/admin/editor/documents/doc-1",
  );
  expect(saveIndex).toBeGreaterThanOrEqual(0);
  expect(saveIndex).toBeLessThan(publishIndex);
  expect((requests[saveIndex]?.body as { body?: string }).body).toContain(
    `asset://${assetId}`,
  );
});

test("LaTeXの自動保存中に公開すると最新の数式を保存してから公開する", async ({
  page,
}) => {
  const approvedDocument = {
    ...documentItem,
    status: "approved" as const,
    published_at: null,
    publication_pr_url: null,
  };
  await mockAdminApi(page, undefined, approvedDocument);
  const patches: Array<Record<string, unknown>> = [];
  const events: string[] = [];
  let firstPatchStarted!: () => void;
  const firstPatchStartedPromise = new Promise<void>((resolve) => {
    firstPatchStarted = resolve;
  });
  let releaseFirstPatch!: () => void;
  const firstPatchGate = new Promise<void>((resolve) => {
    releaseFirstPatch = resolve;
  });
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patches.push(route.request().postDataJSON() as Record<string, unknown>);
    events.push(`PATCH:${patches.length}`);
    if (patches.length === 1) {
      firstPatchStarted();
      await firstPatchGate;
    }
    await route.fulfill({
      json: { ok: true, updatedAt: "2026-11-04T00:00:00.000Z" },
    });
  });
  let publishFormState: { body: string; dirty: string | null } | null = null;
  await page.route(
    "**/api/admin/editor/documents/doc-1/publish",
    async (route) => {
      publishFormState = await page.evaluate(() => ({
        body:
          document.querySelector<HTMLTextAreaElement>("[data-body]")?.value ??
          "",
        dirty:
          document.querySelector<HTMLElement>("[data-editor-workspace]")
            ?.dataset.unsavedChanges ?? null,
      }));
      events.push("publish");
      await route.fulfill({ json: { ok: true, pending: true } });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  await expect(
    page.locator('[data-editor-workspace][data-editor-initialized="true"]'),
  ).toBeVisible();
  const body = page.locator(
    '.body-codemirror .cm-content[aria-label="本文（Markdown）"]',
  );
  const bodySource = page.locator("[data-body]");
  await expect(bodySource).toHaveValue(documentItem.body);
  await body.fill("$$x$$");
  await expect(bodySource).toHaveValue("$$x$$");
  await firstPatchStartedPromise;
  expect(patches[0]?.body).toBe("$$x$$");
  await body.fill("$$x + 1$$");
  await expect(bodySource).toHaveValue("$$x + 1$$");
  await expect(page.locator("[data-editor-workspace]")).toHaveAttribute(
    "data-unsaved-changes",
    "true",
  );
  await page.getByRole("button", { name: "公開する" }).click();
  await page
    .locator("[data-approval-dialog]")
    .locator("[data-approval-confirm]")
    .click();

  releaseFirstPatch();
  await expect.poll(() => patches.length).toBe(2);
  await expect.poll(() => events.includes("publish")).toBe(true);
  expect(events.indexOf("PATCH:2")).toBeLessThan(events.indexOf("publish"));
  expect(patches[1]?.body).toBe("$$x + 1$$");
  expect(publishFormState).toMatchObject({ body: "$$x + 1$$" });
});

test("E-14: 編集画面から戻ると編集・フィードバック一覧へ移動する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/articles/");
  await page.goto("./admin/editor/?new=1");
  await expect(page.locator("[data-editor-workspace]")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/articles\/?(?:$|#)/);
});

test("既存記事を一覧から開いても編集画面は先頭から表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.goto("./admin/articles/");
  await expect(page.locator('[data-document-id="doc-1"]')).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 600));
  await page.locator('[data-document-id="doc-1"]').click();

  await expect(page).toHaveURL(/\/admin\/editor\/\?document=doc-1/);
  await expect(page.locator('[name="title"]')).toHaveValue("群の定義");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("E-8: 入力内容は自動保存され、手動保存UIを表示しない", async ({
  page,
}) => {
  await mockAdminApi(page);
  let documentCreateCount = 0;
  let createdPayload: Record<string, unknown> | undefined;
  await page.route("**/api/admin/editor/documents", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    documentCreateCount += 1;
    createdPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 201, json: { ok: true, id: "doc-new" } });
  });
  let revisionLoads = 0;
  await page.route(
    "**/api/admin/editor/documents/doc-new/revisions",
    async (route) => {
      revisionLoads += 1;
      await route.fulfill({ json: { revisions: [] } });
    },
  );
  await page.goto("./admin/editor/?new=1");
  await expect(page.locator("[data-autosave-toggle]")).toHaveCount(0);
  await expect(page.locator("[data-save-document]")).toHaveCount(0);
  const latexBody = "数式も入力時に保存されます。\n\n$$\n\\frac{a}{b}\n$$";
  await page.locator("[data-body]").fill(latexBody);
  await expect.poll(() => documentCreateCount).toBe(1);
  expect(createdPayload).toMatchObject({
    title: "",
    summary: "",
    status: "draft",
    body: latexBody,
  });
  expect(createdPayload?.slug).toMatch(/^new-article-[a-z0-9-]+$/);
  await expect(page).toHaveURL(/\?document=doc-new$/);
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );
  await expect.poll(() => revisionLoads).toBe(1);
});

test("新規原稿の自動保存内容は再読み込み後も復元できる", async ({ page }) => {
  await mockAdminApi(page);
  let savedDocument: Record<string, unknown> | null = null;
  await page.route("**/api/admin/editor/documents", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    savedDocument = {
      ...documentItem,
      ...(route.request().postDataJSON() as Record<string, unknown>),
      id: "doc-durable",
      status: "draft",
    };
    await route.fulfill({
      status: 201,
      json: { ok: true, id: "doc-durable" },
    });
  });
  await page.route(
    "**/api/admin/editor/documents/doc-durable",
    async (route) => {
      if (route.request().method() === "PATCH") {
        savedDocument = {
          ...savedDocument,
          ...(route.request().postDataJSON() as Record<string, unknown>),
          updated_at: "2026-11-16T00:00:00.000Z",
        };
        await route.fulfill({
          json: { ok: true, updatedAt: "2026-11-16T00:00:00.000Z" },
        });
        return;
      }
      await route.fulfill({
        json: { document: savedDocument, comments: [] },
      });
    },
  );
  await page.route(
    "**/api/admin/editor/documents/doc-durable/revisions",
    (route) => route.fulfill({ json: { revisions: [] } }),
  );

  await page.goto("./admin/editor/?new=1");
  await page.locator('[name="title"]').fill("再読み込み確認用の記事");
  const body = "保存後にもう一度読み込みます。";
  await page.locator("[data-body]").fill(body);
  await expect(page).toHaveURL(/\?document=doc-durable$/);
  await expect.poll(() => savedDocument?.body).toBe(body);
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );

  await page.reload();
  await expect(page.locator('[name="title"]')).toHaveValue(
    "再読み込み確認用の記事",
  );
  await expect(page.locator("[data-body]")).toHaveValue(body);
});

test("新規原稿の自動保存中に別の記事へ切り替えても入力先を混同しない", async ({
  page,
}) => {
  await mockAdminApi(page);
  const payloads: Record<string, unknown>[] = [];
  let firstPostStarted!: () => void;
  const firstPostStartedPromise = new Promise<void>((resolve) => {
    firstPostStarted = resolve;
  });
  let releaseFirstPost!: () => void;
  const firstPostReleasePromise = new Promise<void>((resolve) => {
    releaseFirstPost = resolve;
  });
  await page.route("**/api/admin/editor/documents", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    payloads.push(route.request().postDataJSON() as Record<string, unknown>);
    if (payloads.length === 1) {
      firstPostStarted();
      await firstPostReleasePromise;
      try {
        await route.fulfill({
          status: 201,
          json: { ok: true, id: "doc-first" },
        });
      } catch {
        // 別記事への切り替えで最初のリクエストが中断される場合がある。
      }
      return;
    }
    await route.fulfill({ status: 201, json: { ok: true, id: "doc-second" } });
  });

  await page.goto("./admin/editor/?new=1");
  await page.locator("[data-body]").fill("最初の新規原稿");
  await firstPostStartedPromise;
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("link", { name: "編集・フィードバックへ戻る" }).click();
  await expect(page).toHaveURL(/\/admin\/articles\/?$/);
  await expect(page.locator('[data-document-id="doc-1"]')).toHaveCount(1);
  await page
    .locator('[data-document-id="doc-1"]')
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(page.locator('[name="documentId"]')).toHaveValue("doc-1");
  releaseFirstPost();
  await expect(page).not.toHaveURL(/\?document=doc-first$/);
  await expect(page.locator('[name="title"]')).toHaveValue("群の定義");
  await expect(page.locator("[data-body]")).toHaveValue(documentItem.body);
  expect(payloads).toHaveLength(1);
});

test("既存記事を公開審査で承認すると公開操作を利用できる", async ({ page }) => {
  const savedDocument: Record<string, unknown> = {
    ...documentItem,
    status: "in-review",
    published_at: null,
    publication_pr_url: null,
    publication_review_stage: "project-leader",
  };
  await mockAdminApi(page, undefined, savedDocument);
  let reviewDecisions = 0;
  let revisionLoads = 0;
  await page.route(editorDocumentListRoute, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      json: {
        documents: [savedDocument],
        mentionNames: [],
        scope: {
          email: "alice@example.com",
          subjects: ["mathematics"],
          isManager: true,
        },
      },
    });
  });
  await page.route(
    "**/api/admin/editor/documents/doc-1/publication-review",
    async (route) => {
      if (route.request().method() === "GET") {
        const approved = savedDocument.status === "approved";
        await route.fulfill({
          json: {
            stage: approved ? null : "project-leader",
            canCompleteWriting: false,
            canDecide: !approved,
            feedbackTaskTotal: 1,
            feedbackTaskDone: 1,
            feedbackComplete: true,
          },
        });
        return;
      }
      reviewDecisions += 1;
      Object.assign(savedDocument, {
        status: "approved",
        publication_review_stage: null,
        updated_at: "2026-11-04T00:00:00.000Z",
      });
      await route.fulfill({ json: { ok: true, status: "approved" } });
    },
  );
  await page.route(
    "**/api/admin/editor/documents/doc-1/revisions",
    async (route) => {
      revisionLoads += 1;
      await route.fulfill({ json: { revisions: [] } });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  await expect.poll(() => revisionLoads).toBe(1);
  await page.locator("[data-publication-review]").click();
  await page
    .locator("[data-publication-review-dialog]")
    .getByRole("button", { name: "承認する" })
    .click();
  await expect.poll(() => reviewDecisions).toBe(1);
  await expect(page.locator('[name="status"]')).toHaveValue("approved");
  await expect(page.locator("[data-publish-document]")).toBeVisible();
  await expect(page.locator("[data-schedule-document]")).toBeVisible();
});

test("公開済み記事を編集すると新しい版を保存し公開版を保持する", async ({
  page,
}) => {
  let currentDocument: Omit<typeof documentItem, "published_at" | "status"> & {
    status: "draft" | "in-review" | "approved";
    published_at: string;
    current_version_id: string;
    published_version_id: string;
    publication_review_stage: string | null;
  } = {
    ...documentItem,
    status: "approved" as const,
    published_at: "2026-08-30T01:34:00.000Z",
    current_version_id: "version-public",
    published_version_id: "version-public",
    publication_review_stage: null,
  };
  const savedPayloads: Record<string, unknown>[] = [];
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/editor/documents") {
      await route.fulfill({
        json: {
          documents: [currentDocument],
          mentionNames: ["Alice", "Bob"],
          scope: {
            email: "alice@example.com",
            subjects: ["mathematics"],
            isManager: true,
          },
        },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents/doc-1") {
      if (request.method() === "PATCH") {
        const payload = request.postDataJSON() as Record<string, unknown>;
        savedPayloads.push(payload);
        currentDocument = {
          ...currentDocument,
          body: String(payload.body ?? currentDocument.body),
          status: "draft",
          updated_at: "2026-08-31T01:34:00.000Z",
          current_version_id: "version-next",
        };
        await route.fulfill({
          json: {
            ok: true,
            status: "draft",
            updatedAt: currentDocument.updated_at,
            versionId: "version-next",
            currentVersionId: "version-next",
          },
        });
        return;
      }
      await route.fulfill({
        json: { document: currentDocument, comments: [] },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents/doc-1/revisions") {
      await route.fulfill({
        json: {
          revisions: [
            {
              id: "version-next",
              title: currentDocument.title,
              summary: currentDocument.summary,
              body: currentDocument.body,
              status: "draft",
              saved_by: "alice@example.com",
              saved_at: currentDocument.updated_at,
              is_current_version: 1,
              is_published_version: 0,
            },
            {
              id: "version-public",
              title: documentItem.title,
              summary: documentItem.summary,
              body: documentItem.body,
              status: "approved",
              saved_by: "alice@example.com",
              saved_at: documentItem.updated_at,
              is_current_version: 0,
              is_published_version: 1,
            },
          ],
          feedbackRequests: [],
        },
      });
      return;
    }
    if (url.pathname.endsWith("/publication-review")) {
      if (request.method() === "POST") {
        currentDocument = {
          ...currentDocument,
          status: "in-review",
          publication_review_stage: "project-leader",
        };
        await route.fulfill({
          json: {
            ok: true,
            status: "in-review",
            stage: "project-leader",
          },
        });
        return;
      }
      const hasNewVersion =
        currentDocument.current_version_id !==
        currentDocument.published_version_id;
      const reviewStage = currentDocument.publication_review_stage ?? null;
      await route.fulfill({
        json: {
          stage: reviewStage,
          canCompleteWriting: hasNewVersion && !reviewStage,
          canDecide: Boolean(reviewStage),
          feedbackTaskTotal: hasNewVersion ? 1 : 0,
          feedbackTaskDone: hasNewVersion ? 1 : 0,
          feedbackComplete: hasNewVersion,
        },
      });
      return;
    }
    if (url.pathname.endsWith("/assets")) {
      await route.fulfill({ json: { assets: [] } });
      return;
    }
    if (url.pathname === "/api/admin/article-reports") {
      await route.fulfill({
        json: {
          reports: [],
          pagination: { limit: 200, hasMore: false, nextCursor: null },
        },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/taxonomy") {
      await route.fulfill({ json: { catalog: [] } });
      return;
    }
    if (url.pathname === "/api/admin/editor/catalog") {
      await route.fulfill({ json: { catalog: [] } });
      return;
    }
    if (url.pathname === "/api/admin/personal-workspace") {
      await route.fulfill({ json: { privateNote: "", updatedAt: null } });
      return;
    }
    await route.fulfill({ json: {} });
  });

  await page.goto("./admin/editor/?document=doc-1");
  await expect(page.locator("[data-create-update-proposal]")).toHaveCount(0);
  const body = page.locator("[data-body]");
  await expect(body).not.toHaveAttribute("readonly", "");
  const bodyEditorContent = page
    .locator(".body-codemirror .cm-content")
    .first();
  const nextBody = `${documentItem.body}\n\n保存版への追記`;
  if (await bodyEditorContent.count()) await bodyEditorContent.fill(nextBody);
  else await body.fill(nextBody);

  await expect.poll(() => savedPayloads.length).toBe(1);
  await expect
    .poll(() => currentDocument.current_version_id)
    .toBe("version-next");
  await expect(page.locator("[data-save-message]")).toContainText(
    "修正を自動保存しました",
  );
  await expect(page.locator("[data-document-version-label]")).toContainText(
    "公開版のまま保持",
  );
  await expect(page.locator('[name="status"]')).toHaveValue("draft");
  await expect(page.locator("[data-revision-list]")).toContainText(
    "最新保存版",
  );
  await expect(page.locator("[data-revision-list]")).toContainText("公開版");
  expect(currentDocument.published_version_id).toBe("version-public");
  expect(savedPayloads[0]?.body).toBe(nextBody);
  const completeButton = page.locator("[data-complete-writing]");
  await expect(completeButton).toBeVisible();
  await expect(completeButton).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await completeButton.click();
  await expect(page.locator("[data-save-message]")).toContainText(
    "フィードバック完了として公開審査を開始しました",
  );
});

test("連続入力中の自動保存は同じ原稿を重複更新しない", async ({ page }) => {
  await mockAdminApi(page);
  let patchCount = 0;
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patchCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 250));
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("./admin/editor/?document=doc-1");

  await page.locator("details.metadata > summary").click();
  await page.locator('[name="title"]').fill("保存連打のテスト");
  await expect.poll(() => patchCount).toBe(1);
  expect(patchCount).toBe(1);
});

test("E-1: 固定ツールバーから作業ガイドを別タブで開ける", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?new=1");

  const guide = page.getByRole("link", { name: "手順 ↗" });
  await expect(guide).toHaveAttribute("href", "/admin/guide/?project=atlas");
  await expect(guide).toHaveAttribute("target", "_blank");
  await expect(guide).toBeVisible();
});

test("V-2: フィードバック担当者と依頼内容を選んで保存できる", async ({
  page,
}) => {
  await mockAdminApi(page);
  let reviewRequestUrl = "";
  await page.route("**/api/admin/editor/review-requests**", async (route) => {
    reviewRequestUrl = route.request().url();
    await route.fulfill({
      json: {
        reviewers: [
          {
            email: "bob@example.com",
            displayName: "Bob",
            subjects: ["mathematics"],
          },
          {
            email: "carol@example.com",
            displayName: "Carol",
            subjects: ["physics"],
          },
        ],
      },
    });
  });
  let assignment: Record<string, unknown> | null = null;
  await page.route(
    "**/api/admin/editor/review-requests/doc-1",
    async (route) => {
      assignment = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  await page.getByRole("button", { name: "フィードバックを依頼する" }).click();
  const dialog = page.locator("[data-review-request-dialog]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("option")).toContainText([
    "担当者を選択",
    "この分野の担当者全員",
    "Bob",
  ]);
  await expect(dialog.locator("option", { hasText: "Carol" })).toHaveCount(0);
  await dialog
    .locator("[data-review-request-assignee]")
    .selectOption("bob@example.com");
  await dialog
    .locator("[data-review-request-note]")
    .fill("定義と例を重点確認してください");
  await dialog
    .getByRole("button", { name: "フィードバックを依頼する" })
    .click();

  await expect
    .poll(() => assignment)
    .toEqual({
      reviewerEmails: ["bob@example.com"],
      note: "定義と例を重点確認してください",
    });
  expect(new URL(reviewRequestUrl).searchParams.get("documentId")).toBe(
    "doc-1",
  );
  await expect(page.locator("[data-save-message]")).toHaveText(
    "フィードバックを依頼しました。",
  );
});

test("既存の未完了依頼を重ねず、画面上部から取り下げられる", async ({
  page,
}) => {
  const activeRequest = {
    task_id: "feedback-task-1",
    title: "フィードバック依頼：群の定義",
    details: "確認してください。",
    status: "open",
    assignee_email: "bob@example.com",
    created_at: "2026-08-20T00:00:00.000Z",
    requester_display_name: "Alice",
    created_by: "alice@example.com",
    canUpdate: true,
    canWithdraw: true,
  };
  await mockAdminApi(
    page,
    { email: "alice@example.com", subjects: ["mathematics"], isManager: true },
    { ...documentItem, status: "in-review" },
    [activeRequest],
  );
  await page.route(
    "**/api/admin/editor/documents/doc-1/publication-review",
    async (route) => {
      await route.fulfill({
        json: {
          canCompleteWriting: true,
          feedbackTaskTotal: 1,
          feedbackTaskDone: 0,
          feedbackComplete: false,
        },
      });
    },
  );
  await page.route(
    /\/api\/admin\/editor\/review-requests\?documentId=doc-1$/,
    async (route) => {
      await route.fulfill({
        json: {
          requests: [
            {
              id: "doc-1",
              reviewer_email: "bob@example.com",
              activeReviewerEmails: ["bob@example.com"],
              hasActiveAllReviewerRequest: false,
            },
          ],
          reviewers: [
            {
              email: "bob@example.com",
              displayName: "Bob",
              subjects: ["mathematics"],
            },
            {
              email: "carol@example.com",
              displayName: "Carol",
              subjects: ["mathematics"],
            },
          ],
        },
      });
    },
  );
  let withdrawalRequest = false;
  await page.route(
    "**/api/admin/editor/review-requests/doc-1/feedback-task-1/withdraw",
    async (route) => {
      withdrawalRequest = true;
      await route.fulfill({
        json: { ok: true, withdrawn: true, documentStatus: "draft" },
      });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  const manageRequests = page.getByRole("button", {
    name: "未完了の依頼を管理・取り下げ",
  });
  await expect(manageRequests).toBeVisible();
  await manageRequests.click();
  const requestHistory = page.locator("[data-feedback-request-history-panel]");
  await expect(requestHistory).toHaveAttribute("open", "");
  const withdrawButton = requestHistory.getByRole("button", {
    name: "依頼を取り下げる",
  });
  await expect(withdrawButton).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await withdrawButton.click();
  await expect.poll(() => withdrawalRequest).toBe(true);
  await expect(page.locator("[data-save-message]")).toHaveText(
    "依頼を取り下げ、記事を下書きに戻しました。",
  );

  // Returning to the top reveals the toolbar. Keep focus on its action while
  // Playwright scrolls the button into view for the pointer click.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const requestAdditionalFeedback = page.getByRole("button", {
    name: "追加でフィードバックを依頼",
  });
  await requestAdditionalFeedback.focus();
  await expect(requestAdditionalFeedback).toBeFocused();
  await expect(page.locator(".editor-workspace")).not.toHaveAttribute(
    "data-toolbar-hidden",
    "",
  );
  await requestAdditionalFeedback.click();
  const dialog = page.locator("[data-review-request-dialog]");
  const reviewerSelect = dialog.locator("[data-review-request-assignee]");
  expect(
    await reviewerSelect
      .locator('option[value="bob@example.com"]')
      .evaluate((option: HTMLOptionElement) => option.disabled),
  ).toBe(true);
  expect(
    await reviewerSelect
      .locator('option[value="carol@example.com"]')
      .evaluate((option: HTMLOptionElement) => option.disabled),
  ).toBe(false);
  expect(
    await reviewerSelect
      .locator('option[value="bob@example.com"]')
      .evaluate((option: HTMLOptionElement) => option.selected),
  ).toBe(false);
});

test("V-3: 依頼先未選択でもキャンセルできる", async ({ page }) => {
  await mockAdminApi(page);
  await page.route("**/api/admin/editor/review-requests**", async (route) => {
    await route.fulfill({
      json: {
        reviewers: [
          {
            email: "bob@example.com",
            displayName: "Bob",
            subjects: ["mathematics"],
          },
        ],
      },
    });
  });
  await page.goto("./admin/editor/?document=doc-1");

  await page.getByRole("button", { name: "フィードバックを依頼する" }).click();
  const dialog = page.locator("[data-review-request-dialog]");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).not.toBeVisible();
});

test("通知から開いたワークスペースで担当フィードバックを完了にできる", async ({
  page,
}) => {
  await mockAdminApi(
    page,
    {
      email: "bob@example.com",
      subjects: ["mathematics"],
      isManager: false,
    },
    documentItem,
    [
      {
        task_id: "task-feedback",
        title: "群の定義を査読する",
        details: "定義と例を確認してください。",
        status: "open",
        assignee_email: "bob@example.com",
        created_by: "alice@example.com",
        created_at: "2026-08-20T00:00:00.000Z",
        updated_at: "2026-08-20T00:00:00.000Z",
        requester_display_name: "Alice",
        participation: {
          started_count: 0,
          started_by: [],
          started_by_me: false,
          can_start: true,
          completion_confirmed_count: 0,
          completion_confirmed_by: [],
          completion_confirmed_by_me: false,
          can_confirm_completion: true,
          completion_rule_label: "担当者と依頼者、または担当者2名の確認で完了",
          completion_progress_label: "担当者の確認 0名・依頼者 未確認",
        },
        canUpdate: true,
      },
    ],
  );
  const taskActions: Array<Record<string, unknown>> = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/admin/operations/tasks/task-feedback")) {
      taskActions.push(request.postDataJSON() as Record<string, unknown>);
    }
  });
  await page.goto("./admin/editor/?document=doc-1");

  const task = page.locator(".feedback-request-history-item");
  await expect(task).toContainText("群の定義を査読する");
  await task.getByRole("button", { name: "着手済みにする" }).click();
  await task.getByRole("button", { name: "完了を確認" }).click();
  await expect.poll(() => taskActions).toHaveLength(2);
  expect(taskActions[0]).toMatchObject({ started: true });
  expect(taskActions[1]).toMatchObject({ completionConfirmed: true });
  await expect(page.locator("[data-save-message]")).toHaveText(
    "完了確認を記録しました。",
  );
});

test("V-4: 確認済み操作後も展開した返信を保持する", async ({ page }) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");

  const thread = page.locator(".comment-thread").first();
  await thread.locator("[data-toggle-replies]").click();
  await expect(thread.locator("[data-replies]")).not.toHaveAttribute(
    "hidden",
    "",
  );
  await thread.locator("[data-comment-action=acknowledge]").first().click();
  await expect(thread.locator("[data-replies]")).not.toHaveAttribute(
    "hidden",
    "",
  );
  await expect(thread.locator("[data-toggle-replies]")).toHaveText(
    "返信を隠す",
  );
});

test("H-1: 保存版と現在の本文の差分を表示できる", async ({ page }) => {
  await mockAdminApi(page);
  await page.route(
    "**/api/admin/editor/documents/doc-1/revisions",
    async (route) => {
      await route.fulfill({
        json: {
          revisions: [
            {
              id: "revision-1",
              title: "群の定義",
              summary: "旧要約",
              body: "## 群\n\n古い本文です。",
              status: "draft",
              saved_by: "alice@example.com",
              saved_at: "2026-08-19T00:00:00.000Z",
            },
          ],
        },
      });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-revision-before]")).toHaveCount(1);
  await expect(page.locator("[data-revision-after]")).toHaveValue("current");
  await expect(page.locator("[data-revision-diff]")).toContainText(
    "- 古い本文です。",
  );
  await expect(page.locator("[data-revision-diff]")).toContainText(
    "+ 群の本文です。",
  );
  await expect(page.locator(".revision-diff-line.is-removed")).toContainText(
    "- 古い本文です。",
  );
  await expect(page.locator(".revision-diff-line.is-added")).toContainText(
    "+ 群の本文です。",
  );
});

test("H-3: 版履歴を保存前の入力欄へ安全に反映できる", async ({ page }) => {
  await mockAdminApi(page);
  await page.route(
    "**/api/admin/editor/documents/doc-1/revisions",
    async (route) => {
      await route.fulfill({
        json: {
          revisions: [
            {
              id: "revision-1",
              title: "群の定義（旧版）",
              summary: "旧要約",
              body: "## 群\n\n旧版の本文です。",
              status: "draft",
              saved_by: "alice@example.com",
              saved_at: "2026-08-19T00:00:00.000Z",
            },
          ],
        },
      });
    },
  );
  let patchCount = 0;
  page.on("request", (request) => {
    if (
      request.url().includes("/api/admin/editor/documents/doc-1") &&
      request.method() === "PATCH"
    ) {
      patchCount += 1;
    }
  });
  await page.goto("./admin/editor/?document=doc-1");

  await expect(page.locator("[data-revision-before]")).toHaveCount(1);
  await page.locator("[data-revision-restore]").click();
  await expect(page.locator('input[name="title"]')).toHaveValue(
    "群の定義（旧版）",
  );
  await expect(page.locator('textarea[name="body"]')).toHaveValue(
    "## 群\n\n旧版の本文です。",
  );
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力欄へ反映しました",
  );
  expect(patchCount).toBe(0);
});

test("H-2: 版履歴を査読コメント枠から独立して配置する", async ({ page }) => {
  await mockAdminApi(page);
  await page.goto("./admin/editor/?document=doc-1");

  const revisionWorkspace = page.locator(".revision-workspace");
  await expect(revisionWorkspace).toBeVisible();
  await expect(revisionWorkspace).toContainText("版履歴・差分確認");
  expect(
    await revisionWorkspace.evaluate((element) =>
      Boolean(element.closest(".review-panel")),
    ),
  ).toBe(false);
  await expect(page.locator(".editor-split + .revision-workspace")).toHaveCount(
    1,
  );
});

test("CM-1: コメントと返信に本文とは独立したタグを付与・絞り込みできる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  let commentPayload: Record<string, unknown> | null = null;
  await page.route(
    "**/api/admin/editor/documents/doc-1/comments",
    async (route) => {
      commentPayload = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  const mainTag = page.locator(
    '.review-pane-content > .comment-tags [data-comment-tag="定義不足"]',
  );
  await mainTag.click();
  await expect(mainTag).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-comment-body]").fill("定義を補足してください。");
  await page.locator("[data-send-comment]").click();
  await expect
    .poll(() => commentPayload)
    .toMatchObject({
      body: "定義を補足してください。",
      tags: ["定義不足"],
    });
  expect((commentPayload as unknown as { body: string }).body).not.toContain(
    "[定義不足]",
  );

  const thread = page.locator('[data-comment-context="comment-1"]');
  await thread.locator("[data-open-reply]").click();
  const replyTag = thread.locator('[data-comment-tag="根拠確認"]');
  await replyTag.click();
  await expect(replyTag).toHaveAttribute("aria-pressed", "true");
  await expect(thread.locator("[data-reply-body]")).toHaveValue("");

  await page.locator("[data-comment-tag-filter]").selectOption("根拠確認");
  await expect(
    page.locator('[data-comment-context="comment-1"]'),
  ).toBeVisible();
  await page.locator("[data-comment-tag-filter]").selectOption("数式確認");
  await expect(page.locator("[data-comment-list]")).toContainText(
    "コメントはありません",
  );
});

test("CM-2: 本文の選択解除時に直前の選択内容を破棄する", async ({ page }) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");

  const body = page.locator("[data-body]");
  await body.evaluate((element: HTMLTextAreaElement) => {
    element.focus();
    element.setSelectionRange(0, 4);
    element.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await expect(page.locator("[data-selection-action]")).toBeHidden();
  await expect(page.locator("[data-selected-ranges]")).toBeVisible();
  await expect(page.locator("[data-comment-selection]")).toContainText(
    "最初の選択範囲を自動で添付しました",
  );

  await body.evaluate((element: HTMLTextAreaElement) => {
    element.setSelectionRange(0, 0);
    element.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await expect(page.locator("[data-selection-action]")).toBeHidden();
  await expect(page.locator("[data-comment-selection]")).toContainText(
    "選択範囲を1件添付中",
  );

  await body.evaluate((element: HTMLTextAreaElement) => {
    element.setSelectionRange(5, 9);
    element.dispatchEvent(new Event("select", { bubbles: true }));
  });
  await expect(page.locator("[data-selection-action]")).toBeVisible();
  await page.locator("[data-comment-body]").click();
  await expect(page.locator("[data-selection-action]")).toBeHidden();
});

test("CM-3: 本文から消えた元文章もコメントの引用として保持する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    const quotedComments = [
      {
        ...comments[0],
        selections: [
          {
            selection_start: 10,
            selection_end: 19,
            selection_text: "削除済みの元文章",
          },
        ],
      },
      ...comments.slice(1),
    ];
    await route.fulfill({
      json: { document: documentItem, comments: quotedComments },
    });
  });
  await page.goto("./admin/editor/?document=doc-1");

  const quote = page.locator(
    '[data-comment-context="comment-1"] .comment-quote',
  );
  await expect(quote).toContainText("対象の文章");
  await expect(quote).toContainText("削除済みの元文章");
  await expect(page.locator("[data-body]")).not.toHaveValue(/削除済みの元文章/);
  await quote.getByRole("button", { name: "本文で確認" }).click();
  await expect(page.locator("[data-save-message]")).toHaveText(
    "元の文章は変更または削除されています。コメントには当時の内容を保持しています。",
  );
});

test("CM-7: 親コメントの記事引用を返信へ添付して送信できる", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  const quotedComments = [
    {
      ...comments[0],
      selections: [
        {
          selection_start: 5,
          selection_end: 10,
          selection_text: "群の本文です。",
        },
      ],
    },
    ...comments.slice(1),
  ];
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    await route.fulfill({
      json: { document: documentItem, comments: quotedComments },
    });
  });
  let replyPayload: Record<string, unknown> | null = null;
  await page.route(
    "**/api/admin/editor/documents/doc-1/comments",
    async (route) => {
      replyPayload = route.request().postDataJSON();
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  const thread = page.locator('[data-comment-context="comment-1"]');
  await thread.locator("[data-open-reply]").click();
  await thread.locator("[data-quote-reply]").click();
  await expect(page.locator("[data-selected-ranges]")).toContainText(
    "群の本文です。",
  );
  await thread.locator("[data-reply-body]").fill("引用箇所を修正しました。");
  await thread.locator("[data-send-reply]").click();

  await expect
    .poll(() => replyPayload)
    .toMatchObject({
      parentCommentId: "comment-1",
      body: "引用箇所を修正しました。",
      selections: [
        {
          start: 5,
          end: 10,
          text: "群の本文です。",
          source: "記事",
        },
      ],
    });
});

test("CK-1: 自分の確認済み反応を再クリックして取り消せる", async ({ page }) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  let toggled = false;
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    const updatedComments = [
      {
        ...comments[0],
        acknowledged_by: toggled ? null : "alice@example.com",
        acknowledged_by_emails: toggled ? [] : ["alice@example.com"],
        action_actor_counts: {
          ...comments[0].action_actor_counts,
          acknowledge: toggled
            ? []
            : [
                {
                  actor_email: "alice@example.com",
                  actor_display_name: "Alice",
                  count: 1,
                },
              ],
        },
      },
      ...comments.slice(1),
    ];
    await route.fulfill({
      json: { document: documentItem, comments: updatedComments },
    });
  });
  await page.route(
    "**/api/admin/editor/documents/doc-1/comments/comment-1",
    async (route) => {
      expect(route.request().postDataJSON()).toEqual({ action: "acknowledge" });
      toggled = true;
      await route.fulfill({ json: { ok: true } });
    },
  );
  await page.goto("./admin/editor/?document=doc-1");

  const action = page
    .locator('[data-comment-context="comment-1"]')
    .getByRole("button", { name: /確認済み/ });
  await expect(action).toHaveClass(/is-acted-by-me/);
  await action.click();
  await expect(action).not.toHaveClass(/is-acted-by-me/);
  await expect(action.locator(".comment-action-count")).toHaveText("0");
});

test("CK-4: 自動保存した本文をコメント状態変更後も保持する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  let documentPatchCount = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      request.method() === "PATCH" &&
      url.pathname === "/api/admin/editor/documents/doc-1"
    )
      documentPatchCount += 1;
  });
  await page.goto("./admin/editor/?document=doc-1");

  const body = page.locator("[data-body]");
  const bodyEditor = page.locator(".body-codemirror .cm-content");
  const unsavedBody = `${documentItem.body}\n\n未保存の追記です。`;
  await bodyEditor.fill(unsavedBody);
  await page
    .locator('[data-comment-context="comment-1"]')
    .getByRole("button", { name: /確認済み/ })
    .click();

  await expect(body).toHaveValue(unsavedBody);
  await expect.poll(() => documentPatchCount).toBe(1);
  const prevented = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    return !window.dispatchEvent(event);
  });
  expect(prevented).toBe(false);
});

test("CK-3: 新規コメントは確認済み0件の対応待ちで表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    await route.fulfill({
      json: {
        document: documentItem,
        comments: [
          {
            ...comments[0],
            id: "new-comment",
            acknowledged_at: null,
            acknowledged_by: null,
            acknowledged_by_emails: [],
            unacknowledged_by_emails: [],
            action_actor_counts: { acknowledge: [], unacknowledge: [] },
          },
        ],
      },
    });
  });
  await page.goto("./admin/editor/?document=doc-1");

  const thread = page.locator('[data-comment-context="new-comment"]');
  await expect(thread.locator(".thread-status")).toHaveText("対応待ち");
  await expect(thread.locator(".comment-action-count")).toHaveText([
    "0",
    "0",
    "0",
    "0",
  ]);
  await expect(
    thread.getByRole("button", { name: /確認済み/ }),
  ).not.toHaveClass(/is-acted-by-me/);
});

test("IM-1: 認証付き画像を取得してPreviewへBlob表示する", async ({ page }) => {
  await mockAdminApi(page);
  const assetId = "11111111-1111-4111-8111-111111111111";
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    await route.fulfill({
      json: {
        document: {
          ...documentItem,
          body: `## 図\n\n![群の図](asset://${assetId})`,
        },
        comments,
      },
    });
  });
  await page.route(
    "**/api/admin/editor/documents/doc-1/assets",
    async (route) => {
      await route.fulfill({
        json: {
          assets: [
            {
              id: assetId,
              filename: "group.gif",
              mediaType: "image/gif",
              bytes: 34,
              alt: "群の図",
              latexName: "group-diagram",
              createdAt: "2026-08-20T00:00:00.000Z",
              marker: `asset://${assetId}`,
            },
          ],
        },
      });
    },
  );
  await page.route(`**/api/admin/editor/assets/${assetId}`, async (route) => {
    await route.fulfill({
      contentType: "image/gif",
      body: Buffer.from(
        "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
        "base64",
      ),
    });
  });
  await page.goto("./admin/editor/?document=doc-1", {
    waitUntil: "domcontentloaded",
  });

  const previewImage = page
    .locator("[data-preview]")
    .locator(`[data-editorial-asset="${assetId}"]`);
  await expect(previewImage).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() =>
      previewImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBe(1);
  await expect(page.locator("[data-media-status]")).toHaveText("1件の素材");
});

test("既存原稿の応答でIDが欠落しても画像アップロード先を維持する", async ({
  page,
}) => {
  await mockAdminApi(page);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  let documentPosts = 0;
  let assetPosts = 0;
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    await route.fulfill({
      json: { document: { ...documentItem, id: undefined }, comments },
    });
  });
  await page.route(editorDocumentListRoute, async (route) => {
    if (route.request().method() === "POST") {
      documentPosts += 1;
      await route.fulfill({ status: 201, json: { ok: true, id: "new-doc" } });
    } else {
      await route.fulfill({
        json: {
          documents: [documentItem],
          mentionNames: [],
          scope: {
            email: "alice@example.com",
            subjects: ["mathematics"],
            isManager: true,
          },
        },
      });
    }
  });
  await page.route(
    "**/api/admin/editor/documents/doc-1/assets",
    async (route) => {
      if (route.request().method() === "POST") {
        assetPosts += 1;
        await route.fulfill({
          status: 201,
          json: {
            asset: {
              id: "55555555-5555-4555-8555-555555555555",
              filename: "diagram.png",
              mediaType: "image/png",
              bytes: png.byteLength,
              alt: "図",
              latexName: "diagram",
              createdAt: "2026-08-21T00:00:00.000Z",
              marker: "asset://55555555-5555-4555-8555-555555555555",
            },
          },
        });
      } else await route.fulfill({ json: { assets: [] } });
    },
  );

  await page.goto("./admin/editor/?document=doc-1");
  await expect(page.locator('[name="documentId"]')).toHaveValue("doc-1");
  await page.locator('[data-pane-tab="media"]').click();
  await page.locator("[data-media-input]").setInputFiles({
    name: "diagram.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.locator("[data-media-status]")).toHaveText(
    "画像を本文へ挿入しました。",
  );
  expect(assetPosts).toBe(1);
  expect(documentPosts).toBe(0);
});

test("IM-2: uploadから保存・参照解除・asset削除まで一連で成功する", async ({
  page,
}) => {
  const documentId = "22222222-2222-4222-8222-222222222222";
  const assetId = "33333333-3333-4333-8333-333333333333";
  const secondAssetId = "66666666-6666-4666-8666-666666666666";
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  let savedDocument: typeof documentItem | null = null;
  let assets: Array<Record<string, unknown>> = [];
  let deleteSucceeded = false;
  await page.route("**/api/admin/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/admin/editor/documents") {
      if (request.method() === "POST") {
        const payload = request.postDataJSON();
        savedDocument = {
          ...documentItem,
          ...payload,
          id: documentId,
          source_article_id: null,
          concept_id: payload.conceptId,
          writing_memo: payload.writingMemo,
          latex_engine: payload.latexEngine,
        };
        await route.fulfill({
          status: 201,
          json: { ok: true, id: documentId },
        });
      } else
        await route.fulfill({
          json: {
            documents: savedDocument ? [savedDocument] : [],
            mentionNames: [],
            scope: {
              email: "alice@example.com",
              subjects: ["mathematics"],
              isManager: true,
            },
          },
        });
      return;
    }
    if (url.pathname === `/api/admin/editor/documents/${documentId}`) {
      if (request.method() === "PATCH") {
        const payload = request.postDataJSON();
        savedDocument = { ...savedDocument!, ...payload, body: payload.body };
        await route.fulfill({ json: { ok: true } });
      } else
        await route.fulfill({
          json: { document: savedDocument, comments: [] },
        });
      return;
    }
    if (url.pathname === `/api/admin/editor/documents/${documentId}/assets`) {
      if (request.method() === "POST") {
        assets = [
          {
            id: assetId,
            filename: "diagram.png",
            mediaType: "image/png",
            bytes: png.byteLength,
            alt: "図",
            latexName: "diagram",
            createdAt: "2026-08-21T00:00:00.000Z",
            marker: `asset://${assetId}`,
          },
          {
            id: secondAssetId,
            filename: "second-diagram.png",
            mediaType: "image/png",
            bytes: png.byteLength,
            alt: "別の図",
            latexName: "second-diagram",
            createdAt: "2026-08-21T00:00:00.000Z",
            marker: `asset://${secondAssetId}`,
          },
        ];
        await route.fulfill({ status: 201, json: { asset: assets[0] } });
      } else await route.fulfill({ json: { assets } });
      return;
    }
    if (url.pathname.startsWith("/api/admin/editor/assets/")) {
      const deletingAssetId = url.pathname.split("/").at(-1);
      if (request.method() === "DELETE") {
        if (savedDocument?.body.includes(`asset://${deletingAssetId}`)) {
          await route.fulfill({
            status: 409,
            json: {
              error:
                "本文から画像参照を削除して原稿を保存してから、素材を削除してください。",
            },
          });
        } else {
          assets = assets.filter((asset) => asset.id !== deletingAssetId);
          deleteSucceeded = true;
          await route.fulfill({ json: { ok: true } });
        }
      } else
        await route.fulfill({
          contentType: "image/png",
          body: png,
        });
      return;
    }
    if (url.pathname === "/api/admin/personal-workspace") {
      await route.fulfill({ json: { privateNote: "", updatedAt: null } });
      return;
    }
    if (url.pathname.endsWith("/revisions")) {
      await route.fulfill({ json: { revisions: [] } });
      return;
    }
    if (url.pathname.endsWith("/publication-review")) {
      await route.fulfill({ json: {} });
      return;
    }
    await route.fulfill({ status: 404, json: { error: "Not found" } });
  });

  await page.goto("./admin/editor/?new=1");
  await page.locator('[name="title"]').fill("画像フローのテスト");
  await page.locator('[name="summary"]').fill("画像の一連操作を確認します。");
  await openMetadataDialog(page);
  await page.locator('[name="slug"]').fill("image-flow-test");
  await page.locator(".concept-id-advanced summary").click();
  await page
    .locator('[name="conceptId"]')
    .fill("math.group-theory.image-flow-test");
  await page.locator("[data-close-metadata-dialog]").click();
  await page.locator("[data-body]").fill("## 画像");

  await page.locator('[data-pane-tab="media"]').click();
  await page.locator("[data-media-alt]").fill("図");
  await page.locator("[data-media-input]").setInputFiles({
    name: "diagram.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(page.locator(".media-item-name b").first()).toHaveText(
    "diagram.png",
  );
  const previewImage = page
    .locator(`[data-editorial-asset="${assetId}"]`)
    .last();
  await expect(previewImage).toHaveAttribute("src", /^blob:/);

  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );
  await page
    .locator("[data-body]")
    .fill(
      `## 画像\n\n![図](asset://${assetId})\n![別の図](asset://${secondAssetId})`,
    );
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );
  await page
    .locator("[data-body]")
    .fill(
      `## 画像\n\n![別の図](asset://${secondAssetId})\n参照を削除しました。`,
    );
  await expect(page.locator("[data-save-message]")).toContainText(
    "入力内容を自動保存しました",
  );

  const deleteFirstAsset = page.locator(`[data-delete-asset="${assetId}"]`);
  await expect(deleteFirstAsset).toBeEnabled();
  page.once("dialog", (dialog) => dialog.accept());
  await deleteFirstAsset.click();
  await expect(page.locator("[data-media-status]")).toHaveText("1件の素材");
  await expect(page.locator(".media-item")).toHaveCount(1);
  expect(deleteSucceeded).toBe(true);
});

test("IM-3: 認証切れ等でHTMLが返った場合は画像として扱わず再試行案内を表示する", async ({
  page,
}) => {
  await mockAdminApi(page);
  const assetId = "44444444-4444-4444-8444-444444444444";
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    await route.fulfill({
      json: {
        document: {
          ...documentItem,
          body: `![表示できない図](asset://${assetId})`,
        },
        comments,
      },
    });
  });
  await page.route(
    "**/api/admin/editor/documents/doc-1/assets",
    async (route) => {
      await route.fulfill({ json: { assets: [] } });
    },
  );
  await page.route(`**/api/admin/editor/assets/${assetId}`, async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<html>login</html>",
    });
  });
  await page.goto("./admin/editor/?document=doc-1");

  await expect(
    page.locator("[data-preview] .editorial-image-error"),
  ).toHaveText("画像を表示できません。再読み込みしてください。");
  await expect(
    page.locator(`[data-editorial-asset="${assetId}"]`),
  ).not.toHaveAttribute("src", /api\/admin/);
});

test("E-1〜E-5/E-13: 全4枠を切り替え、四辺移動とライブ別窓同期が使える", async ({
  page,
}) => {
  await mockAdminApi(page);
  await page.addInitScript(() => {
    localStorage.removeItem("atlasez-editor-pane-layout");
    localStorage.removeItem("atlasez-editor-pane-keys");
  });
  await page.goto("./admin/editor/?new=1");

  await expect(page.locator(".document-sidebar")).toBeHidden();
  await expect(page.getByRole("button", { name: /[123]画面/ })).toHaveCount(0);
  await expect(page.locator(".editor-split > section:visible")).toHaveCount(2);
  for (const pane of ["writing", "preview"]) {
    await expect(page.locator(`[data-pane-tab="${pane}"]`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(`[data-editor-pane="${pane}"]`)).toBeVisible();
  }
  for (const pane of ["review", "media", "memo"]) {
    await expect(page.locator(`[data-pane-tab="${pane}"]`)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.locator(`[data-editor-pane="${pane}"]`)).toBeHidden();
  }

  await page.locator('[data-pane-tab="review"]').click();
  await expect(page.locator(".editor-split > section:visible")).toHaveCount(3);
  await expect(page.locator('[data-editor-pane="review"]')).toBeVisible();

  await page.locator('[data-pane-tab="media"]').click();
  await expect(page.locator(".editor-split > section:visible")).toHaveCount(4);
  for (const pane of ["writing", "preview", "media", "review"]) {
    await expect(
      page.locator(`[data-editor-pane="${pane}"] [data-pane-edge]`),
    ).toHaveCount(4);
  }
  await expect(page.locator('[data-pane-tab="memo"]')).toHaveCount(1);
  await expect(page.locator(".memo-area")).toHaveCount(1);
  await expect(page.locator(".memo-area")).toBeHidden();
  await page.locator('[data-pane-tab="memo"]').click();
  await expect(page.locator(".memo-area")).toBeVisible();
  await page.locator('[data-pane-tab="memo"]').click();
  await expect(page.locator(".memo-area")).toBeHidden();

  const writing = page.locator('[data-editor-pane="writing"]');
  const preview = page.locator('[data-editor-pane="preview"]');
  const review = page.locator('[data-editor-pane="review"]');
  await expect(writing.locator('[data-edge="left"]')).toBeDisabled();
  await expect(review.locator('[data-edge="right"]')).toBeDisabled();
  await writing.locator('[data-edge="top"]').click();
  await expect(writing).toHaveCSS("grid-row-start", "1");
  await expect(preview).toHaveCSS("grid-row-start", "2");
  await expect(writing.locator('[data-edge="top"]')).toBeDisabled();
  await preview.locator('[data-edge="top"]').click();
  await expect(writing).toHaveCSS("grid-row-start", "1");
  await expect(preview).toHaveCSS("grid-row-start", "1");
  await expect(review).toHaveCSS("grid-row-start", "2");
  await writing.locator('[data-edge="right"]').click();
  await expect(writing).toHaveCSS("grid-column-start", "2");
  await expect(preview).toHaveCSS("grid-column-start", "1");

  const popupPromise = page.waitForEvent("popup");
  await page
    .locator('.pane-layout-controls [data-pane-popout="writing"]')
    .click();
  const popup = await popupPromise;
  await expect(writing).toBeHidden();
  await expect(popup.locator("[data-body]")).toBeVisible();
  await popup.locator("[data-body]").fill("## 別窓\n\n同期された本文");
  await popup.close();
  await expect(page.locator("[data-body]")).toHaveValue(
    "## 別窓\n\n同期された本文",
  );
});

for (const resized of [false, true]) {
  test(`枠の四辺の矢印は全体が表示され操作できる（${resized ? "高さ変更後" : "標準高さ"}）`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 1100 });
    await mockAdminApi(page);
    await page.addInitScript((resized) => {
      localStorage.setItem(
        "atlasez-editor-pane-layout",
        JSON.stringify({
          visible: ["writing", "preview", "review", "media", "memo"],
          rows: [
            ["writing", "preview", "review"],
            ["media", "memo"],
          ],
        }),
      );
      if (resized)
        localStorage.setItem(
          "atlasez-editor-pane-heights",
          JSON.stringify({
            writing: 420,
            preview: 420,
            review: 420,
            media: 420,
            memo: 420,
          }),
        );
    }, resized);
    await page.goto("./admin/editor/?document=doc-1");
    await expect(page.locator("[data-pane-edge]")).toHaveCount(20);
    await expect(page.locator("[data-writing-memo]")).toHaveCSS(
      "resize",
      "none",
    );
    await expect(page.locator('[data-pane-resize="memo"]')).toBeVisible();
    await page.mouse.wheel(0, 1);
    for (const key of ["writing", "preview", "review", "media", "memo"]) {
      const panel = page.locator(`[data-editor-pane="${key}"]`);
      await panel.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const clipped = await panel
        .locator("[data-pane-edge]")
        .evaluateAll((buttons) =>
          buttons.flatMap((button) => {
            const r = button.getBoundingClientRect();
            return [
              [0.25, 0.25],
              [0.75, 0.75],
            ].flatMap(([x, y]) => {
              const hit = document.elementFromPoint(
                r.left + r.width * x,
                r.top + r.height * y,
              );
              return hit && button.contains(hit)
                ? []
                : [button.getAttribute("aria-label")];
            });
          }),
        );
      await page.screenshot({ path: testInfo.outputPath(`${key}-edges.png`) });
      expect.soft(clipped, `${key} の矢印が枠に隠れない`).toEqual([]);
    }
  });
}

test("コメント枠をスクロールしても見出しは動かない", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");
  const panel = page.locator(".review-panel");
  await expect(
    panel.locator("[data-comment-list] .comment-thread"),
  ).toHaveCount(1);
  await page.mouse.wheel(0, 1);
  await panel.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const heading = panel.locator(":scope > .pane-heading");
  const before = await heading.boundingBox();
  const scrollArea = panel.locator(".review-pane-content");
  const box = await scrollArea.boundingBox();
  if (!box || !before) throw new Error("コメント枠が表示されていません");
  await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2);
  await page.mouse.wheel(0, 650);
  await expect
    .poll(() => scrollArea.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(100);
  await page.screenshot({ path: testInfo.outputPath("comments-scrolled.png") });
  const after = await heading.boundingBox();
  expect(Math.abs((after?.y ?? 0) - before.y)).toBeLessThan(1);
});

for (const returnVia of ["popup", "close", "toggle", "tab"] as const) {
  test(`別窓から戻すと表示中の文言を解除し再度開ける（${returnVia}）`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 1100 });
    await mockAdminApi(page);
    await page.goto("./admin/editor/?document=doc-1");
    const panel = page.locator('[data-editor-pane="writing"]');
    const button = page.locator(
      '.pane-layout-controls [data-pane-popout="writing"]',
    );
    const popupPromise = page.waitForEvent("popup");
    await button.click();
    const popup = await popupPromise;
    await expect(panel).toBeHidden();
    if (returnVia === "popup") {
      // The popup can close itself immediately when the parent receives the
      // reattach event. Guard the click so a successful automatic close is
      // treated as a valid return path instead of a flaky page-closed error.
      if (!popup.isClosed()) {
        await popup
          .locator("[data-reattach-pane]")
          .click({ timeout: 5_000 })
          .catch(() => undefined);
      }
    } else if (returnVia === "close") await popup.close();
    else if (returnVia === "toggle")
      await page
        .locator('.pane-layout-controls [data-pane-popout="writing"]')
        .click();
    else await page.locator('[data-pane-tab="writing"]').click();
    await expect(panel).toBeVisible();
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute("aria-label", "本文を別窓で表示");
    await expect.poll(() => popup.isClosed()).toBe(true);
    await expect(
      page.locator('.pane-layout-controls [data-pane-popout="writing"]'),
    ).toHaveAttribute("aria-pressed", "false");
    await panel.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: testInfo.outputPath("reattached.png") });
    const secondPopupPromise = page.waitForEvent("popup");
    await button.click();
    const secondPopup = await secondPopupPromise;
    await secondPopup.close();
    await expect(panel).toBeVisible();
    await expect(button).toHaveAttribute("aria-label", "本文を別窓で表示");
  });
}

test("E-6〜E-11: コメント操作、返信表示、メンション候補を復元する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");

  const thread = page.locator('[data-comment-context="comment-1"]');
  await expect(
    thread.getByRole("button", { name: "✓ 確認済み" }),
  ).toBeEnabled();
  await expect(
    thread.locator(
      'article[data-comment-history="comment-1"] .comment-action-acknowledge .comment-action-count',
    ),
  ).toHaveText("1");
  await expect(
    thread.locator(
      'article[data-comment-history="comment-1"] .comment-action-unacknowledge .comment-action-count',
    ),
  ).toHaveText("1");
  await expect(thread.locator(".comment-action-actor-list")).toHaveCount(0);

  await thread.locator(".thread-summary").click({ button: "right" });
  await expect(page.locator("[data-comment-context-menu]")).toContainText(
    "確認済み：Alice",
  );
  await expect(page.locator("[data-comment-context-menu]")).toContainText(
    "未反映：Bob",
  );
  await page.keyboard.press("Escape");

  await expect(thread.locator(".comment-action-history")).toHaveCount(0);
  const acknowledge = thread.getByRole("button", { name: /確認済み/ });
  await acknowledge.hover();
  await expect(page.locator(".comment-action-history-tooltip")).toHaveText(
    "確認済み：Alice",
  );

  await acknowledge.click({ button: "right" });
  await expect(page.locator("[data-comment-context-menu]")).toHaveText(
    "確認済みの操作履歴確認済み：Alice",
  );
  await page.keyboard.press("Escape");

  await thread.locator("[data-toggle-replies]").click();
  const replyContent = thread.locator(".comment-reply .comment-content");
  await expect(replyContent).toBeVisible();
  await expect(thread.locator(".comment-replies")).toHaveCSS("display", "grid");
  await expect(thread.locator(".comment-reply")).toHaveCSS("width", /px/);
  expect(
    await replyContent.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    ),
  ).toBeLessThan(14);
  await thread.locator(".comment-reply").click({ button: "right" });
  await expect(page.locator("[data-comment-context-menu]")).toContainText(
    "確認済み：Carol",
  );
  await page.keyboard.press("Escape");

  await thread.locator("[data-open-reply]").click();
  await expect(thread.locator(".reply-target")).toHaveCount(0);
  const reply = thread.locator("[data-reply-body]");
  await reply.fill("@A");
  await expect(page.locator("#comment-mention-suggestions")).toBeVisible();
  await expect(page.locator("#comment-mention-suggestions")).toContainText(
    "@Alice",
  );
  await page.keyboard.press("Enter");
  await expect(reply).toHaveValue("@Alice ");
});

test("コメント別窓から新規コメントを追加し、閉じた後も元画面へ反映する", async ({
  page,
}) => {
  await mockAdminApi(page);
  await useReviewPane(page);
  let submittedComment: {
    body: string;
    selections: unknown[];
    tags: string[];
  } | null = null;
  let submittedReply: { body: string; parentCommentId: string } | null = null;
  const submittedCommentActions: { commentId: string; action: string }[] = [];
  let aliceUnacknowledged = false;
  let aliceLiked = false;
  await page.route(
    "**/api/admin/editor/documents/doc-1/comments",
    async (route) => {
      if (route.request().method() === "POST") {
        const payload = route.request().postDataJSON() as {
          body: string;
          selections?: unknown[];
          tags?: string[];
          parentCommentId?: string;
        };
        if (payload.parentCommentId) {
          submittedReply = {
            body: payload.body,
            parentCommentId: payload.parentCommentId,
          };
        } else {
          submittedComment = {
            body: payload.body,
            selections: payload.selections ?? [],
            tags: payload.tags ?? [],
          };
        }
        await route.fulfill({ json: {} });
        return;
      }
      await route.fallback();
    },
  );
  await page.route(
    "**/api/admin/editor/documents/doc-1/comments/comment-1",
    async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.fallback();
        return;
      }
      const { action } = route.request().postDataJSON() as { action: string };
      submittedCommentActions.push({ commentId: "comment-1", action });
      if (action === "unacknowledge")
        aliceUnacknowledged = !aliceUnacknowledged;
      if (action === "like") aliceLiked = !aliceLiked;
      await route.fulfill({ json: {} });
    },
  );
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (
      route.request().method() !== "GET" ||
      (!submittedComment && !submittedReply)
    ) {
      await route.fallback();
      return;
    }
    const original = comments[0];
    const unacknowledgeActors =
      original.action_actor_counts.unacknowledge.filter(
        (actor) => actor.actor_email !== "alice@example.com",
      );
    if (aliceUnacknowledged) {
      unacknowledgeActors.push({
        actor_email: "alice@example.com",
        actor_display_name: "Alice",
        count: 1,
      });
    }
    await route.fulfill({
      json: {
        document: documentItem,
        comments: [
          {
            ...original,
            unacknowledged_by_emails: unacknowledgeActors.map(
              (actor) => actor.actor_email,
            ),
            action_actor_counts: {
              ...original.action_actor_counts,
              unacknowledge: unacknowledgeActors,
            },
            like_actor_counts: aliceLiked
              ? [
                  {
                    actor_email: "alice@example.com",
                    actor_display_name: "Alice",
                    count: 1,
                  },
                ]
              : [],
          },
          ...comments.slice(1),
          ...(submittedComment
            ? [
                {
                  ...comments[0],
                  id: "comment-from-popup",
                  body: submittedComment.body,
                  tags: submittedComment.tags,
                  created_by: "alice@example.com",
                  author_display_name: "Alice",
                  acknowledged_at: null,
                  acknowledged_by: null,
                  acknowledged_by_emails: [],
                  unacknowledged_by_emails: [],
                  action_actor_counts: { acknowledge: [], unacknowledge: [] },
                },
              ]
            : []),
          ...(submittedReply
            ? [
                {
                  ...comments[1],
                  id: "reply-from-popup",
                  parent_comment_id: submittedReply.parentCommentId,
                  body: submittedReply.body,
                },
              ]
            : []),
        ],
      },
    });
  });
  await page.goto("./admin/editor/?document=doc-1");

  const panel = page.locator('[data-editor-pane="review"]');
  const popupPromise = page.waitForEvent("popup");
  await page
    .locator('.pane-layout-controls [data-pane-popout="review"]')
    .click();
  const popup = await popupPromise;
  const commentTag = popup.locator(
    '.review-pane-content > .comment-tags [data-comment-tag="定義不足"]',
  );
  await commentTag.click();
  await expect(commentTag).toHaveAttribute("aria-pressed", "true");
  await popup.locator("[data-comment-body]").fill("別窓から投稿したコメント");
  await popup.locator("[data-send-comment]").click();

  await expect(popup.locator("[data-comment-list]")).toContainText(
    "別窓から投稿したコメント",
  );
  expect(submittedComment).toEqual({
    body: "別窓から投稿したコメント",
    selections: [],
    tags: ["定義不足"],
  });

  await popup
    .locator('[data-comment-context="comment-1"] [data-open-reply]')
    .click();
  const replyBody = popup.locator(
    '[data-comment-context="comment-1"] [data-reply-body]',
  );
  await expect(replyBody).toBeVisible();
  await replyBody.fill("別窓から送った返信");
  await expect(
    page.locator(
      '[data-editor-pane="review"] [data-comment-context="comment-1"] [data-reply-body]',
    ),
  ).toHaveValue("別窓から送った返信");
  await popup
    .locator('[data-comment-context="comment-1"] [data-send-reply]')
    .click();
  await expect
    .poll(() => submittedReply)
    .toEqual({ body: "別窓から送った返信", parentCommentId: "comment-1" });
  await expect(popup.locator("[data-comment-list]")).toContainText(
    "別窓から送った返信",
  );

  const popupUnacknowledge = popup.locator(
    '[data-comment-history="comment-1"] [data-comment-action="unacknowledge"]',
  );
  await popupUnacknowledge.click();
  await expect(popupUnacknowledge).toHaveClass(/is-acted-by-me/);
  const popupLike = popup.locator(
    '[data-comment-history="comment-1"] [data-comment-reaction="smile"]',
  );
  await popupLike.click();
  await expect(popupLike).toHaveAttribute("aria-pressed", "true");
  await expect(popupLike.locator(".comment-action-count")).toHaveText("1");
  await expect
    .poll(() => submittedCommentActions)
    .toEqual([
      { commentId: "comment-1", action: "unacknowledge" },
      { commentId: "comment-1", action: "like" },
    ]);

  await popup.close();
  await expect(panel.locator("[data-comment-list]")).toContainText(
    "別窓から投稿したコメント",
  );
  await expect(panel.locator("[data-comment-list]")).toContainText(
    "別窓から送った返信",
  );
  const sourceLike = panel.locator(
    '[data-comment-history="comment-1"] [data-comment-reaction="smile"]',
  );
  await sourceLike.click();
  await expect(sourceLike).toHaveAttribute("aria-pressed", "false");
  await expect(sourceLike.locator(".comment-action-count")).toHaveText("0");
  await expect
    .poll(() => submittedCommentActions)
    .toEqual([
      { commentId: "comment-1", action: "unacknowledge" },
      { commentId: "comment-1", action: "like" },
      { commentId: "comment-1", action: "like" },
    ]);
});

test("CM-RT: コメント変更通知を受けると一覧をリアルタイム更新する", async ({
  page,
}) => {
  await page.addInitScript(() => {
    class TestSocket extends EventTarget {
      static readonly OPEN = 1;
      readonly readyState = 0;
      binaryType = "arraybuffer";
      constructor() {
        super();
        (window as Window & { __testSockets?: TestSocket[] }).__testSockets ??=
          [];
        (
          window as unknown as { __testSockets: TestSocket[] }
        ).__testSockets.push(this);
        queueMicrotask(() => {
          Object.defineProperty(this, "readyState", { value: TestSocket.OPEN });
          this.dispatchEvent(new Event("open"));
        });
      }
      send() {}
      close() {
        Object.defineProperty(this, "readyState", { value: 3 });
        this.dispatchEvent(new Event("close"));
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      writable: true,
      value: TestSocket,
    });
  });
  let documentReads = 0;
  const newComment = {
    id: "comment-realtime",
    parent_comment_id: null,
    body: "別画面から追加されたコメントです。",
    created_by: "bob@example.com",
    author_display_name: "Bob",
    created_at: "2026-08-20T02:00:00.000Z",
    selection_start: null,
    selection_end: null,
    selection_text: null,
    selections: [],
    tags: [],
    acknowledged_at: null,
    acknowledged_by: null,
    acknowledged_by_emails: [],
    unacknowledged_by_emails: [],
    resolved_at: null,
    resolved_by: null,
    action_actor_counts: { acknowledge: [], unacknowledge: [] },
  };
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/admin/auth-status") {
      await route.fulfill({
        json: { email: "alice@example.com", isManager: true },
      });
      return;
    }
    if (url.pathname === "/api/admin/profile") {
      await route.fulfill({
        json: { profile: { display_name: "Alice", avatar_url: "" } },
      });
      return;
    }
    if (url.pathname === "/api/admin/notifications") {
      await route.fulfill({ json: { notifications: [] } });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents") {
      await route.fulfill({
        json: {
          documents: [documentItem],
          mentionNames: ["Alice", "Bob"],
          scope: {
            email: "alice@example.com",
            subjects: ["mathematics"],
            isManager: true,
          },
        },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents/doc-1") {
      documentReads += 1;
      await route.fulfill({
        json: {
          document: documentItem,
          comments: documentReads > 1 ? [...comments, newComment] : comments,
        },
      });
      return;
    }
    if (url.pathname.endsWith("/assets")) {
      await route.fulfill({ json: { assets: [] } });
      return;
    }
    if (url.pathname.endsWith("/revisions")) {
      await route.fulfill({ json: { revisions: [] } });
      return;
    }
    await route.fulfill({ status: 404, json: { error: "not found" } });
  });
  await useReviewPane(page);
  await page.goto("./admin/editor/?document=doc-1");
  await expect(
    page.locator('[data-comment-context="comment-1"]'),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testSockets?: unknown[] }).__testSockets
            ?.length ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  await page.evaluate(() => {
    const sockets =
      (window as Window & { __testSockets?: EventTarget[] }).__testSockets ??
      [];
    sockets.forEach((socket) =>
      socket.dispatchEvent(
        new MessageEvent("message", {
          data: JSON.stringify({ type: "comments-changed" }),
        }),
      ),
    );
  });
  await expect(
    page.locator('[data-comment-context="comment-realtime"]'),
  ).toBeVisible();
});

test("共同編集の本文を低遅延で反映し、受信側から重複自動保存しない", async ({
  page,
}) => {
  await page.addInitScript(() => {
    class TestSocket extends EventTarget {
      static readonly OPEN = 1;
      static readonly CONNECTING = 0;
      readonly readyState = TestSocket.CONNECTING;
      binaryType = "arraybuffer";
      constructor() {
        super();
        (window as Window & { __testSockets?: TestSocket[] }).__testSockets ??=
          [];
        (
          window as unknown as { __testSockets: TestSocket[] }
        ).__testSockets.push(this);
        queueMicrotask(() => {
          Object.defineProperty(this, "readyState", { value: TestSocket.OPEN });
          this.dispatchEvent(new Event("open"));
        });
      }
      send() {}
      close() {
        Object.defineProperty(this, "readyState", { value: 3 });
        this.dispatchEvent(new Event("close"));
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      writable: true,
      value: TestSocket,
    });
  });
  await mockAdminApi(page);
  let patchCount = 0;
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    patchCount += 1;
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("./admin/editor/?document=doc-1");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testSockets?: unknown[] }).__testSockets
            ?.length ?? 0,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  await expect(page.locator("[data-collaboration-status]")).toHaveAttribute(
    "data-state",
    "syncing",
  );

  await page.waitForTimeout(50);
  await page.evaluate(() => {
    const sockets =
      (window as Window & { __testSockets?: EventTarget[] }).__testSockets ??
      [];
    sockets.forEach((socket) =>
      socket.dispatchEvent(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "presence",
            participants: [
              {
                sessionId: "alice-session",
                email: "alice@example.com",
                displayName: "Alice",
                field: "body",
              },
            ],
          }),
        }),
      ),
    );
  });
  await expect(page.locator("[data-collaboration-participants]")).toContainText(
    "Alice",
  );
  await expect(page.locator("[data-collaboration-state]")).toContainText(
    "同期中",
  );

  const source = new Y.Doc();
  source.getText("title").insert(0, documentItem.title);
  source.getText("summary").insert(0, documentItem.summary);
  source.getText("body").insert(0, documentItem.body);
  const initialUpdate = [...Y.encodeStateAsUpdate(source)];
  source
    .getText("body")
    .insert(source.getText("body").length, "\n\n同期テスト");
  const changedUpdate = [...Y.encodeStateAsUpdate(source)];
  await page.evaluate(
    (updates) => {
      const sockets =
        (window as Window & { __testSockets?: EventTarget[] }).__testSockets ??
        [];
      for (const update of updates) {
        const data = new Uint8Array(update).buffer;
        sockets.forEach((socket) =>
          socket.dispatchEvent(new MessageEvent("message", { data })),
        );
      }
    },
    [initialUpdate, changedUpdate],
  );

  await expect(page.locator("[data-body]")).toHaveValue(/同期テスト/);
  await expect(page.locator("[data-preview]")).toContainText("同期テスト", {
    timeout: 800,
  });
  await expect(page.locator("[data-save-message]")).toContainText(
    "リアルタイム同期",
  );
  await expect(page.locator("[data-collaboration-status]")).toHaveAttribute(
    "data-state",
    "synced",
  );
  await page.waitForTimeout(2_200);
  expect(patchCount).toBe(0);
  source.destroy();
});

test("公開Runの状態・CI失敗詳細を再読込なしでリアルタイム反映する", async ({
  page,
}) => {
  await page.addInitScript(() => {
    class TestSocket extends EventTarget {
      static readonly OPEN = 1;
      readonly readyState = 0;
      binaryType = "arraybuffer";
      constructor() {
        super();
        (window as Window & { __testSockets?: TestSocket[] }).__testSockets ??=
          [];
        (
          window as unknown as { __testSockets: TestSocket[] }
        ).__testSockets.push(this);
        queueMicrotask(() => {
          Object.defineProperty(this, "readyState", {
            value: TestSocket.OPEN,
          });
          this.dispatchEvent(new Event("open"));
        });
      }
      send() {}
      close() {
        Object.defineProperty(this, "readyState", { value: 3 });
        this.dispatchEvent(new Event("close"));
      }
    }
    Object.defineProperty(window, "WebSocket", {
      configurable: true,
      writable: true,
      value: TestSocket,
    });
  });
  const pendingDocument = {
    ...documentItem,
    status: "approved" as const,
    publication_run: {
      id: "run-realtime",
      state: "checks_pending",
      action: "publish" as const,
      attempt: 1,
      error_message: "CIを確認しています。",
    },
  };
  let documentReads = 0;
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/admin/auth-status") {
      await route.fulfill({
        json: { email: "alice@example.com", isManager: true },
      });
      return;
    }
    if (url.pathname === "/api/admin/profile") {
      await route.fulfill({
        json: { profile: { display_name: "Alice", avatar_url: "" } },
      });
      return;
    }
    if (url.pathname === "/api/admin/notifications") {
      await route.fulfill({ json: { notifications: [] } });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents") {
      await route.fulfill({
        json: {
          documents: [pendingDocument],
          mentionNames: ["Alice", "Bob"],
          scope: {
            email: "alice@example.com",
            subjects: ["mathematics"],
            isManager: true,
          },
        },
      });
      return;
    }
    if (url.pathname === "/api/admin/editor/documents/doc-1") {
      documentReads += 1;
      await route.fulfill({
        json: { document: pendingDocument, comments },
      });
      return;
    }
    if (url.pathname.endsWith("/assets")) {
      await route.fulfill({ json: { assets: [] } });
      return;
    }
    if (url.pathname.endsWith("/revisions")) {
      await route.fulfill({ json: { revisions: [] } });
      return;
    }
    await route.fulfill({ status: 200, json: {} });
  });
  await page.goto("./admin/editor/?document=doc-1");
  await expect(page.locator("[data-publication-state]")).toHaveText(
    "自動検証中",
  );
  const readsAfterInitialLoad = documentReads;
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testSockets?: unknown[] }).__testSockets
            ?.length ?? 0,
      ),
    )
    .toBeGreaterThan(0);
  const failedRun = {
    id: "run-realtime",
    state: "failed",
    action: "publish",
    attempt: 2,
    error_message: "CIが失敗しました（verify）。",
    failure_kind: "ci",
    check_name: "verify",
    check_url: "https://github.com/Atlasez/Atlasez01/actions/runs/999",
    failure_detail: "記事の検証に失敗しました。",
    failure_step: "npm run check:math-directives",
    failure_file: "src/content/articles/jpn/mathematics/overview/test.md",
    failure_line: 27,
    failure_suggestion: "記事を修正して公開処理を再試行してください。",
    updated_at: "2026-08-31T02:00:00.000Z",
  };
  await page.evaluate((run) => {
    const sockets =
      (window as Window & { __testSockets?: EventTarget[] }).__testSockets ??
      [];
    sockets.forEach((socket) =>
      socket.dispatchEvent(
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "document-changed",
            status: "approved",
            publicationStage: null,
            publishedAt: false,
            publishedAtValue: null,
            updatedAt: "2026-08-31T02:00:00.000Z",
            publicationPrNumber: 321,
            publicationPrUrl: "https://github.com/Atlasez/Atlasez01/pull/321",
            publicationAction: "publish",
            publicationRun: run,
          }),
        }),
      ),
    );
  }, failedRun);
  await expect(page.locator("[data-publication-state]")).toHaveText(
    "自動公開失敗",
  );
  const publicationRun = page.locator("[data-publication-run]");
  await expect(publicationRun).toHaveText("同期エラー");
  const details = page.locator("[data-publication-details-dialog]");
  await publicationRun.click();
  await expect(details).toBeVisible();
  await expect(details.locator("[data-publication-run-label]")).toContainText(
    "CIが失敗しました（verify）。",
  );
  await expect(details.locator("[data-publication-diagnostic]")).toBeVisible();
  await expect(details.locator("[data-publication-diagnostic]")).toContainText(
    "npm run check:math-directives",
  );
  await expect(
    page.getByRole("button", { name: "公開を再試行" }),
  ).toBeVisible();
  expect(documentReads).toBe(readsAfterInitialLoad);
});

test("遅い自動保存の間に追加した本文を未保存として保持し、続けて保存する", async ({
  page,
}) => {
  await mockAdminApi(page);
  const savedBodies: string[] = [];
  let releaseFirst = () => {};
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  await page.route("**/api/admin/editor/documents/doc-1", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    savedBodies.push(route.request().postDataJSON().body as string);
    if (savedBodies.length === 1) await firstGate;
    await route.fulfill({
      json: {
        ok: true,
        updatedAt: `2026-09-30T00:00:0${savedBodies.length}.000Z`,
      },
    });
  });
  await page.goto("./admin/editor/?document=doc-1");
  const editor = page.locator(".body-codemirror .cm-content").first();
  const input = (await editor.count()) ? editor : page.locator("[data-body]");
  await input.fill("最初の本文");
  await expect.poll(() => savedBodies.length).toBe(1);
  await input.fill("保存中に追加した本文");
  await page.waitForTimeout(2_200);
  releaseFirst();
  await expect(page.locator("[data-editor-workspace]")).toHaveAttribute(
    "data-unsaved-changes",
    "true",
  );
  await expect.poll(() => savedBodies.length).toBe(2);
  await expect(page.locator("[data-editor-workspace]")).toHaveAttribute(
    "data-unsaved-changes",
    "false",
  );
  expect(savedBodies).toEqual(["最初の本文", "保存中に追加した本文"]);
});
