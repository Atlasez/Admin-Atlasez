import { expect, test, type Page } from "@playwright/test";
import { decompressFrames, parseGIF } from "gifuct-js";
import { createRequire } from "node:module";

const { applyPalette, GIFEncoder, quantize } = createRequire(import.meta.url)(
  "gifenc",
) as typeof import("gifenc");

const makeTransparentGif = () => {
  const encoder = GIFEncoder();
  const frames = [
    new Uint8ClampedArray(
      Array.from({ length: 4 * 4 }, () => [255, 0, 0, 255]).flat(),
    ),
    new Uint8ClampedArray(
      Array.from({ length: 4 * 4 }, (_, index) =>
        index === 5 || index === 6 || index === 9 || index === 10
          ? [0, 0, 255, 255]
          : [0, 0, 0, 0],
      ).flat(),
    ),
  ];

  for (const rgba of frames) {
    const palette = quantize(rgba, 16, {
      format: "rgba4444",
      oneBitAlpha: true,
    });
    const transparentIndex = palette.findIndex(
      (color) => (color[3] ?? 255) < 128,
    );
    encoder.writeFrame(applyPalette(rgba, palette, "rgba4444"), 4, 4, {
      delay: 100,
      dispose: 1,
      palette,
      repeat: 0,
      transparent: transparentIndex >= 0,
      ...(transparentIndex >= 0 ? { transparentIndex } : {}),
    });
  }
  encoder.finish();
  // Exercise the new upload allowance with a source file larger than the old 2MB cap.
  return Buffer.concat([Buffer.from(encoder.bytes()), Buffer.alloc(2_100_000)]);
};

const baseAdminMocks = async (page: Page, email = "manager@example.com") => {
  await page.route("**/api/admin/auth-status", (route) =>
    route.fulfill({ json: { email, isManager: true } }),
  );
  await page.route("**/api/admin/notifications", (route) =>
    route.fulfill({ json: { notifications: [] } }),
  );
};

