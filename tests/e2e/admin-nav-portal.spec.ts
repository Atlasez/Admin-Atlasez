import { expect, test, type Page } from "../helpers/verification-test";

type MockOptions = {
  notificationStatus?: number;
  notificationsUnavailable?: boolean;
  unreadNotificationsCount?: number;
  pendingApprovals?: number;
  taskSummary?: { openCount?: number; dueToday?: number; dueSoon?: number };
  todos?: Array<{
    id: string;
    project_id: string;
    title: string;
    status: string;
    due_at: string;
    due_timezone: string;
  }>;
  onPortalRequest?: (url: URL) => void;
  portalFailureOnce?: boolean;
  avatarUrl?: string;
  calendarEvents?: Array<{
    id: string;
    kind: "organization" | "personal";
    title: string;
    startsAt: string;
    projectName: string;
  }>;
  projects?: Array<{
    id: string;
    slug?: string;
    name: string;
    description?: string;
    role: "manager" | "member";
  }>;
  availableProjects?: Array<{
    id: string;
    slug?: string;
    name: string;
    description?: string;
  }>;
};

async function mockAdminShell(page: Page, options: MockOptions = {}) {
  let portalCalls = 0;
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/admin/auth-status") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          email: "alice@example.com",
          isManager: false,
        }),
      });
      return;
    }
    if (url.pathname === "/api/admin/profile") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          profile: {
            display_name: "Alice",
            avatar_url: options.avatarUrl ?? "",
          },
        }),
      });
      return;
    }
    if (url.pathname === "/api/admin/developer/diagnostics") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          prototypeAccess: true,
          generatedAt: "2026-10-13T00:00:00.000Z",
          checks: [],
        }),
      });
      return;
    }
    if (url.pathname === "/api/admin/notifications") {
      const status = options.notificationStatus ?? 200;
      await route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(
          status === 200
            ? {
                notifications: [
                  {
                    id: "comment-12345678",
                    kind: "comment",
                    title: "原稿へのコメント",
                    detail: "定義を確認してください。",
                    href: "/admin/editor/?document=doc-1",
                    updatedAt: "2026-08-22T00:00:00.000Z",
                    read: false,
                  },
                ],
                notificationsTruncated:
                  (options.unreadNotificationsCount ?? 0) > 20,
                unreadNotificationsCount: options.unreadNotificationsCount,
                notificationsUnavailable:
                  options.notificationsUnavailable === true,
              }
            : { error: "SQL: no such table: internal_notifications" },
        ),
      });
      return;
    }
    if (url.pathname === "/api/admin/notifications/read") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    if (url.pathname === "/api/admin/my-intake") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ entries: [] }),
      });
      return;
    }
    if (url.pathname === "/api/admin/portal") {
      options.onPortalRequest?.(url);
      portalCalls += 1;
      if (options.portalFailureOnce && portalCalls === 1) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "一時的に読み込めません。" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          projects: options.projects ?? [
            {
              id: "atlas",
              slug: "atlas",
              name: "学習サイト「アトラス」運営",
              role: "manager",
            },
          ],
          availableProjects: options.availableProjects ?? [],
          todos: options.todos ?? [],
          taskSummary: options.taskSummary,
          pendingApprovals: options.pendingApprovals ?? 0,
          notifications: [
            {
              id: "comment-12345678",
              kind: "comment",
              title: "原稿へのコメント",
              detail: "定義を確認してください。",
              href: "/admin/editor/?document=doc-1",
              updatedAt: "2026-08-22T00:00:00.000Z",
              read: false,
            },
          ],
          notificationsTruncated: (options.unreadNotificationsCount ?? 0) > 20,
          unreadNotificationsCount: options.unreadNotificationsCount ?? 0,
          notificationsUnavailable: options.notificationsUnavailable === true,
          calendar: { events: options.calendarEvents ?? [] },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "not found" }),
    });
  });
}

test("ブランド・通知・プロフィールの各アイコンを表示する", async ({ page }) => {
  const avatarUrl =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'%3E%3Crect width='32' height='32' fill='%232d6ea8'/%3E%3C/svg%3E";
  await mockAdminShell(page, { avatarUrl });
  await page.goto("admin/portal/");

  const brand = page.locator(".admin-nav-brand-logo img");
  const avatar = page.locator("[data-admin-account-image]");
  const notification = page.locator("[data-admin-notifications] svg");
  await expect(brand).toBeVisible();
  await expect(avatar).toBeVisible();
  await expect(notification).toBeVisible();
  await expect(brand).toHaveJSProperty("complete", true);
  await expect(avatar).toHaveJSProperty("complete", true);
  expect(
    await brand.evaluate((image) => (image as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
  expect(
    await avatar.evaluate((image) => (image as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
});

test("通知ソースの一部が利用できない場合は警告し一括既読を無効にする", async ({
  page,
}) => {
  await mockAdminShell(page, {
    notificationsUnavailable: true,
    unreadNotificationsCount: 1,
  });
  await page.goto("admin/portal/");

  const notificationButton = page.locator("[data-admin-notifications]");
  await expect(notificationButton).toHaveAttribute(
    "aria-label",
    /一部の通知を取得できませんでした/,
  );
  await expect(page.locator("[data-admin-notification-count]")).toBeHidden();

  await notificationButton.click();
  const notificationList = page.locator("[data-admin-notification-list]");
  await expect(notificationList).toContainText(
    "一部の通知を取得できませんでした。運営管理者へ連絡してください。",
  );
  await expect(notificationList).toContainText("原稿へのコメント");
  await expect(page.locator("[data-mark-all-notifications-read]")).toBeHidden();
});

test("ポータルのAtlasez運営アプリにテスト機能であることを表示する", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");
  const download = page.locator(".portal-app-download");
  const label = download.locator(".portal-app-test-label");
  await expect(download).toContainText("Atlasez運営アプリ");
  await expect(label).toHaveText("テスト機能");
  await expect(download).not.toContainText("テスト機能です。");
  await expect(download).not.toContainText(
    "Mac用アプリをダウンロードできます。",
  );
  await expect(
    download.getByRole("link", { name: "macOS版をダウンロード" }),
  ).toHaveAttribute(
    "href",
    "https://github.com/Atlasez/Admin-Atlasez/releases/latest/download/Atlasez-Admin.dmg",
  );
  const usesDangerOnDark = await label.evaluate((element) => {
    document.documentElement.dataset.prefBg = "dark";
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    element.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(element).color === expected;
  });
  expect(usesDangerOnDark).toBe(true);
});

test("表示設定から縦型ナビを切り替え、ジャンルを畳んで設定を維持できる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  const root = page.locator("html");
  const nav = page.getByRole("navigation", { name: "運営用サイトメニュー" });
  const settings = page.locator("[data-settings-menu]");
  await expect(root).not.toHaveAttribute("data-admin-tab-view", "enabled");
  await expect(nav).toHaveCSS("position", "static");
  await expect(nav.locator("[data-admin-tab-home-link]")).toBeHidden();
  await page.locator("[data-settings-menu] > summary").click();
  await expect(settings.locator("[name=adminTabs]")).not.toBeChecked();

  const settingsTestLabel = settings.locator("[data-admin-tab-setting] strong");
  await expect(settingsTestLabel).toHaveText("テスト機能");
  const settingsLabelUsesDanger = await settingsTestLabel.evaluate(
    (element) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--danger)";
      element.parentElement?.append(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      return getComputedStyle(element).color === expected;
    },
  );
  expect(settingsLabelUsesDanger).toBe(true);

  await settings.locator("[name=adminTabs]").check();
  await expect(root).toHaveAttribute("data-admin-tab-view", "enabled");
  await expect(nav).toHaveCSS("position", "fixed");
  await expect(page.locator(".admin-layout-main")).toHaveCSS(
    "margin-left",
    "260px",
  );
  const navTestLabel = nav.locator("[data-admin-nav-test-label]");
  await expect(navTestLabel).toHaveText("テスト機能");
  const navLabelUsesDanger = await navTestLabel.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    element.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return getComputedStyle(element).color === expected;
  });
  expect(navLabelUsesDanger).toBe(true);

  const workGroup = nav.getByRole("button", { name: "作業" });
  const memberTasks = nav.getByRole("link", { name: "自分の担当タスク" });
  await expect(memberTasks).toBeVisible();
  await workGroup.click();
  await expect(workGroup).toHaveAttribute("aria-expanded", "false");
  await expect(memberTasks).toBeHidden();
  await workGroup.click();
  await expect(memberTasks).toBeVisible();
  await memberTasks.click();
  await expect(page).toHaveURL(/\/admin\/member-tasks\//);
  await expect(root).toHaveAttribute("data-admin-tab-view", "enabled");
  await expect(
    nav.getByRole("link", { name: "自分の担当タスク" }),
  ).toHaveAttribute("aria-current", "page");

  await page.reload();
  await expect(root).toHaveAttribute("data-admin-tab-view", "enabled");
  await page.locator("[data-settings-menu] > summary").click();
  await expect(settings.locator("[name=adminTabs]")).toBeChecked();

  await settings
    .locator(".a11y-options")
    .first()
    .getByText("大", { exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("atlasez-prefs") ?? "{}").adminTabs,
      ),
    )
    .toBe("enabled");
  await settings.locator("[name=adminTabs]").uncheck();
  await expect(root).not.toHaveAttribute("data-admin-tab-view", "enabled");
  await expect(page.locator(".admin-layout-main")).toHaveCSS(
    "margin-left",
    "0px",
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("atlasez-prefs") ?? "{}").adminTabs,
      ),
    )
    .toBeUndefined();
});

