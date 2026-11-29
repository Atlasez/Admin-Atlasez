import { expect, test } from "@playwright/test";
import { mockOpenApplicationIntake } from "./support/application-intake";

test.beforeEach(async ({ page }) => {
  await mockOpenApplicationIntake(page);
});

test("応募者は応募状況からDiscord連携を一度開始できる", async ({ page }) => {
  await page.route("**/api/applicant/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "applicant@example.com",
        stage: "APPLICANT",
        basicProfileComplete: true,
        applications: [
          {
            project: "学習サイト「アトラス」",
            submittedAt: "2026-08-29T10:00:00.000Z",
            status: "accepted",
            provisioningStatus: "skipped",
            discordConnected: false,
          },
        ],
        discord: { connected: false, oauthConnected: false },
      }),
    });
  });

  await page.goto("./applicant/");
  await expect(page.locator("[data-discord-card]")).toBeVisible();
  await expect(page.locator("[data-discord-message]")).toContainText("1回実行");
  await expect(page.locator("[data-discord-link]")).toHaveAttribute(
    "href",
    "/auth/discord/start?returnTo=%2Fapplicant%2F",
  );
});

test("承認前の応募者にはDiscord連携ボタンを表示しない", async ({ page }) => {
  await page.route("**/api/applicant/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "applicant@example.com",
        stage: "APPLICANT",
        basicProfileComplete: true,
        applications: [
          {
            project: "学習サイト「アトラス」",
            submittedAt: "2026-08-29T10:00:00.000Z",
            status: "reviewing",
            provisioningStatus: "skipped",
            discordConnected: false,
          },
        ],
        discord: { connected: false, oauthConnected: false },
      }),
    });
  });

  await page.goto("./applicant/");
  await expect(page.locator("[data-discord-card]")).toBeVisible();
  await expect(page.locator("[data-discord-status]")).toHaveText("承認待ち");
  await expect(page.locator("[data-discord-message]")).toContainText(
    "承認された後",
  );
  await expect(page.locator("[data-discord-link]")).toBeHidden();
});

test("見送り後は応募結果を明示し、連絡待ちやDiscord連携を案内しない", async ({
  page,
}) => {
  await page.route("**/api/applicant/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "applicant@example.com",
        stage: "APPLICANT",
        basicProfileComplete: true,
        applications: [
          {
            project: "学習サイト「アトラス」",
            submittedAt: "2026-08-29T10:00:00.000Z",
            status: "rejected",
            provisioningStatus: "skipped",
            discordConnected: false,
          },
        ],
        discord: { connected: false, oauthConnected: false },
      }),
    });
  });

  await page.goto("./applicant/");
  await expect(page.locator("[data-application-card]")).toBeVisible();
  await expect(page.locator("[data-application-status]")).toHaveText(
    "今回は見送り",
  );
  await expect(page.locator("[data-application-list]")).toContainText(
    "今回は見送り",
  );
  await expect(page.locator("[data-application-message]")).toContainText(
    "今回の応募は見送りとなりました",
  );
  await expect(page.locator("[data-application-message]")).not.toContainText(
    "連絡をお待ちください",
  );
  await expect(page.locator("[data-discord-link]")).toBeHidden();
});

test("応募者へ保存済み状態とメール送信失敗を区別して案内する", async ({
  page,
}) => {
  let needsOperatorAttention = false;
  await page.route("**/api/applicant/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        email: "applicant@example.com",
        stage: "APPLICANT",
        basicProfileComplete: true,
        applications: [
          {
            project: "考えるカフェ",
            submittedAt: "2026-11-04T10:00:00.000Z",
            status: "new",
            applicantNotificationFailed: true,
            intakeNeedsOperatorAttention: needsOperatorAttention,
          },
        ],
        discord: { connected: false, oauthConnected: false },
      }),
    });
  });

  await page.goto("./applicant/?submission=check");
  await expect(page.locator("[data-submission-confirmation]")).toContainText(
    "保存済みの応募が見つかりました",
  );
  await expect(page.locator("[data-submission-confirmation]")).toContainText(
    "メールの送信処理に失敗",
  );
  await expect(page.locator("[data-application-status]")).toHaveText(
    "応募済み",
  );
  await expect(page.locator("[data-application-list]")).toContainText(
    "メール送信失敗",
  );
  await expect(page.locator("[data-application-message]")).toContainText(
    "重複送信は不要です",
  );

  needsOperatorAttention = true;
  await page.goto("./applicant/?submission=check");
  await expect(page.locator("[data-submission-confirmation]")).toContainText(
    "運営の確認が必要",
  );
  await expect(page.locator("[data-submission-confirmation]")).toContainText(
    "メールの送信処理に失敗",
  );
});

test("受付停止中は応募リンクを隠し、保存済み応募の状況を表示する", async ({
  page,
}) => {
  await page.route("**/api/public/application-intake-status", (route) =>
    route.fulfill({ json: { open: false } }),
  );
  await page.route("**/api/applicant/me", (route) =>
    route.fulfill({
      json: {
        email: "applicant@example.com",
        stage: "APPLICANT",
        basicProfileComplete: true,
        applications: [
          {
            project: "学習サイト「アトラス」",
            submittedAt: "2026-08-29T10:00:00.000Z",
            status: "reviewing",
          },
        ],
      },
    }),
  );

  await page.goto("./applicant/");
  await expect(page.locator("[data-start-message]")).toContainText(
    "新しい応募の受付を一時停止しています",
  );
  await expect(
    page.getByRole("link", { name: "別のプロジェクトに応募する" }),
  ).toBeHidden();
  await expect(page.locator("[data-application-status]")).toHaveText("確認中");
  await expect(page.locator("[data-application-message]")).toContainText(
    "応募を受け付けました",
  );
});