test("GIF画像は承認なしで保存し、基本情報だけ承認申請する", async ({
  page,
}) => {
  await baseAdminMocks(page, "hanako@school.example");
  await page.addInitScript(() => {
    sessionStorage.removeItem("atlasez-admin-profile-cache");
  });
  const submitted: Record<string, unknown>[] = [];
  await page.route("**/api/admin/profile", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      submitted.push(body);
      await route.fulfill({
        json: {
          ok: true,
          approvalRequired: Object.keys(body).some(
            (key) => key !== "avatarUrl",
          ),
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        email: "hanako@school.example",
        profile: {
          display_name: "山田 花子",
          university: "Atlasez大学",
          year: "B2",
          affiliation_type: "student",
          country: "日本",
          timezone: "Asia/Tokyo",
          bio: "運営外向けプロフィール https://example.com/profile",
        },
        discordUserId: "",
        profileChangeRequest: null,
      },
    });
  });

  await page.goto("admin/member-profile/");
  await expect(page.getByRole("heading", { name: "山田 花子" })).toBeVisible();
  await expect(page.locator("[data-email]")).toHaveText(
    "hanako@school.example",
  );
  await expect(page.locator("[data-fact=university]")).toHaveText(
    "Atlasez大学",
  );
  await expect(page.locator("[data-fact=year]")).toHaveText("B2");
  await expect(
    page.locator("[data-member-profile] .bio-card > [data-bio]"),
  ).toContainText("運営外向けプロフィール");
  await expect(
    page.locator("[data-member-profile] .bio-card > [data-bio] a"),
  ).toHaveAttribute("href", "https://example.com/profile");
  await expect(page.locator("[data-avatar]")).toHaveCSS("width", "136px");
  await expect(
    page.getByRole("button", { name: "プロフィールを編集" }),
  ).toBeVisible();
  await expect(page.locator("[data-discord-status]")).toHaveText("未連携");
  await expect(page.locator("[data-discord-link]")).toHaveText("Discordと連携");
  await expect(page.locator("[data-discord-link]")).toHaveAttribute(
    "href",
    "/auth/discord/start?returnTo=%2Fadmin%2Fmember-profile%2F",
  );
  await page.getByRole("button", { name: "プロフィールを編集" }).click();
  await expect(page).toHaveURL(/admin\/member-profile\/$/);
  const editor = page.getByRole("dialog", { name: "プロフィールを編集" });
  await expect(editor).toBeVisible();
  await expect(editor.locator("[data-display-name]")).toHaveValue("山田 花子");
  await expect(editor.locator("[data-profile-image-picker]")).toContainText(
    "10MB以下",
  );
  const sourceGif = makeTransparentGif();
  expect(sourceGif.length).toBeGreaterThan(2_000_000);
  await editor.locator("[data-profile-image-input]").setInputFiles({
    name: "avatar.gif",
    mimeType: "image/gif",
    buffer: sourceGif,
  });
  await expect(
    editor.getByRole("heading", { name: "画像の表示範囲" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      editor
        .locator("[data-crop-source]")
        .evaluate((image) => image.getBoundingClientRect().width),
    )
    .toBeGreaterThan(0);
  await expect(editor.locator("[data-profile-image-status]")).toContainText(
    "avatar.gif（2.1MB）",
  );
  await editor.getByRole("button", { name: "この範囲を使う" }).click();
  await expect(editor.locator("[data-avatar-preview]")).toHaveCSS(
    "background-image",
    /data:image\/gif;base64/,
  );
  await editor.getByRole("button", { name: "画像を保存（承認不要）" }).click();
  await expect(editor.locator("[data-message]")).toContainText(
    "画像の変更に承認は不要です",
  );
  const navigationAvatar = page.locator("[data-admin-account-image]");
  await expect(navigationAvatar).toBeVisible();
  await expect(navigationAvatar).toHaveAttribute(
    "src",
    /^data:image\/gif;base64,/,
  );
  expect(submitted).toHaveLength(1);
  expect(Object.keys(submitted[0] ?? {})).toEqual(["avatarUrl"]);
  const avatarUrl = String(submitted[0]?.avatarUrl ?? "");
  expect(avatarUrl).toMatch(/^data:image\/gif;base64,/);
  const gifBytes = Buffer.from(avatarUrl.split(",")[1] ?? "", "base64");
  const parsedGif = parseGIF(
    gifBytes.buffer.slice(
      gifBytes.byteOffset,
      gifBytes.byteOffset + gifBytes.byteLength,
    ),
  );
  const outputFrames = decompressFrames(parsedGif, true);
  expect(outputFrames.length).toBeGreaterThan(1);
  const preservedBackground = Array.from(
    outputFrames[1]?.patch.slice(0, 4) ?? [],
  );
  expect(preservedBackground[0]).toBeGreaterThan(240);
  expect(preservedBackground[1]).toBeLessThan(10);
  expect(preservedBackground[2]).toBeLessThan(10);
  expect(preservedBackground[3]).toBeGreaterThan(240);

  await editor.locator("[data-bio]").fill("更新した公開プロフィール");
  await editor.getByRole("button", { name: "変更を承認申請" }).click();
  await expect(editor.locator("[data-message]")).toContainText(
    "基本情報の変更を運営事務局へ申請しました",
  );
  expect(submitted).toHaveLength(2);
  expect(submitted[1]).toMatchObject({
    displayName: "山田 花子",
    bio: "更新した公開プロフィール",
  });
  expect(submitted[1]).not.toHaveProperty("avatarUrl");
});

test("マイページはDiscord連携済みの状態と再連携ボタンを表示する", async ({
  page,
}) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({
      json: {
        email: "member@example.com",
        discordUserId: "discord-user-123",
        profile: { display_name: "連携済みメンバー" },
      },
    }),
  );

  await page.goto("admin/member-profile/");
  await expect(page.locator("[data-discord-status]")).toHaveText("連携済み");
  await expect(page.locator("[data-discord-link]")).toHaveText(
    "Discord連携を更新",
  );
  await expect(page.locator("[data-discord-description]")).toContainText(
    "連携済み",
  );
});

test("APIがHTMLエラーを返してもJSON解析例外を画面へ表示しない", async ({
  page,
}) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({
      status: 500,
      contentType: "text/html",
      body: "<!DOCTYPE html><title>Worker error</title>",
    }),
  );

  await page.goto("admin/member-profile/");
  await expect(page.locator("[data-member-profile] .message")).toContainText(
    "プロフィール情報を読み込めませんでした。（HTTP 500）",
  );
  await expect(
    page.locator("[data-member-profile] .message"),
  ).not.toContainText("Unexpected token");
});