test("縦型ナビを初期設定に戻すとオフに戻り、狭い画面では既存メニューを使う", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAdminShell(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "atlasez-prefs",
      JSON.stringify({ adminTabs: "enabled" }),
    );
  });
  await page.goto("admin/portal/");

  const root = page.locator("html");
  const nav = page.getByRole("navigation", { name: "運営用サイトメニュー" });
  await expect(root).toHaveAttribute("data-admin-tab-view", "enabled");
  await page.locator("[data-settings-menu] > summary").click();
  const settings = page.locator("[data-settings-menu]");
  await settings.locator("[data-a11y-reset]").click();
  await expect(root).not.toHaveAttribute("data-admin-tab-view", "enabled");
  await expect(settings.locator("[name=adminTabs]")).not.toBeChecked();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("atlasez-prefs")))
    .toBeNull();
  await settings.locator("[name=adminTabs]").check();
  await expect(root).toHaveAttribute("data-admin-tab-view", "enabled");
  await page.locator("[data-settings-menu] > summary").click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("[data-admin-menu-toggle]")).toBeVisible();
  await page.locator("[data-admin-menu-toggle]").click();
  await expect(nav).toBeVisible();
  await expect(nav).toHaveCSS("position", "static");
  await expect(
    nav.getByRole("link", { name: "自分の担当タスク" }),
  ).toBeVisible();
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.viewportWidth);
});

test("XAI風の独立ポータル案で既存の項目と操作を表示する", async ({ page }) => {
  await mockAdminShell(page, {
    projects: [
      {
        id: "atlas",
        slug: "atlas",
        name: "学習サイト「アトラス」運営",
        description: "学習サイト「アトラス」の運営プロジェクト",
        role: "manager",
      },
    ],
    todos: [
      {
        id: "prototype-task",
        project_id: "atlas",
        title: "プロトタイプの表示確認",
        status: "open",
        due_at: "",
        due_timezone: "Asia/Tokyo",
      },
    ],
  });
  const selectors = [
    ".portal",
    ".portal h1",
    ".portal .application-link",
    ".portal .portal-summary-item strong",
    ".portal .project-entry-card strong",
    ".portal .home-section",
  ];
  const readTypographyAndPalette = async () =>
    Promise.all(
      selectors.map((selector) =>
        page
          .locator(selector)
          .first()
          .evaluate((element) => {
            const style = getComputedStyle(element);
            return {
              fontFamily: style.fontFamily,
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              color: style.color,
              backgroundColor: style.backgroundColor,
            };
          }),
      ),
    );

  await page.goto("admin/portal/");
  const sourceTypographyAndPalette = await readTypographyAndPalette();
  await page.goto("admin/portal-prototype/");

  const prototype = page.locator(".portal-xai");
  await expect(prototype).toBeVisible();
  await expect(page.locator("[data-admin-nav]")).toHaveAttribute(
    "data-current-site",
    "portal",
  );
  await expect(page.locator("[data-admin-breadcrumbs]")).toBeHidden();
  await expect(
    prototype.getByRole("heading", { name: "Atlasezメンバー用サイト" }),
  ).toBeVisible();
  await expect(prototype.locator(".portal-summary-item")).toHaveCount(5);
  await expect(prototype.locator(".project-entry-card")).toContainText(
    "学習サイト「アトラス」運営",
  );
  await expect(prototype.locator(".todo-card")).toContainText(
    "プロトタイプの表示確認",
  );
  expect(await readTypographyAndPalette()).toEqual(sourceTypographyAndPalette);
  await expect
    .poll(() =>
      prototype
        .locator("> header > div")
        .evaluate((element) => getComputedStyle(element, "::before").content),
    )
    .toBe("none");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      })),
    )
    .toEqual({ scrollWidth: 390, viewportWidth: 390 });
});

test("Developer画面からXAIサイトとポータル案を開ける", async ({ page }) => {
  await mockAdminShell(page);
  await page.goto("admin/developer/?mode=developer");

  await expect(
    page.getByRole("link", { name: /XAI UIプロトタイプ/ }),
  ).toHaveAttribute("href", "/xai-prototype/");
  await expect(
    page.getByRole("link", { name: /ポータル UIプロトタイプ/ }),
  ).toHaveAttribute("href", "/admin/portal-prototype/");
  await expect(
    page.getByRole("link", { name: /運営UIレビュー/ }),
  ).toHaveAttribute("href", "/admin/ui-review-prototype/");
});

test("運営HomeプロトタイプはURLから開き、他ページからリンクしない", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "alice@example.com",
        isManager: true,
        canAccessAdmin: true,
      }),
    });
  });
  await page.goto("admin/developer/?mode=developer");
  await expect(page.locator('a[href="/admin/home-prototype/"]')).toHaveCount(0);
  await page.goto("admin/home-prototype/");

  const prototype = page.locator("[data-admin-home-prototype]");
  await expect(prototype).toBeVisible();
  await expect(
    prototype.getByRole("heading", { name: "ホーム", level: 1 }),
  ).toBeVisible();
  await expect(
    prototype.getByText("今日の対応と、よく使う運営機能をまとめています。"),
  ).toHaveCount(0);
  await expect(prototype.getByText("表示内容はサンプルです。")).toBeVisible();
  const sharedNavigation = page.locator("[data-admin-nav]");
  await expect(sharedNavigation).toHaveAttribute(
    "data-admin-nav-layout",
    "workspace-home",
  );
  await expect(sharedNavigation.locator("[data-admin-command]")).toBeVisible();
  await expect(
    sharedNavigation.locator("[data-admin-notifications]"),
  ).toBeVisible();
  await expect(
    sharedNavigation.locator("[data-admin-account-profile]"),
  ).toHaveAttribute("href", "/admin/member-profile/");

  const sidebarToggle = prototype.locator("[data-home-sidebar-toggle]");
  await expect(sidebarToggle).toHaveAttribute("aria-expanded", "true");
  await sidebarToggle.click();
  await expect(prototype).toHaveClass(/is-sidebar-collapsed/);
  await expect(sidebarToggle).toHaveAttribute(
    "aria-label",
    "ナビゲーションを展開する",
  );
  await expect(sidebarToggle).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(() =>
      prototype.evaluate((element) =>
        getComputedStyle(element).getPropertyValue("--home-nav-width").trim(),
      ),
    )
    .toBe("68px");
  await page.reload();
  await expect(prototype).toHaveClass(/is-sidebar-collapsed/);
  await sidebarToggle.click();
  await expect(prototype).not.toHaveClass(/is-sidebar-collapsed/);

  await page.keyboard.press("Control+k");
  await expect(page.locator("#admin-command-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#admin-command-dialog")).toBeHidden();

  const verticalNavigation = prototype.getByRole("navigation", {
    name: "ページ",
  });
  await expect(
    verticalNavigation.getByRole("link", { name: "ホーム" }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    verticalNavigation.getByRole("link", { name: "編集・フィードバック" }),
  ).toHaveAttribute("href", "/admin/articles/");
  const navigationSearch = prototype.getByRole("searchbox", {
    name: "ページ一覧を絞り込む",
  });
  await navigationSearch.fill("同時作業会");
  await expect(
    verticalNavigation.getByRole("link", { name: "同時作業会" }),
  ).toHaveCount(1);
  await expect(
    verticalNavigation.getByRole("link", { name: "編集・フィードバック" }),
  ).toHaveCount(0);
  await navigationSearch.fill("");
  await expect(
    page.locator('[data-admin-nav] a[href="/admin/home-prototype/"]'),
  ).toHaveCount(0);

  const responseRows = prototype.locator(".home-response-row:visible");
  const responseCount = prototype.locator("[data-home-response-count]");
  await expect(responseRows).toHaveCount(2);
  await expect(responseCount).toHaveText("2件を表示 / 4件");
  await expect(
    prototype.getByRole("button", { name: "自分の担当" }),
  ).toHaveAttribute("aria-pressed", "true");
  await prototype.getByRole("button", { name: "すべて" }).click();
  await expect(responseRows).toHaveCount(4);
  await expect(responseCount).toHaveText("4件を表示 / 4件");
  await expect(
    prototype.getByRole("button", { name: "自分の担当" }),
  ).toHaveAttribute("aria-pressed", "false");
  await prototype.getByRole("button", { name: "自分の担当" }).click();
  await expect(responseRows).toHaveCount(2);
  await expect(responseCount).toHaveText("2件を表示 / 4件");
  await expect(
    prototype.getByRole("button", { name: "自分の担当" }),
  ).toHaveAttribute("aria-pressed", "true");
  await prototype.getByRole("button", { name: "期限超過" }).click();
  await expect(responseRows).toHaveCount(1);
  await expect(responseRows.first()).toContainText(
    "運営参加応募への返信を確認",
  );
  await prototype.getByRole("button", { name: "すべて" }).click();

  const secondarySection = prototype.locator(".home-secondary-section");
  const recentActivityPanel = prototype.locator(
    '[data-home-widget="activity"]',
  );
  await expect(secondarySection).toBeVisible();
  await expect(secondarySection).not.toHaveAttribute("open", "");
  await expect(recentActivityPanel).toBeHidden();
  await secondarySection.locator("summary").click();
  await expect(secondarySection).toHaveAttribute("open", "");
  await expect(recentActivityPanel).toBeVisible();
  await expect(
    prototype.locator('[data-home-widget="projects"]'),
  ).toBeVisible();
  await secondarySection.locator("summary").click();
  await expect(recentActivityPanel).toBeHidden();

  await prototype.getByRole("button", { name: "カスタマイズ" }).click();
  const customizer = page.getByRole("dialog", {
    name: "表示設定",
  });
  await expect(customizer).toBeVisible();
  const activityToggle = customizer.getByRole("checkbox", {
    name: "最近の動き",
  });
  await activityToggle.uncheck();
  await expect(
    prototype.locator('[data-home-widget="activity"]'),
  ).toHaveAttribute("data-home-custom-hidden", "");
  await customizer.getByRole("button", { name: "次の予定を上へ" }).click();
  await expect
    .poll(() =>
      prototype
        .locator('[data-home-widget="calendar"]')
        .evaluate((element) => getComputedStyle(element).order),
    )
    .toBe("0");
  await customizer.getByRole("button", { name: "閉じる", exact: true }).click();
  await page.reload();
  await expect(prototype.locator('[data-home-widget="calendar"]')).toHaveCSS(
    "order",
    "0",
  );
  await expect(
    prototype.locator('[data-home-widget="activity"]'),
  ).toHaveAttribute("data-home-custom-hidden", "");
  await prototype.getByRole("button", { name: "カスタマイズ" }).click();
  const resetDialog = page.getByRole("dialog", {
    name: "表示設定",
  });
  await resetDialog.getByRole("button", { name: "初期状態に戻す" }).click();
  await expect(prototype.locator('[data-home-widget="calendar"]')).toHaveCSS(
    "order",
    "1",
  );
  await expect(
    prototype.locator('[data-home-widget="activity"]'),
  ).not.toHaveAttribute("data-home-custom-hidden", "");
  await resetDialog
    .getByRole("button", { name: "閉じる", exact: true })
    .click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sidebarToggle).toBeHidden();
  await prototype.getByRole("button", { name: "ナビゲーションを開く" }).click();
  await expect(
    verticalNavigation.getByRole("link", { name: "編集・フィードバック" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      })),
    )
    .toEqual({ scrollWidth: 390, viewportWidth: 390 });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await verticalNavigation
    .getByRole("link", { name: "メンバー用サイト" })
    .click();
  await expect(page).toHaveURL(/\/admin\/portal\/$/);
  await expect(sharedNavigation).not.toHaveAttribute(
    "data-admin-nav-layout",
    "workspace-home",
  );
  await expect(sharedNavigation.locator("#admin-primary-nav")).toBeVisible();
});