test("マイページの読み込み失敗から共通の再試行で復帰できる", async ({
  page,
}) => {
  await baseAdminMocks(page);
  let attempts = 0;
  await page.route("**/api/admin/profile", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 503, json: { error: "一時的な障害" } });
      return;
    }
    await route.fulfill({
      json: {
        email: "retry@example.com",
        profile: { display_name: "再試行メンバー" },
      },
    });
  });

  await page.goto("admin/member-profile/");
  const notice = page.locator("[data-admin-load-error]");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("一時的な障害");
  await notice.getByRole("button", { name: "再試行" }).click();
  await expect(
    page.getByRole("heading", { name: "再試行メンバー" }),
  ).toBeVisible();
  await expect(notice).toBeHidden();
  expect(attempts).toBeGreaterThanOrEqual(2);
});

test("横断タスク管理で複数プロジェクトを一覧・更新できる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "管理者" } } }),
  );
  let updatedPayload: Record<string, unknown> = {};
  await page.route("**/api/admin/operations/tasks/*", async (route) => {
    updatedPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/admin/member-tasks**", (route) =>
    route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [
          { id: "atlas", name: "アトラス", role: "manager" },
          { id: "secretariat", name: "運営事務局", role: "manager" },
        ],
        members: [],
        tasks: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            project_id: "atlas",
            title: "記事を査読する",
            status: "open",
            assignee_email: "manager@example.com",
            can_update: true,
            created_by: "member@example.com",
            updated_at: "2026-08-20T00:00:00.000Z",
            participation: {
              started_count: 0,
              started_by: [],
              started_by_me: false,
              can_start: true,
              completion_confirmed_count: 0,
              completion_confirmed_by: [],
              completion_confirmed_by_me: false,
              can_confirm_completion: true,
              completion_rule_label:
                "担当者と依頼者、または担当者2名の確認で完了",
              completion_progress_label: "担当者の確認 0名・依頼者 未確認",
            },
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            project_id: "secretariat",
            title: "名簿を更新する",
            status: "doing",
            assignee_email: "manager@example.com",
            can_update: true,
            created_by: "manager@example.com",
          },
        ],
      },
    }),
  );

  await page.goto("admin/member-tasks/");
  await expect(page.locator("[data-scroll-create]")).toBeVisible();
  await expect(page.getByRole("link", { name: /通知を確認/ })).toHaveAttribute(
    "href",
    "/admin/notifications/",
  );
  await page.locator("[data-scroll-create]").click();
  await expect(page.locator("[data-title]")).toBeFocused();
  await expect(page.locator("[data-summary-total]")).toHaveText("2");
  await expect(page.locator("[data-summary-open]")).toHaveText("1");
  await expect(page.locator("[data-summary-doing]")).toHaveText("1");
  await expect(page.locator("[data-summary-done]")).toHaveText("0");
  await expect(page.locator('[data-filter="assigned"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText("記事を査読する")).toBeVisible();
  await expect(page.getByText("名簿を更新する")).toBeVisible();
  await expect(page.locator(".project-filters label").first()).toHaveCSS(
    "border-radius",
    "999px",
  );
  const firstTask = page.locator(".task").filter({ hasText: "記事を査読する" });
  await expect(firstTask).toHaveCSS("display", "grid");
  await expect(firstTask.locator(".task-actions")).toHaveCSS("display", "grid");
  const updateRequest = page.waitForRequest("**/api/admin/operations/tasks/*");
  await firstTask.getByRole("button", { name: "着手済みにする" }).click();
  await updateRequest;
  expect(updatedPayload).toMatchObject({ started: true });

  await page.goto(
    "admin/member-tasks/?focus=22222222-2222-4222-8222-222222222222",
  );
  await expect(
    page.locator('[data-task-id="22222222-2222-4222-8222-222222222222"]'),
  ).toHaveClass(/is-focused/);
});

test("完了タスクをアーカイブし、必要なときに復元できる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "管理者" } } }),
  );
  let archived = false;
  await page.route("**/api/admin/operations/tasks/*", async (route) => {
    const body = route.request().postDataJSON() as { archived?: boolean };
    archived = body.archived === true;
    await route.fulfill({ json: { ok: true, archived } });
  });
  await page.route("**/api/admin/member-tasks**", async (route) => {
    const includeArchived =
      new URL(route.request().url()).searchParams.get("includeArchived") ===
      "1";
    await route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        members: [],
        tasks:
          includeArchived || !archived
            ? [
                {
                  id: "done-1",
                  project_id: "atlas",
                  title: "完了済みタスク",
                  status: "done",
                  can_update: true,
                  created_by: "manager@example.com",
                  assignee_email: "manager@example.com",
                  ...(archived
                    ? { archived_at: "2026-09-01T00:00:00.000Z" }
                    : {}),
                },
              ]
            : [],
      },
    });
  });
  await page.goto("admin/member-tasks/");
  const task = page.locator(".task").filter({ hasText: "完了済みタスク" });
  await expect(task.getByRole("button", { name: "アーカイブ" })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await task.getByRole("button", { name: "アーカイブ" }).click();
  await expect(page.getByText("完了済みタスク")).toHaveCount(0);
  await page.getByLabel("アーカイブ済みを表示").check();
  await expect(page.getByText("アーカイブ済み", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "復元" }).click();
  expect(archived).toBe(false);
});