test("運営Homeの分野・プロジェクト・タスクを階層でたどれる", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "alice@example.com",
        isManager: true,
        canAccessAdmin: true,
      }),
    });
  });
  const apiWrites: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/admin/") &&
      !["GET", "HEAD"].includes(request.method())
    ) {
      apiWrites.push(`${request.method()} ${url.pathname}`);
    }
  });

  await page.goto("admin/home-prototype/");
  const prototype = page.locator("[data-admin-home-prototype]");
  const explorer = prototype.locator("[data-home-hierarchy]");
  await expect(explorer).toBeVisible();

  await explorer.getByRole("button", { name: /学び・コンテンツ/ }).click();
  await expect(
    explorer.getByRole("navigation", { name: "ホーム内の階層" }),
  ).toContainText("学び・コンテンツ");
  await explorer
    .getByRole("button", { name: /学習サイト「アトラス」/ })
    .click();
  await explorer.getByRole("tab", { name: "タスク" }).click();
  await expect(
    explorer.getByRole("button", { name: /線形代数の基礎/ }),
  ).toBeVisible();
  await explorer
    .getByRole("group", { name: "タスクを絞り込む" })
    .getByRole("button", { name: "期限超過" })
    .click();
  await expect(explorer.locator(".home-hierarchy-record")).toHaveCount(1);
  await expect(explorer.locator(".home-hierarchy-record")).toContainText(
    "運営参加応募への返信を確認",
  );
  await explorer.getByRole("button", { name: "すべて" }).click();
  await explorer.getByRole("button", { name: /線形代数の基礎/ }).click();

  await expect(
    explorer.getByRole("heading", {
      level: 3,
      name: "「線形代数の基礎」の最終レビュー",
    }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    /#area=learning-content&project=atlas&tab=tasks&type=task&item=atlas-linear-review$/,
  );
  await expect(
    explorer.getByRole("link", { name: /関連する管理ページを開く/ }),
  ).toHaveAttribute("href", "/admin/articles/");
  expect(apiWrites).toEqual([]);

  await page.goBack();
  await expect(explorer.getByRole("tab", { name: "タスク" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    explorer.getByRole("button", { name: /線形代数の基礎/ }),
  ).toBeVisible();
});

test("Homeの各タブ内をジャンルごとに開閉し、タブ移動後も状態を保つ", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "alice@example.com",
        isManager: true,
        canAccessAdmin: true,
      }),
    });
  });

  await page.goto("admin/home-prototype/");
  const explorer = page.locator("[data-home-hierarchy]");
  await explorer.getByRole("button", { name: /学び・コンテンツ/ }).click();
  await explorer
    .getByRole("button", { name: /学習サイト「アトラス」/ })
    .click();

  await expect(explorer.locator("details.home-hierarchy-group")).toHaveCount(3);
  await explorer.getByRole("tab", { name: "タスク" }).click();
  await expect(explorer.locator("details.home-hierarchy-group")).toHaveCount(2);
  const articleGroup = explorer.locator(
    'details[data-home-group-key="tasks:atlas:記事制作"]',
  );
  const articleRecord = articleGroup
    .locator(".home-hierarchy-record")
    .filter({ hasText: "線形代数の基礎" });
  await expect(articleGroup).toHaveAttribute("open", "");
  await expect(articleRecord).toBeVisible();
  await articleGroup.locator("summary").click();
  await expect(articleGroup).not.toHaveAttribute("open", "");
  await expect(articleRecord).toBeHidden();

  await explorer.getByRole("tab", { name: "予定" }).click();
  await expect(explorer.locator("details.home-hierarchy-group")).toHaveCount(1);
  await explorer.getByRole("tab", { name: "タスク" }).click();
  await expect(articleGroup).not.toHaveAttribute("open", "");
  await expect(articleRecord).toBeHidden();
  await articleGroup.locator("summary").click();
  await expect(articleRecord).toBeVisible();

  await explorer.getByRole("tab", { name: "メンバー" }).click();
  await expect(explorer.locator("details.home-hierarchy-group")).toHaveCount(2);
});

test("運営Homeの検索と予定詳細は階層をまたいで開ける", async ({ page }) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "alice@example.com",
        isManager: true,
        canAccessAdmin: true,
      }),
    });
  });

  await page.goto(
    "admin/home-prototype/#area=community-events&project=thinking-cafe&tab=events&type=event&item=cafe-talk",
  );
  const explorer = page.locator("[data-home-hierarchy]");
  await expect(
    explorer.getByRole("heading", { level: 3, name: "考えるカフェ・対話会" }),
  ).toBeVisible();
  await expect(
    explorer.getByRole("link", { name: "カレンダーを開く" }),
  ).toHaveAttribute("href", "/admin/calendar/?project=thinking-cafe");

  const search = explorer.getByRole("searchbox", {
    name: "分野・プロジェクト・タスク・予定を検索",
  });
  await search.fill("次回ゼミ資料");
  await explorer.getByRole("button", { name: /次回ゼミ資料を更新/ }).click();
  await expect(
    explorer.getByRole("heading", { level: 3, name: "次回ゼミ資料を更新" }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    /#area=learning-content&project=seminar-platform&tab=tasks&type=task&item=seminar-materials$/,
  );
  await page.reload();
  await expect(
    explorer.getByRole("heading", { level: 3, name: "次回ゼミ資料を更新" }),
  ).toBeVisible();
});

test("Homeの管理トップリンクはプロジェクト担当権限に合わせる", async ({
  page,
}) => {
  await mockAdminShell(page);
  let managerProjects: string[] = [];
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "alice@example.com",
        isManager: false,
        managerProjects,
        canAccessAdmin: true,
      }),
    });
  });

  await page.goto("admin/home-prototype/");
  const explorer = page.locator("[data-home-hierarchy]");
  await explorer.getByRole("button", { name: /学び・コンテンツ/ }).click();
  await explorer
    .getByRole("button", { name: /学習サイト「アトラス」/ })
    .click();
  await explorer.getByRole("tab", { name: "関連ページ" }).click();
  await expect
    .poll(() => explorer.evaluate((element) => element.dataset.homeIsManager))
    .toBe("false");
  await expect
    .poll(() =>
      explorer.evaluate((element) => element.dataset.homeManagerProjects),
    )
    .toBe("[]");
  await expect(explorer.getByRole("link", { name: "管理トップ" })).toHaveCount(
    0,
  );
  await expect(
    explorer.getByRole("link", { name: "タスク管理" }),
  ).toHaveAttribute("href", "/admin/operations/?project=atlas");

  managerProjects = ["atlas"];
  await page.reload();
  await expect(
    explorer.getByRole("link", { name: "管理トップ" }),
  ).toHaveAttribute("href", "/admin/manage/?project=atlas");
});

test("運営Homeは管理権限のないメンバーにも開き、運営専用リンクを表示しない", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/auth-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "member@example.com",
        isManager: false,
        canAccessAdmin: false,
      }),
    });
  });

  await page.goto("admin/home-prototype/");

  const prototype = page.locator("[data-admin-home-prototype]");
  const verticalNavigation = prototype.getByRole("navigation", {
    name: "ページ",
  });
  await expect(
    prototype.getByRole("heading", { name: "ホーム", level: 1 }),
  ).toBeVisible();
  await expect(prototype.locator("[data-home-hierarchy]")).toBeHidden();
  await expect(
    verticalNavigation.getByRole("link", { name: "自分の担当タスク" }),
  ).toBeVisible();
  await expect(
    verticalNavigation.getByRole("link", { name: "編集・フィードバック" }),
  ).toHaveCount(0);
  await expect(prototype.locator("[data-admin-content]")).toHaveCount(5);
  await expect(prototype.locator("[data-admin-content]").first()).toBeHidden();
  const memberDashboard = prototype.locator("[data-home-member-dashboard]");
  await expect(memberDashboard).toBeVisible();
  const secondarySection = prototype.locator(".home-secondary-section");
  await expect(secondarySection).toBeHidden();
  await expect(
    memberDashboard.getByText("メンバーページの紹介文を確認"),
  ).toBeVisible();
  await expect(memberDashboard.getByText("記事レビュー会")).toBeVisible();

  await prototype.getByRole("button", { name: "カスタマイズ" }).click();
  const customizer = page.getByRole("dialog", {
    name: "表示設定",
  });
  await customizer
    .getByRole("checkbox", { name: "今日の予定とタスク" })
    .uncheck();
  await expect(memberDashboard).toBeHidden();
  await customizer
    .getByRole("checkbox", { name: "今日の予定とタスク" })
    .check();
  await expect(memberDashboard).toBeVisible();
  await customizer.getByRole("checkbox", { name: "運営状況" }).check();
  await expect(prototype.locator(".home-summary")).toBeHidden();
  const activityToggle = customizer.getByRole("checkbox", {
    name: "最近の動き",
  });
  await activityToggle.uncheck();
  await activityToggle.check();
  await expect(secondarySection).toBeHidden();
  await expect(
    verticalNavigation.getByRole("link", { name: "編集・フィードバック" }),
  ).toHaveCount(0);
  await customizer.getByRole("button", { name: "閉じる", exact: true }).click();

  await expect(
    verticalNavigation.getByRole("link", { name: "プロフィール承認" }),
  ).toHaveCount(0);
});

test("通知panelをtoggle・外側・Escape・閉じるボタンで操作できる", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  const toggle = page.locator("[data-admin-notifications]");
  const panel = page.locator("[data-admin-notification-panel]");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute(
    "aria-controls",
    "admin-notification-panel",
  );
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toBeHidden();

  await toggle.click();
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toContainText("原稿へのコメント");

  await panel.getByText("通知", { exact: true }).click();
  await expect(panel).toBeVisible();

  await toggle.click();
  await expect(panel).toBeHidden();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await page.getByRole("heading", { name: "Atlasezメンバー用サイト" }).click();
  await expect(panel).toBeHidden();

  await toggle.click();
  await panel.getByRole("button", { name: "通知を閉じる" }).click();
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();
});

test("通知取得失敗を空状態や内部エラーに置き換えない", async ({ page }) => {
  await mockAdminShell(page, { notificationStatus: 500 });
  await page.goto("admin/portal/");

  await page.locator("[data-admin-notifications]").click();
  const panel = page.locator("[data-admin-notification-panel]");
  await expect(panel).toContainText(
    "通知を取得できませんでした。時間をおいて再度お試しください。",
  );
  await expect(panel).not.toContainText("通知はまだありません。");
  await expect(panel).not.toContainText("internal_notifications");
  await expect(
    panel.locator("[data-mark-all-notifications-read]"),
  ).toBeHidden();
});

test("ClientRouterで往復後も通知とportal言語更新が一度の操作で動く", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  await page.getByRole("link", { name: /学習サイト「アトラス」運営/ }).click();
  await expect(page).toHaveURL(/\/admin\/atlas\/$/);
  await page.locator(".project-heading > a").click();
  await expect(page).toHaveURL(/\/admin\/portal\/$/);

  const toggle = page.locator("[data-admin-notifications]");
  const panel = page.locator("[data-admin-notification-panel]");
  await expect(panel).toBeHidden();
  await toggle.click();
  await expect(panel).toBeVisible();
  await panel.getByText("通知", { exact: true }).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  await page.evaluate(() => {
    localStorage.setItem("atlasez-prefs", JSON.stringify({ lang: "eng" }));
    window.dispatchEvent(new CustomEvent("atlasez-lang-change"));
  });
  await expect(page.locator("[data-todos]")).toHaveText(
    "There are no open tasks.",
  );
  await expect(
    page.getByRole("heading", { name: "Co-working & social events" }),
  ).toBeVisible();
});

test("ポータルの不要な説明文を削除し、案内と見出しを残す", async ({ page }) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  await expect(
    page.getByText("プロフィール、相談先、最初の小タスクを確認しましょう。"),
  ).toHaveCount(0);
  await expect(
    page.getByText("あなたの権限に応じた参加中のプロジェクトです。"),
  ).toHaveCount(0);
  await expect(page.getByText("初参加の方へ", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "参加後の案内 →" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "参加中のプロジェクト" }),
  ).toBeVisible();
});

test("portalの小ラベルだけを削除し主要sectionを維持する", async ({ page }) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  await expect(page.getByText("PROJECTS", { exact: true })).toHaveCount(0);
  await expect(page.getByText("EVENTS", { exact: true })).toHaveCount(0);
  await expect(page.getByText("MY TASKS", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "参加中のプロジェクト" }),
  ).toBeVisible();
  await expect(page.locator('[data-admin-project-link="manage"]')).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "運営として参加中" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "参加者として参加中" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "同時作業会・交流会の日程" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "自分の未完了タスク" }),
  ).toBeVisible();
});

test("承認待ちは履歴通知ではなくpending申請の件数を表示する", async ({
  page,
}) => {
  await mockAdminShell(page, { pendingApprovals: 0 });
  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      json: {
        notifications: [
          {
            id: "publication-review-history-12345678",
            kind: "publication-review",
            title: "処理済みの公開審査",
            read: false,
          },
        ],
      },
    });
  });
  await page.goto("admin/portal/");
  await expect(page.locator('[data-summary-value="approvals"]')).toHaveText(
    "0",
  );
  await expect(page.locator('[data-summary-detail="approvals"]')).toHaveText(
    "承認待ちはありません",
  );
  await expect(
    page.locator('[data-summary-value="approvals"]').locator("xpath=.."),
  ).toHaveAttribute("href", "/admin/action-center/?filter=approvals");
});