test("横断タスク管理はカーソルで追加読み込みできる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "管理者" } } }),
  );
  await page.route("**/api/admin/member-tasks**", async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    const task = cursor
      ? {
          id: "member-task-next",
          project_id: "atlas",
          title: "追加ページのタスク",
          status: "open",
          assignee_email: "manager@example.com",
          can_update: true,
          created_by: "manager@example.com",
        }
      : {
          id: "member-task-first",
          project_id: "atlas",
          title: "最初のタスク",
          status: "open",
          assignee_email: "manager@example.com",
          can_update: true,
          created_by: "manager@example.com",
        };
    await route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        members: [],
        tasks: [task],
        pagination: cursor
          ? { limit: 1, nextCursor: null, hasMore: false }
          : { limit: 1, nextCursor: "member-cursor-1", hasMore: true },
      },
    });
  });

  await page.goto("admin/member-tasks/");
  await expect(page.locator("[data-list]")).toContainText("最初のタスク");
  const loadMore = page.getByRole("button", { name: "さらに読み込む" });
  await expect(loadMore).toBeVisible();
  await loadMore.click();
  await expect(page.locator("[data-list]")).toContainText("追加ページのタスク");
  await expect(loadMore).toBeHidden();
});

test("タスク一覧の再読み込み要求をまとめ、最新の条件だけを反映する", async ({
  page,
}) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "管理者" } } }),
  );
  const requests: string[] = [];
  await page.route("**/api/admin/member-tasks**", async (route) => {
    const url = route.request().url();
    requests.push(url);
    if (requests.length === 1)
      await new Promise((resolve) => setTimeout(resolve, 180));
    const includeArchived =
      new URL(url).searchParams.get("includeArchived") === "1";
    await route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        members: [],
        tasks: includeArchived
          ? [
              {
                id: "archived-task",
                project_id: "atlas",
                title: "アーカイブ済み",
                status: "done",
                archived_at: "2026-09-01T00:00:00.000Z",
                can_update: true,
                created_by: "manager@example.com",
                assignee_email: "manager@example.com",
              },
            ]
          : [],
      },
    });
  });
  await page.goto("admin/member-tasks/");
  await page.getByLabel("アーカイブ済みを表示").check();
  await expect(
    page.getByRole("heading", { name: "アーカイブ済み", exact: true }),
  ).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(new URL(requests[1]).searchParams.get("includeArchived")).toBe("1");
});

test("横断カレンダーでプロジェクト日程と参加可否を扱える", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "管理者" } } }),
  );
  await page.route("**/api/admin/operations/events/*/availability", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
  await page.route("**/api/admin/member-calendar**", (route) =>
    route.fulfill({
      json: {
        scope: { email: "manager@example.com", isManager: false },
        projects: [
          { id: "atlas", name: "アトラス" },
          { id: "secretariat", name: "運営事務局" },
        ],
        events: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            project_id: "atlas",
            title: "数学同時作業会",
            starts_at: "2027-01-10T10:00",
            timezone: "Asia/Tokyo",
            availabilityCounts: { available: 2, maybe: 1, unavailable: 0 },
          },
          {
            id: "44444444-4444-4444-8444-444444444444",
            project_id: "secretariat",
            title: "名簿更新会",
            starts_at: "2027-01-11T10:00",
            timezone: "Asia/Tokyo",
            availabilityCounts: { available: 1, maybe: 0, unavailable: 0 },
          },
        ],
      },
    }),
  );

  await page.goto("admin/member-calendar/");
  await expect(page.getByText("数学同時作業会")).toBeVisible();
  await expect(page.getByText("名簿更新会")).toBeVisible();
  await expect(page.locator('[aria-current="date"]')).toHaveCount(1);
  await page.getByRole("button", { name: "⚙️ 設定" }).click();
  await page.getByLabel("表示タイムゾーン").fill("Asia/Kathmandu");
  await expect(page.locator("[data-timezone-offset]")).toContainText(
    "UTC+05:45",
  );
});