test("ポータルのサマリーは表示上限を超えたタスク・通知も正確に表示する", async ({
  page,
}) => {
  await mockAdminShell(page, {
    taskSummary: { openCount: 127, dueToday: 4, dueSoon: 9 },
    unreadNotificationsCount: 23,
  });
  await page.goto("admin/portal/");
  await expect(page.locator("[data-todo-summary]")).toHaveText("127件を確認");
  await expect(page.locator('[data-summary-value="today"]')).toHaveText("4");
  await expect(page.locator('[data-summary-value="due-soon"]')).toHaveText("9");
  await expect(page.locator('[data-summary-value="unread"]')).toHaveText("23");
  await expect(page.locator('[data-summary-detail="unread"]')).toHaveText(
    "通知を確認",
  );
});

test("通知panelは未読件数の上限超過を示し、通知一覧へ移動できる", async ({
  page,
}) => {
  await mockAdminShell(page, { unreadNotificationsCount: 24 });
  await page.goto("admin/portal/");

  const toggle = page.locator("[data-admin-notifications]");
  await expect(toggle.locator("[data-admin-notification-count]")).toHaveText(
    "24+",
  );
  await toggle.click();
  await page
    .locator("[data-admin-notification-panel]")
    .getByRole("link", {
      name: "通知一覧を見る",
    })
    .click();
  await expect(page).toHaveURL(/\/admin\/notifications\/$/);
});

test("通知panelは旧リマインダー準備中を示し、一括既読を止める", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      json: {
        notifications: [
          {
            id: "comment-current12345678",
            title: "現在の通知",
            detail: "確認が必要です。",
            href: "/admin/editor/",
            read: false,
          },
        ],
        unreadNotificationsCount: 1,
        legacyReminderNormalizationPending: true,
        legacyReminderNormalizationFailed: false,
      },
    });
  });
  await page.goto("admin/portal/");
  const panel = page.locator("[data-admin-notification-panel]");
  await page.locator("[data-admin-notifications]").click();
  await expect(panel.locator("[data-legacy-reminder-status]")).toBeVisible();
  await expect(
    panel.locator("[data-mark-all-notifications-read]"),
  ).toBeDisabled();
  await expect(panel.locator("[data-legacy-reminder-failed]")).toBeHidden();
});

test("不正リマインダーの警告中も他の通知を一括既読できる", async ({ page }) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      json: {
        notifications: [
          {
            id: "comment-current12345678",
            title: "現在の通知",
            detail: "確認が必要です。",
            href: "/admin/editor/",
            read: false,
          },
        ],
        unreadNotificationsCount: 1,
        legacyReminderNormalizationPending: false,
        legacyReminderNormalizationFailed: true,
      },
    });
  });
  await page.goto("admin/portal/");
  const panel = page.locator("[data-admin-notification-panel]");
  await page.locator("[data-admin-notifications]").click();
  await expect(panel.locator("[data-legacy-reminder-failed]")).toBeVisible();
  await expect(
    panel.locator("[data-mark-all-notifications-read]"),
  ).toBeEnabled();
});

test("旧リマインダー準備中は不完全な一括既読を防ぎ状態を表示する", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      json: {
        notifications: [
          {
            id: "comment-current12345678",
            title: "現在の通知",
            detail: "確認が必要です。",
            href: "/admin/editor/",
            read: false,
          },
        ],
        unreadNotificationsCount: 1,
        totalNotifications: 1,
        legacyReminderNormalizationPending: true,
      },
    });
  });

  await page.goto("admin/notifications/");

  await expect(
    page.getByRole("status").filter({
      hasText: "古いタスクリマインダーを準備中です。",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "一覧をすべて既読" }),
  ).toBeDisabled();
});

test("通知一覧はカーソルページ送り・未読絞り込み・すべて既読を扱う", async ({
  page,
}) => {
  await mockAdminShell(page);
  const readPayloads: unknown[] = [];
  const requests: URL[] = [];
  await page.route("**/api/admin/notifications**", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    if (url.searchParams.get("unreadOnly") === "true") {
      await route.fulfill({
        json: {
          notifications: [
            {
              id: "comment-older12345678",
              kind: "comment",
              title: "古い未読通知",
              detail: "未読フィルターで見つかる通知です。",
              href: "/admin/editor/",
              updatedAt: "2026-08-01T00:00:00.000Z",
              read: false,
            },
          ],
          unreadNotificationsCount: 1,
          totalNotifications: 1,
          nextCursor: null,
        },
      });
      return;
    }
    const cursor = url.searchParams.get("cursor");
    await route.fulfill({
      json: {
        notifications: !cursor
          ? [
              {
                id: "comment-newest12345678",
                kind: "comment",
                title: "新しい通知",
                detail: "新しい通知です。",
                href: "/admin/editor/",
                updatedAt: "2026-08-22T00:00:00.000Z",
                read: false,
              },
            ]
          : [
              {
                id: "comment-older12345678",
                kind: "comment",
                title: "古い通知",
                detail: "2件目の通知です。",
                href: "/admin/editor/",
                updatedAt: "2026-08-01T00:00:00.000Z",
                read: true,
              },
            ],
        unreadNotificationsCount: 1,
        totalNotifications: 2,
        nextCursor: cursor ? null : "cursor-older-page",
      },
    });
  });
  await page.route("**/api/admin/notifications/read", async (route) => {
    readPayloads.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, markedCount: 1 } });
  });

  await page.goto("admin/notifications/");
  await expect(
    page.getByRole("heading", { name: "通知", exact: true }),
  ).toBeVisible();
  const newestNotification = page.getByRole("link", { name: "新しい通知" });
  await expect(newestNotification).toBeVisible();
  const modifiedClickPrevented = await newestNotification.evaluate((link) => {
    const href = link.getAttribute("href");
    // Ctrl+click default navigation is browser-controlled; detach the href only
    // during this synthetic event so the test observes our handler, not that default.
    link.removeAttribute("href");
    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
    });
    link.dispatchEvent(event);
    if (href !== null) link.setAttribute("href", href);
    return event.defaultPrevented;
  });
  expect(modifiedClickPrevented).toBe(false);
  await page.getByRole("button", { name: "さらに読み込む" }).click();
  await expect(page.getByRole("link", { name: "古い通知" })).toBeVisible();
  expect(
    requests.some(
      (request) => request.searchParams.get("cursor") === "cursor-older-page",
    ),
  ).toBe(true);
  expect(requests.every((request) => !request.searchParams.has("offset"))).toBe(
    true,
  );

  await page.getByRole("button", { name: "未読", exact: true }).click();
  await expect(page.getByRole("link", { name: "古い未読通知" })).toBeVisible();
  await expect(page.getByRole("link", { name: "新しい通知" })).toHaveCount(0);

  await page.getByRole("button", { name: "一覧をすべて既読" }).click();
  await expect.poll(() => readPayloads).toEqual([{ all: true }]);
});

test("通知の絞り込み中に古い応答が新しい一覧を上書きしない", async ({
  page,
}) => {
  await mockAdminShell(page);
  let releaseAllResponse!: () => void;
  let signalAllRequest!: () => void;
  const allResponseGate = new Promise<void>((resolve) => {
    releaseAllResponse = resolve;
  });
  const allRequestStarted = new Promise<void>((resolve) => {
    signalAllRequest = resolve;
  });
  await page.route("**/api/admin/notifications**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("unreadOnly") === "true") {
      await route.fulfill({
        json: {
          notifications: [
            {
              id: "comment-unread123",
              kind: "comment",
              title: "未読フィルターの通知",
              detail: "新しい条件の応答です。",
              href: "/admin/editor/",
              read: false,
            },
          ],
          unreadNotificationsCount: 1,
          totalNotifications: 1,
          nextOffset: null,
        },
      });
      return;
    }
    signalAllRequest();
    await allResponseGate;
    await route.fulfill({
      json: {
        notifications: [
          {
            id: "comment-oldread123",
            kind: "comment",
            title: "古い条件の通知",
            detail: "遅れて到着した応答です。",
            href: "/admin/editor/",
            read: true,
          },
        ],
        unreadNotificationsCount: 0,
        totalNotifications: 1,
        nextOffset: null,
      },
    });
  });

  await page.goto("admin/notifications/");
  await allRequestStarted;
  await page.getByRole("button", { name: "未読", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "未読フィルターの通知" }),
  ).toBeVisible();
  releaseAllResponse();
  await expect(page.getByRole("link", { name: "古い条件の通知" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "未読フィルターの通知" }),
  ).toBeVisible();
});

test("通知の絞り込み後に古いJSON読み取りが失敗してもエラーを表示しない", async ({
  page,
}) => {
  await mockAdminShell(page);
  let releaseAllResponse!: () => void;
  const allResponseGate = new Promise<void>((resolve) => {
    releaseAllResponse = resolve;
  });
  let signalAllRequest!: () => void;
  const allRequestStarted = new Promise<void>((resolve) => {
    signalAllRequest = resolve;
  });
  let signalAllResponse!: () => void;
  const allResponseFinished = new Promise<void>((resolve) => {
    signalAllResponse = resolve;
  });

  await page.route("**/api/admin/notifications**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("unreadOnly") === "true") {
      await route.fulfill({
        json: {
          notifications: [
            {
              id: "comment-current123",
              kind: "comment",
              title: "現在の未読通知",
              detail: "最新条件の結果です。",
              href: "/admin/editor/",
              read: false,
            },
          ],
          notificationsTruncated: false,
          nextCursor: null,
        },
      });
      return;
    }

    signalAllRequest();
    await allResponseGate;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "{malformed",
    });
    signalAllResponse();
  });

  await page.goto("admin/notifications/");
  await allRequestStarted;
  try {
    await page.getByRole("button", { name: "未読", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "現在の未読通知" }),
    ).toBeVisible();
  } finally {
    releaseAllResponse();
  }

  await allResponseFinished;
  await page.waitForTimeout(25);
  await expect(page.locator("[data-notification-inbox]")).toHaveAttribute(
    "data-admin-load-state",
    "ready",
  );
  await expect(
    page.locator('[data-admin-load-error-scope="notification-inbox"]'),
  ).toBeHidden();
  await expect(
    page.getByRole("link", { name: "現在の未読通知" }),
  ).toBeVisible();
});

test("未取得の通知がある場合は未読件数の集計範囲を明示する", async ({
  page,
}) => {
  await mockAdminShell(page);
  await page.route("**/api/admin/notifications**", (route) =>
    route.fulfill({
      json: {
        notifications: Array.from({ length: 50 }, (_, index) => ({
          id: "comment-read-" + String(index).padStart(8, "0"),
          kind: "comment",
          title: "既読通知" + (index + 1),
          detail: "取得済みの既読通知です。",
          href: "/admin/editor/",
          read: true,
        })),
        notificationsTruncated: true,
        nextCursor: "unfetched-notifications",
      },
    }),
  );

  await page.goto("admin/notifications/");

  const summary = page.locator(".notification-summary");
  await expect(page.locator("[data-unread-count]")).toHaveText("0");
  await expect(summary).toContainText("取得済み50件中");
  await expect(summary).toContainText("続きは未確認");
  await expect(
    page.getByRole("button", { name: "さらに読み込む" }),
  ).toBeVisible();
});

test("ポータルの読み込みエラーから再試行できる", async ({ page }) => {
  await mockAdminShell(page, { portalFailureOnce: true });

  await page.goto("admin/portal/");
  const error = page.locator("[data-portal-error]");
  await expect(error).toBeVisible();
  await expect(error).toContainText("一時的に読み込めません。");

  await error.getByRole("button", { name: "再試行" }).click();
  await expect(error).toBeHidden();
  await expect(page.locator('[data-summary-value="approvals"]')).toHaveText(
    "0",
  );
});

test("参加中のプロジェクトを運営と参加者に分けて表示する", async ({ page }) => {
  await mockAdminShell(page, {
    projects: [
      {
        id: "atlas",
        slug: "atlas",
        name: "学習サイト「アトラス」運営",
        description: "学習サイトの編集と運営",
        role: "manager",
      },
      {
        id: "secretariat",
        slug: "secretariat",
        name: "Atlasez運営事務局",
        role: "member",
      },
      {
        id: "seminar-platform",
        slug: "seminar-platform",
        name: "ゼミプラットフォーム",
        role: "member",
      },
    ],
  });
  await page.goto("admin/portal/");

  const managed = page.locator('[data-project-group="managed"]');
  const member = page.locator('[data-project-group="member"]');
  await expect(managed.getByRole("link")).toHaveCount(1);
  await expect(managed).toContainText("学習サイト「アトラス」運営");
  await expect(member.getByRole("link")).toHaveCount(2);
  await expect(member).toContainText("Atlasez運営事務局");
  await expect(member).toContainText("ゼミプラットフォーム");
  await expect(managed).not.toContainText("Atlasez運営事務局");
  await expect(member).not.toContainText("学習サイト「アトラス」運営");
  await expect(page.locator('[data-admin-project-link="manage"]')).toBeHidden();
});