test("運営事務局でプロフィール変更を承認できる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "承認担当" } } }),
  );
  let action = "";
  await page.route("**/api/admin/profile-change-requests/*", async (route) => {
    action = (route.request().postDataJSON() as { action: string }).action;
    await route.fulfill({ json: { ok: true, status: "approved" } });
  });
  await page.route("**/api/admin/profile-change-requests?**", (route) =>
    route.fulfill({
      json: {
        requests: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            email: "member@example.com",
            proposed_display_name: "山田 花子",
            proposed_university: "Atlasez大学",
            proposed_timezone: "Asia/Kathmandu",
            status: "pending",
            submitted_at: "2026-08-22T10:00:00.000Z",
          },
        ],
      },
    }),
  );

  await page.goto("admin/profile-requests/");
  await expect(page.getByRole("heading", { name: "山田 花子" })).toBeVisible();
  await page.getByRole("button", { name: "承認する", exact: true }).click();
  expect(action).toBe("approve");
});

test("承認一覧はカーソルで追加の申請を読み込める", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "承認担当" } } }),
  );
  const requestUrls: string[] = [];
  let calls = 0;
  await page.route("**/api/admin/profile-change-requests?**", async (route) => {
    calls += 1;
    requestUrls.push(route.request().url());
    if (calls === 1) {
      await route.fulfill({
        json: {
          requests: [
            {
              id: "88888888-8888-4888-8888-888888888888",
              email: "first@example.com",
              proposed_display_name: "最初の申請",
              status: "approved",
              submitted_at: "2026-08-22T10:00:00.000Z",
            },
          ],
          atlasInternalBioRequests: [],
          pagination: {
            nextCursor:
              "1|2026-08-22T10:00:00.000Z|88888888-8888-4888-8888-888888888888",
            hasMore: true,
          },
          atlasPagination: { nextCursor: null, hasMore: false },
        },
      });
      return;
    }
    await route.fulfill({
      json: {
        requests: [
          {
            id: "99999999-9999-4999-8999-999999999999",
            email: "second@example.com",
            proposed_display_name: "追加の申請",
            status: "approved",
            submitted_at: "2026-08-21T10:00:00.000Z",
          },
        ],
        atlasInternalBioRequests: [],
        pagination: { nextCursor: null, hasMore: false },
        atlasPagination: { nextCursor: null, hasMore: false },
      },
    });
  });

  await page.goto("admin/profile-requests/?status=all");
  await expect(page.getByRole("heading", { name: "最初の申請" })).toBeVisible();
  const loadMore = page.getByRole("button", { name: "さらに読み込む" });
  await expect(loadMore).toHaveCount(1);
  await loadMore.click();
  await expect(page.getByRole("heading", { name: "追加の申請" })).toBeVisible();
  expect(requestUrls[1]).toContain(
    "cursor=1%7C2026-08-22T10%3A00%3A00.000Z%7C88888888-8888-4888-8888-888888888888",
  );
});

test("承認一覧の読み込みエラーから再試行できる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "承認担当" } } }),
  );
  let calls = 0;
  await page.route("**/api/admin/profile-change-requests?**", async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({
        status: 503,
        json: { error: "一時的に申請を読み込めません。" },
      });
      return;
    }
    await route.fulfill({
      json: { requests: [], atlasInternalBioRequests: [], pendingApprovals: 0 },
    });
  });

  await page.goto("admin/profile-requests/");
  const retry = page.locator("[data-retry]");
  await expect(retry).toBeVisible();
  await expect(page.locator("[data-message]")).toContainText(
    "一時的に申請を読み込めません。",
  );

  await retry.click();
  await expect(retry).toBeHidden();
  await expect(page.locator("[data-count]")).toHaveText("0件");
  expect(calls).toBe(2);
});

test("運営事務局でプロフィール変更を却下できる", async ({ page }) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/profile", (route) =>
    route.fulfill({ json: { profile: { display_name: "承認担当" } } }),
  );
  let action = "";
  await page.route("**/api/admin/profile-change-requests/*", async (route) => {
    action = (route.request().postDataJSON() as { action: string }).action;
    await route.fulfill({ json: { ok: true, status: "rejected" } });
  });
  await page.route("**/api/admin/profile-change-requests?**", (route) =>
    route.fulfill({
      json: {
        requests: [
          {
            id: "66666666-6666-4666-8666-666666666666",
            email: "member@example.com",
            proposed_display_name: "却下対象",
            status: "pending",
            submitted_at: "2026-08-22T10:00:00.000Z",
          },
        ],
      },
    }),
  );

  await page.goto("admin/profile-requests/");
  await page
    .getByLabel("処理メモ（任意）")
    .fill("所属情報を再確認してください");
  const reviewResponse = page.waitForResponse((response) => {
    const request = response.request();
    return (
      request.method() === "PATCH" &&
      new URL(response.url()).pathname ===
        "/api/admin/profile-change-requests/66666666-6666-4666-8666-666666666666"
    );
  });
  await page.getByRole("button", { name: "却下する", exact: true }).click();
  await reviewResponse;
  expect(action).toBe("reject");
});