test("参加中のプロジェクトカードは取得後もレイアウトを維持する", async ({
  page,
}) => {
  await mockAdminShell(page, {
    projects: [
      {
        id: "atlas",
        slug: "atlas",
        name: "学習サイト「アトラス」運営",
        description: "記事編集・レビュー・公開管理",
        role: "manager",
      },
      {
        id: "secretariat",
        slug: "secretariat",
        name: "Atlasez運営事務局",
        description: "応募・メンバー・手続きの管理",
        role: "member",
      },
    ],
  });
  await page.goto("admin/portal/");

  const cards = page.locator(".project-entry-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toHaveCSS("display", "grid");
  await expect(cards.first()).toHaveCSS("padding", "16px");
  const desktopGroups = await page
    .locator(".project-group")
    .evaluateAll((groups) =>
      groups.map((group) => {
        const rect = group.getBoundingClientRect();
        return { left: rect.left, top: rect.top };
      }),
    );
  expect(desktopGroups[1].left).toBeGreaterThan(desktopGroups[0].left);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(cards).toHaveCount(2);
  const cardBox = await cards.first().boundingBox();
  const groupBox = await page
    .locator('[data-project-group="managed"]')
    .boundingBox();
  expect(cardBox).not.toBeNull();
  expect(groupBox).not.toBeNull();
  expect(cardBox!.width).toBeLessThanOrEqual(groupBox!.width);
});

test("ポータルのカードと操作要素を角ばった形に統一する", async ({ page }) => {
  await mockAdminShell(page, {
    todos: [
      {
        id: "square-corner-task",
        project_id: "atlas",
        title: "フィードバック依頼を確認",
        status: "open",
        due_at: "",
        due_timezone: "Asia/Tokyo",
      },
    ],
    calendarEvents: [
      {
        id: "square-corner-event",
        kind: "organization",
        title: "同時作業会",
        startsAt: new Date().toISOString(),
        projectName: "アトラス",
      },
    ],
  });
  await page.goto("admin/portal/");

  const roundedSurfaceSelectors = [
    ".project-entry",
    ".project-entry-card",
    ".home-section",
    ".calendar-toolbar",
    ".calendar-filter-option",
    ".calendar-filter-mark",
    ".calendar-agenda-section",
    ".calendar-agenda-item",
    ".calendar-agenda-copy em",
    ".todo-card",
    ".todo-icon",
    ".todo-kind",
    ".todo-status",
  ];
  for (const selector of roundedSurfaceSelectors) {
    const element = page.locator(selector).first();
    await expect(element, `${selector} should have square corners`).toHaveCSS(
      "border-radius",
      "0px",
    );
  }
});

test("ポータルの空表示も直角で表示する", async ({ page }) => {
  await mockAdminShell(page);
  await page.goto("admin/portal/");

  await expect(page.locator(".calendar-agenda-empty")).toHaveCSS(
    "border-radius",
    "0px",
  );
  await expect(page.locator(".todo-empty")).toHaveCSS("border-radius", "0px");
});

test("未参加のプロジェクトを応募導線付きで表示する", async ({ page }) => {
  await mockAdminShell(page, {
    projects: [
      {
        id: "atlas",
        slug: "atlas",
        name: "学習サイト「アトラス」運営",
        role: "member",
      },
    ],
    availableProjects: [
      {
        id: "thinking-cafe",
        slug: "thinking-cafe",
        name: "考えるカフェ",
        description: "対話と探究の場を運営します。",
      },
    ],
  });

  await page.goto("admin/portal/");
  const section = page.locator("[data-available-projects]");
  await expect(section).toBeVisible();
  const card = section.locator(".project-entry-card");
  await expect(card).toContainText("考えるカフェ");
  await expect(card).toContainText("参加を申し込む");
  await expect(card).toHaveAttribute("href", "/apply/?project=thinking-cafe");
});

test("メンバー用サイトの未完了タスクは参加中プロジェクトを横断して表示する", async ({
  page,
}) => {
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/admin/auth-status") {
      await route.fulfill({
        json: { email: "alice@example.com", isManager: false },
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
    if (url.pathname === "/api/admin/portal") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          projects: [
            { id: "atlas", name: "学習サイト「アトラス」運営", role: "member" },
            { id: "secretariat", name: "Atlasez運営事務局", role: "member" },
          ],
          todos: [
            {
              project_id: "atlas",
              project_name: "学習サイト「アトラス」運営",
              title: "数学記事の確認",
              status: "open",
            },
            {
              project_id: "secretariat",
              project_name: "Atlasez運営事務局",
              title: "応募管理の確認",
              status: "doing",
            },
          ],
          calendar: { events: [] },
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, json: { error: "not found" } });
  });

  await page.goto("admin/portal/");
  await expect(page.locator("[data-todos] .todo").nth(0)).toContainText(
    "数学記事の確認",
  );
  await expect(page.locator("[data-todos] .todo").nth(1)).toContainText(
    "応募管理の確認",
  );
  await expect(page.locator("[data-todos] .todo")).toHaveCount(2);
  await expect(page.locator("[data-todos] .todo").nth(0)).toContainText(
    "学習サイト「アトラス」運営",
  );
  await expect(page.locator("[data-todos] .todo").nth(1)).toContainText(
    "Atlasez運営事務局",
  );
});

test("カレンダーの表示対象を切り替え、予定行を独立して表示する", async ({
  page,
}) => {
  const now = new Date().toISOString();
  await mockAdminShell(page, {
    calendarEvents: [
      {
        id: "event-1",
        kind: "organization",
        title: "同時作業会",
        startsAt: now,
        projectName: "アトラス運営",
      },
      {
        id: "task-1",
        kind: "personal",
        title: "記事の確認期限",
        startsAt: now,
        projectName: "アトラス学習サイト",
      },
    ],
  });

  await page.goto("admin/portal/");
  const organization = page.locator('[data-calendar-source="organization"]');
  const personal = page.locator('[data-calendar-source="personal"]');
  const agenda = page.locator("[data-calendar-agenda]");

  await expect(organization).toBeChecked();
  await expect(personal).not.toBeChecked();
  await expect(agenda).toContainText("同時作業会");
  await expect(agenda).not.toContainText("記事の確認期限");

  await personal.check();
  await expect(personal).toBeChecked();
  await expect(agenda).toContainText("記事の確認期限");
  await expect(agenda.locator(".calendar-agenda-item")).toHaveCount(2);
});

test.describe("ポータルの期限を閲覧者と締切のタイムゾーンで扱う", () => {
  test.use({ timezoneId: "America/New_York" });

  test("表示タイムゾーンを送信し、Tokyoの翌朝期限をNew Yorkの今日として扱う", async ({
    page,
  }) => {
    await page.clock.install({ time: new Date("2026-10-03T10:00:00Z") });
    const zones: string[] = [];
    await mockAdminShell(page, {
      onPortalRequest: (url) =>
        zones.push(url.searchParams.get("timezone") ?? ""),
      todos: [
        {
          id: "task-zone",
          project_id: "atlas",
          title: "時差のある期限",
          status: "open",
          due_at: "2026-10-04T08:00",
          due_timezone: "Asia/Tokyo",
        },
      ],
    });
    await page.goto("admin/portal/");
    await expect(page.locator('[data-summary-value="today"]')).toHaveText("1");
    await expect(page.locator('[data-summary-value="due-soon"]')).toHaveText(
      "0",
    );
    await expect(page.locator("[data-todos] .todo")).toContainText(
      "2026-10-04 08:00 (Asia/Tokyo)",
    );
    await expect(page.locator("[data-todos] .todo")).toHaveAttribute(
      "href",
      "/admin/task-detail/?task=task-zone",
    );
    expect(zones).toEqual(["America/New_York"]);
  });
});