test("統合された学習サイトの運営内自己紹介を承認できる", async ({ page }) => {
  await baseAdminMocks(page);
  let action = "";
  let reviewUrl = "";
  await page.route(
    "**/api/admin/project-profile-change-requests/*",
    async (route) => {
      action = (route.request().postDataJSON() as { action: string }).action;
      reviewUrl = route.request().url();
      await route.fulfill({ json: { ok: true, status: "approved" } });
    },
  );
  await page.route("**/api/admin/profile-change-requests?**", (route) =>
    route.fulfill({
      json: {
        requests: [],
        atlasInternalBioRequests: [
          {
            id: "77777777-7777-4777-8777-777777777777",
            email: "member@example.com",
            display_name: "申請メンバー",
            current_internal_bio: "変更前",
            proposed_internal_bio: "変更後",
            status: "pending",
            submitted_at: "2026-08-22T10:00:00.000Z",
          },
        ],
      },
    }),
  );

  await page.goto("admin/profile-requests/?section=atlas");
  await expect(page.getByText("変更後", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "承認する", exact: true }).click();
  expect(action).toBe("approve");
  expect(reviewUrl).toContain("/api/admin/project-profile-change-requests/");
});

test("タスク保存の通信・HTML応答失敗後も再試行でき、作成の連打を防ぐ", async ({
  page,
}) => {
  await baseAdminMocks(page);
  await page.route("**/api/admin/member-tasks**", (route) =>
    route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        tasks: [
          {
            id: "task-safe",
            project_id: "atlas",
            title: "障害試験",
            status: "open",
            can_update: true,
            assignee_email: "manager@example.com",
            updated_at: "2026-08-20T00:00:00.000Z",
            participation: {
              started_count: 0,
              started_by: [],
              started_by_me: false,
              can_start: true,
              completion_confirmed_count: 0,
              completion_confirmed_by: [],
              completion_confirmed_by_me: false,
              can_confirm_completion: true,
              completion_rule_label: "担当者1名の確認で完了",
              completion_progress_label: "担当者の確認 0名 / 1名",
            },
          },
        ],
      },
    }),
  );
  let writes = 0;
  await page.route("**/api/admin/operations/tasks/task-safe", async (route) => {
    writes += 1;
    if (writes === 1) return route.abort("failed");
    if (writes === 2)
      return route.fulfill({
        status: 502,
        contentType: "text/html",
        body: "<html>upstream error</html>",
      });
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("admin/member-tasks/");
  const save = page.getByRole("button", { name: "着手済みにする" });
  await save.click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(save).toBeEnabled();
  await expect(page.locator("[data-message]")).toContainText("HTTP 502");
  await expect(page.locator("[data-message]")).not.toContainText(
    "Unexpected token",
  );
  await save.click();
  await expect(page.locator("[data-message]")).toContainText(
    "着手状態を記録しました",
  );
  let creates = 0;
  await page.route("**/api/admin/operations/tasks", async (route) => {
    creates += 1;
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.fulfill({ json: { ok: true } });
  });
  await page.locator("[data-title]").fill("新規タスク");
  await page.locator("[data-create]").dblclick();
  await expect(page.locator("[data-create]")).toBeEnabled();
  expect(creates).toBe(1);
});

test("タスク検索はAPIに条件を渡し、全件数と表示件数を区別する", async ({
  page,
}) => {
  await baseAdminMocks(page);
  const queries: URLSearchParams[] = [];
  await page.route("**/api/admin/member-tasks**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(params);
    const searching = params.get("q") === "後半";
    return route.fulfill({
      json: {
        scope: { email: "manager@example.com" },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        tasks: searching
          ? [
              {
                id: "later-task",
                project_id: "atlas",
                title: "後半のタスク",
                status: "open",
                assignee_email: "manager@example.com",
                due_at: "2026-09-30T10:00",
                due_timezone: "America/New_York",
              },
            ]
          : [],
        summary: {
          total: searching ? 61 : 0,
          open: searching ? 61 : 0,
          doing: 0,
          done: 0,
        },
      },
    });
  });
  await page.goto("admin/member-tasks/");
  await page.locator("[data-task-search]").fill("後半");
  await expect(
    page.getByRole("heading", { name: "後半のタスク" }),
  ).toBeVisible();
  await expect(page.locator("[data-result-count]")).toHaveText(
    "61件中 1件を表示",
  );
  await expect(page.locator("[data-list]")).toContainText(
    "2026-09-30 10:00 (America/New_York)",
  );
  expect(queries.at(-1)?.get("q")).toBe("後半");
  await page.locator("[data-status-filter]").selectOption("doing");
  await expect.poll(() => queries.at(-1)?.get("status")).toBe("doing");
});

test("タスク詳細から戻ると検索条件・表示対象・一覧位置を復元する", async ({
  page,
}) => {
  await baseAdminMocks(page);
  const taskId = (index: number) =>
    `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`;
  const tasks = Array.from({ length: 51 }, (_, index) => ({
    id: taskId(index + 1),
    project_id: "atlas",
    title: `復元対象 ${String(index + 1).padStart(2, "0")}`,
    status: "open",
    created_by_me: true,
    assigned_to_me: false,
    can_update: false,
    is_test_data: 1,
  }));
  const queries: URLSearchParams[] = [];
  await page.route("**/api/admin/member-tasks**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    queries.push(new URLSearchParams(params));
    const isSecondPage = params.get("cursor") === "second-page";
    return route.fulfill({
      json: {
        scope: {
          email: "manager@example.com",
          isManager: true,
          memberAccess: true,
        },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        members: [],
        tasks: isSecondPage ? tasks.slice(50) : tasks.slice(0, 50),
        pagination: {
          nextCursor: isSecondPage ? null : "second-page",
          hasMore: !isSecondPage,
        },
      },
    });
  });
  await page.route("**/api/admin/task-workspaces/**", (route) =>
    route.fulfill({
      json: {
        task: {
          id: taskId(51),
          title: "復元対象 51",
          status: "open",
          updatedAt: "2026-11-10T00:00:00.000Z",
          assigneeEmails: [],
        },
        workspace: {
          summary: "",
          nextAction: "",
          waitingFor: "",
          documentId: null,
          checklist: [],
          revision: 0,
        },
        dependencies: [],
        candidates: [],
        members: [],
        history: [],
        canEdit: true,
        canAssign: true,
      },
    }),
  );

  await page.goto("admin/member-tasks/?project=atlas");
  await page.getByRole("button", { name: "自分が依頼" }).click();
  await page.locator("[data-task-search]").fill("復元");
  await page.locator("[data-status-filter]").selectOption("unfinished");
  await page.locator("[data-due-filter]").selectOption("week");
  await page.locator("[data-show-archived]").check();
  await page.locator("[data-show-test]").check();
  await expect(page.locator(`[data-task-id="${taskId(1)}"]`)).toBeVisible();
  await page.locator("[data-task-load-more]").click();
  const targetTask = page.locator(`[data-task-id="${taskId(51)}"]`);
  await expect(targetTask).toBeVisible();
  const detailLink = targetTask.getByRole("link", {
    name: "詳細・引き継ぎ →",
  });
  await detailLink.scrollIntoViewIfNeeded();
  const originalScrollY = await page.evaluate(() => window.scrollY);
  expect(originalScrollY).toBeGreaterThan(0);
  await detailLink.click();

  const backLink = page.getByRole("link", { name: "タスク管理へ戻る" });
  await expect(backLink).toHaveAttribute("href", /view=created/);
  await expect(backLink).toHaveAttribute("href", /__returnScroll=/);
  await expect(backLink).toHaveAttribute("href", /__returnCount=51/);
  await backLink.click();

  await expect(page.locator(`[data-task-id="${taskId(51)}"]`)).toBeVisible();
  await expect(page.locator("[data-task-search]")).toHaveValue("復元");
  await expect(page.locator("[data-status-filter]")).toHaveValue("unfinished");
  await expect(page.locator("[data-due-filter]")).toHaveValue("week");
  await expect(page.locator("[data-show-archived]")).toBeChecked();
  await expect(page.locator("[data-show-test]")).toBeChecked();
  await expect(page.locator('[data-filter="created"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(() =>
      queries.some(
        (params) =>
          params.get("cursor") === "second-page" &&
          params.get("view") === "created" &&
          params.get("q") === "復元" &&
          params.get("status") === "unfinished" &&
          params.get("due") === "week" &&
          params.get("includeArchived") === "1" &&
          params.get("includeTestData") === "1" &&
          params.get("project") === "atlas",
      ),
    )
    .toBe(true);
  await expect
    .poll(async () =>
      Math.abs((await page.evaluate(() => window.scrollY)) - originalScrollY),
    )
    .toBeLessThanOrEqual(3);
});

test("遷移イベント後に古いタスク一覧位置を適用しない", async ({ page }) => {
  await baseAdminMocks(page);
  let releaseSecondPage!: () => void;
  let markSecondPageStarted!: () => void;
  const secondPageGate = new Promise<void>((resolve) => {
    releaseSecondPage = resolve;
  });
  const secondPageStarted = new Promise<void>((resolve) => {
    markSecondPageStarted = resolve;
  });
  const firstPageTasks = Array.from({ length: 50 }, (_, index) => ({
    id: `task-${index + 1}`,
    project_id: "atlas",
    title: `タスク ${index + 1}`,
    status: "open",
    created_by_me: true,
    can_update: false,
  }));
  await page.route("**/api/admin/member-tasks**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const isSecondPage = params.get("cursor") === "second-page";
    if (isSecondPage) {
      markSecondPageStarted();
      await secondPageGate;
    }
    return route.fulfill({
      json: {
        scope: {
          email: "manager@example.com",
          isManager: true,
          memberAccess: true,
        },
        projects: [{ id: "atlas", name: "アトラス", role: "manager" }],
        tasks: isSecondPage
          ? [
              {
                id: "task-51",
                project_id: "atlas",
                title: "タスク 51",
                status: "open",
                created_by_me: true,
                can_update: false,
              },
            ]
          : firstPageTasks,
        pagination: {
          nextCursor: isSecondPage ? null : "second-page",
          hasMore: !isSecondPage,
        },
      },
    });
  });

  await page.goto(
    "admin/member-tasks/?view=created&__returnScroll=1200&__returnCount=51",
  );
  await secondPageStarted;
  await page.evaluate(() => {
    document.dispatchEvent(new Event("astro:before-swap"));
    window.scrollTo(0, 0);
  });
  releaseSecondPage();

  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test("横断タスクで閲覧のみのタスクは状態保存とアーカイブを表示しない", async ({
  page,
}) => {
  await baseAdminMocks(page);
  let writes = 0;
  await page.route("**/api/admin/operations/tasks/**", async (route) => {
    writes += 1;
    await route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/admin/member-tasks**", (route) =>
    route.fulfill({
      json: {
        scope: {
          email: "member@example.com",
          isManager: false,
          memberAccess: true,
        },
        projects: [{ id: "atlas", name: "アトラス", role: "member" }],
        members: [],
        tasks: [
          {
            id: "readonly-task",
            project_id: "atlas",
            title: "他のメンバーの完了タスク",
            status: "done",
            can_update: false,
            assigned_to_me: false,
          },
          {
            id: "my-task",
            project_id: "atlas",
            title: "自分のタスク",
            status: "open",
            can_update: true,
            assigned_to_me: true,
            participation: {
              started_count: 0,
              started_by: [],
              started_by_me: false,
              can_start: true,
              completion_confirmed_count: 0,
              completion_confirmed_by: [],
              completion_confirmed_by_me: false,
              can_confirm_completion: true,
              can_perform: true,
              is_requester: false,
              completion_performer_confirmations: 0,
              completion_requester_confirmed: false,
              completion_completed: false,
              completion_rule_label:
                "担当者と依頼者、または担当者2名の確認で完了",
              completion_progress_label: "担当者の確認 0名・依頼者 未確認",
            },
          },
        ],
      },
    }),
  );
  await page.goto("admin/member-tasks/?view=all");
  const readonly = page.locator('[data-task-id="readonly-task"]');
  await expect(readonly).toContainText("閲覧のみ");
  await expect(
    readonly.locator(
      "select, [data-save-status], [data-archive-task], [data-start-task], [data-completion-task]",
    ),
  ).toHaveCount(0);
  await expect(
    readonly.getByRole("link", { name: "詳細・引き継ぎ →" }),
  ).toHaveAttribute("href", "/admin/task-detail/?task=readonly-task");
  const own = page.locator('[data-task-id="my-task"]');
  await own.getByRole("button", { name: "着手済みにする" }).click();
  await expect.poll(() => writes).toBe(1);
});
