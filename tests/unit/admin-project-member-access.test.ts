import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import worker from "../../src/admin-worker";

class Statement {
  values: SQLInputValue[] = [];
  constructor(
    readonly query: string,
    readonly db: DatabaseSync,
  ) {}
  bind(...values: unknown[]) {
    this.values = values as SQLInputValue[];
    return this;
  }
  async first<T>() {
    return (
      (this.db.prepare(this.query).get(...this.values) as T | undefined) ?? null
    );
  }
  async all<T>() {
    return { results: this.db.prepare(this.query).all(...this.values) as T[] };
  }
  async run() {
    return {
      meta: {
        changes: Number(
          this.db.prepare(this.query).run(...this.values).changes,
        ),
      },
    };
  }
}
const databases: DatabaseSync[] = [];
beforeEach(() =>
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("隔離検証の外部通信は禁止");
    }),
  ),
);
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fixture() {
  const db = new DatabaseSync(":memory:");
  databases.push(db);
  const migrations = new URL("../../migrations/", import.meta.url);
  for (const file of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  db.exec("PRAGMA foreign_keys=ON");
  const env = {
    ADMIN_AUTH_MODE: "google-oauth",
    ADMIN_PRIMARY_EMAIL: "global@atlasez.test",
    REPORTS: {
      prepare: (query: string) => new Statement(query, db),
      batch: async (statements: Statement[]) => {
        db.exec("BEGIN");
        try {
          const results = [];
          for (const statement of statements)
            results.push(
              /^\s*SELECT\b/i.test(statement.query)
                ? await statement.all()
                : await statement.run(),
            );
          db.exec("COMMIT");
          return results;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    },
    ASSETS: {
      fetch: async () =>
        new Response("isolated project page", {
          headers: { "content-type": "text/html" },
        }),
    },
  };
  const now = new Date().toISOString();
  // Production has this canonical record; migration0051 removes only an empty legacy duplicate.
  db.prepare(
    "INSERT OR IGNORE INTO atlasez_projects(id,slug,name,description,created_at) VALUES ('seminar-platform','seminar-platform','ゼミプラットフォーム','',?)",
  ).run(now);
  const member = (
    email: string,
    project = "thinking-cafe",
    role = "member",
    profile = true,
  ) => {
    db.prepare(
      "INSERT INTO atlasez_project_memberships(project_id,email,role,joined_at) VALUES (?,?,?,?)",
    ).run(project, email, role, now);
    if (profile) {
      db.prepare(
        "INSERT OR IGNORE INTO editorial_member_profiles(email,display_name,bio,updated_at) VALUES (?,?,?,?)",
      ).run(email, email.split("@")[0], "共通自己紹介", now);
      db.prepare(
        "INSERT INTO editorial_project_member_profiles(project_id,email,internal_bio,updated_at) VALUES (?,?,?,?)",
      ).run(project, email, "承認済みの自己紹介", now);
    }
  };
  const application = (id: string, project = "thinking-cafe") => {
    db.prepare(
      "INSERT INTO atlasez_member_applications(id,name,email,interests,message,status,created_at,updated_at,project_slug,desired_subjects) VALUES (?,?,?,?,?,'new',?,?,?,'mathematics')",
    ).run(
      id,
      "検証応募者",
      `${id}@atlasez.test`,
      "討論",
      "参加希望",
      now,
      now,
      project,
    );
  };
  const request = (
    path: string,
    email: string,
    method = "GET",
    body?: unknown,
    origin = "https://admin.atlasez.test",
  ) => {
    const token = `isolated-project-${email}`;
    db.prepare(
      "INSERT OR REPLACE INTO admin_auth_sessions(session_hash,email,expires_at,created_at) VALUES (?,?,?,?)",
    ).run(
      createHash("sha256").update(token).digest("hex"),
      email,
      "2099-01-01T00:00:00.000Z",
      now,
    );
    return worker.fetch(
      new Request(`https://admin.atlasez.test${path}`, {
        method,
        headers: {
          cookie: `atlasez_admin_session=${token}`,
          origin,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env as never,
    );
  };
  return { db, env, member, application, request, now };
}

it("プロジェクト責任者はAtlas権限なしで担当応募を審査・受入でき他プロジェクトは操作できない", async () => {
  const { db, member, application, request } = fixture();
  const manager = "cafe-manager@atlasez.test";
  member(manager, "thinking-cafe", "manager", false);
  const id = "11111111-1111-4111-8111-111111111111";
  application(id);
  application("22222222-2222-4222-8222-222222222222", "atlas");
  const list = await request(
    "/api/admin/applications?project=thinking-cafe",
    manager,
  );
  expect(list.status, await list.clone().text()).toBe(200);
  expect(
    (
      (await list.json()) as { applications: Array<{ id: string }> }
    ).applications.map((row) => row.id),
  ).toEqual([id]);
  expect(
    (await request("/admin/applications/?project=thinking-cafe", manager))
      .status,
  ).toBe(200);
  expect(
    (await request("/admin/manage/?project=thinking-cafe", manager)).status,
  ).toBe(200);
  expect((await request("/admin/thinking-cafe/", manager)).status).toBe(200);
  for (const path of [
    "/api/admin/applications?project=atlas",
    "/admin/applications/?project=atlas",
    "/api/admin/report-admin-permissions",
    "/api/admin/editor/documents",
    "/admin/editor/",
  ])
    expect([302, 403]).toContain((await request(path, manager)).status);
  expect(
    await (await request("/api/admin/auth-status", manager)).json(),
  ).toMatchObject({
    isManager: false,
    canAccessAdmin: false,
    canAccessScopedAdminPages: false,
    managerProjects: ["thinking-cafe"],
  });
  for (const [path, method] of [
    ["/api/admin/applications?project=thinking-cafe", "POST"],
    [`/api/admin/applications/${id}?project=thinking-cafe`, "PUT"],
    [
      `/api/admin/applications/${id}/interview-extra?project=thinking-cafe`,
      "GET",
    ],
    ["/api/admin/project-introductions?project=thinking-cafe", "PUT"],
    ["/api/admin/project-profile-extra?project=thinking-cafe", "GET"],
  ])
    expect(
      (await request(path, manager, method, method === "GET" ? undefined : {}))
        .status,
    ).toBe(403);
  const accepted = await request(
    `/api/admin/applications/${id}?project=thinking-cafe`,
    manager,
    "PATCH",
    { status: "accepted" },
  );
  expect(accepted.status, await accepted.clone().text()).toBe(200);
  expect(
    db
      .prepare(
        "SELECT project_id,role FROM atlasez_project_memberships WHERE email=?",
      )
      .all(`${id}@atlasez.test`),
  ).toEqual([{ project_id: "thinking-cafe", role: "member" }]);
  expect(
    db
      .prepare(
        "SELECT project_id FROM atlasez_project_memberships WHERE email=?",
      )
      .all(manager),
  ).toEqual([{ project_id: "thinking-cafe" }]);
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM report_admin_permissions WHERE email IN (?,?)",
      )
      .get(manager, `${id}@atlasez.test`),
  ).toEqual({ count: 0 });
  db.prepare(
    "UPDATE atlasez_project_memberships SET role='member' WHERE email=?",
  ).run(manager);
  expect(
    (await request("/api/admin/applications?project=thinking-cafe", manager))
      .status,
  ).toBe(403);
});

it("応募一覧は担当範囲のメール状態だけを返し宛先・本文を含めない", async () => {
  const { db, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const localId = "33333333-3333-4333-8333-333333333333";
  const outsideId = "44444444-4444-4444-8444-444444444444";
  member(manager, "thinking-cafe", "manager", false);
  application(localId, "thinking-cafe");
  application(outsideId, "atlas");
  const addDelivery = (id: string, applicationId: string, project: string) =>
    db
      .prepare(
        `INSERT INTO atlasez_application_email_deliveries
       (id,application_id,recipient_email,kind,subject,text_body,html_body,status,attempt_count,next_attempt_at,created_at,updated_at)
       VALUES (?,?,?,'applicant_confirmation','PRIVATE_SUBJECT','PRIVATE_BODY','PRIVATE_HTML',?,5,?,?,?)`,
      )
      .run(
        id,
        applicationId,
        `${project}-private-recipient@atlasez.test`,
        project === "thinking-cafe" ? "failed" : "sent",
        now,
        now,
        now,
      );
  addDelivery("delivery-local", localId, "thinking-cafe");
  addDelivery("delivery-outside", outsideId, "atlas");
  db.prepare(
    "UPDATE atlasez_application_email_deliveries SET last_error='provider_idempotency_window_expired' WHERE id='delivery-local'",
  ).run();

  const response = await request(
    "/api/admin/applications?project=thinking-cafe",
    manager,
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const body = (await response.json()) as {
    applications: Array<{
      id: string;
      email_deliveries: Array<{
        kind: string;
        total: number;
        failed: number;
        attemptCount: number;
        lastError: string | null;
      }>;
    }>;
  };
  expect(body.applications).toHaveLength(1);
  expect(body.applications[0]).toMatchObject({
    id: localId,
    email_deliveries: [
      {
        kind: "applicant_confirmation",
        total: 1,
        failed: 1,
        attemptCount: 5,
        lastError: "provider_idempotency_window_expired",
      },
    ],
  });
  const serialized = JSON.stringify(body);
  expect(serialized).not.toContain("delivery-outside");
  expect(serialized).not.toContain("PRIVATE_SUBJECT");
  expect(serialized).not.toContain("PRIVATE_BODY");
  expect(serialized).not.toContain("PRIVATE_HTML");
  expect(serialized).not.toContain("private-recipient");
});

it("受入済み応募の操作キー再送でもAtlas休止を迂回できない", async () => {
  const { db, application, request, now } = fixture();
  const id = "cccccccc-1111-4111-8111-111111111111";
  application(id, "atlas");
  db.prepare(
    "UPDATE atlasez_member_applications SET status='reviewing' WHERE id=?",
  ).run(id);
  const payload = {
    status: "accepted",
    expectedStatus: "reviewing",
    idempotencyKey: "accepted-before-pause",
  };
  const accepted = await request(
    `/api/admin/applications/${id}?project=atlas`,
    "global@atlasez.test",
    "PATCH",
    payload,
  );
  expect(accepted.status, await accepted.clone().text()).toBe(200);
  db.prepare(
    "INSERT INTO atlasez_project_member_lifecycle(project_id,email,state,role_snapshot,last_request_id,updated_at) VALUES ('atlas',?,'paused','member','isolated',?)",
  ).run(`${id}@atlasez.test`, now);
  const replay = await request(
    `/api/admin/applications/${id}?project=atlas`,
    "global@atlasez.test",
    "PATCH",
    payload,
  );
  expect(replay.status, await replay.clone().text()).toBe(409);
  const workflowReplay = await request(
    "/api/admin/workflow/transition",
    "global@atlasez.test",
    "POST",
    {
      entityType: "application",
      entityId: id,
      fromState: "reviewing",
      toState: "accepted",
      idempotencyKey: payload.idempotencyKey,
    },
  );
  expect(workflowReplay.status, await workflowReplay.clone().text()).toBe(409);
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM workflow_transition_events WHERE entity_id=?",
      )
      .get(id),
  ).toEqual({ count: 1 });
});

it("Discord同期例外のログに応募ID・宛先・provider例外を残さない", async () => {
  const { db, env, application, request } = fixture();
  const manager = "global@atlasez.test";
  const id = "33333333-3333-4333-8333-333333333333";
  const email = `${id}@atlasez.test`;
  application(id, "atlas");
  db.prepare(
    "UPDATE atlasez_member_applications SET status='accepted' WHERE id=?",
  ).run(id);
  db.prepare(
    "INSERT INTO atlasez_member_discord_accounts(email,discord_user_id,updated_at) VALUES (?,?,?)",
  ).run(email, "isolated-discord-user", new Date().toISOString());
  Object.assign(env, {
    DISCORD_BOT_TOKEN: "isolated-bot-token",
    DISCORD_GUILD_ID: "isolated-guild-id",
  });
  const providerError = new Error(
    "provider response includes private token data",
  );
  vi.mocked(fetch)
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ name: "Isolated guild" }), { status: 200 }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ roles: [] }), { status: 200 }),
    )
    .mockResolvedValueOnce(new Response("[]", { status: 200 }));
  const originalPrepare = env.REPORTS.prepare;
  env.REPORTS.prepare = (query: string) => {
    if (
      query.includes(
        "SELECT discord_role_id FROM atlasez_discord_role_mappings",
      )
    )
      throw providerError;
    return originalPrepare(query);
  };
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

  const response = await request(
    `/api/admin/applications/${id}/discord-retry?project=atlas`,
    manager,
    "POST",
    {},
  );

  expect(response.status).toBe(502);
  const logged = JSON.stringify(errorLog.mock.calls);
  expect(logged).not.toContain(id);
  expect(logged).not.toContain(email);
  expect(logged).not.toContain("private token data");
  expect(logged).toContain("application Discord provisioning failed");
});

it("本人の自己紹介申請と担当責任者の承認はプロジェクト境界と送信元を守る", async () => {
  const { db, member, request } = fixture();
  const email = "cafe-member@atlasez.test",
    manager = "cafe-manager@atlasez.test";
  member(email);
  member(manager, "thinking-cafe", "manager");
  member("outside@atlasez.test", "secretariat", "manager");
  expect(
    (await request("/admin/workspace/?project=thinking-cafe", email)).status,
  ).toBe(200);
  expect((await request("/admin/workspace/?project=atlas", email)).status).toBe(
    403,
  );
  const mine = await request(
    "/api/admin/project-profile?project=thinking-cafe",
    email,
  );
  expect(mine.status).toBe(200);
  expect(await mine.json()).toMatchObject({
    email,
    canEditArticles: false,
    canReview: false,
    project: { id: "thinking-cafe", role: "member" },
  });
  const payload = {
    projectId: "thinking-cafe",
    internalBio: "新しい本人自己紹介",
    email: manager,
  };
  expect(
    (
      await request(
        "/api/admin/project-profile",
        email,
        "PUT",
        payload,
        "https://outside.example",
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await request("/api/admin/project-profile", email, "PUT", {
        ...payload,
        projectId: "atlas",
      })
    ).status,
  ).toBe(403);
  const saved = await request(
    "/api/admin/project-profile",
    email,
    "PUT",
    payload,
  );
  expect(saved.status, await saved.clone().text()).toBe(200);
  const { requestId } = (await saved.json()) as { requestId: string };
  expect(
    db
      .prepare(
        "SELECT email,project_id,status FROM editorial_project_profile_change_requests WHERE id=?",
      )
      .get(requestId),
  ).toEqual({ email, project_id: "thinking-cafe", status: "pending" });
  expect(
    (
      await request(
        "/api/admin/project-profile-change-requests?project=thinking-cafe",
        email,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await request(
        "/admin/project-profile-requests/?project=thinking-cafe",
        manager,
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await request(
        `/api/admin/project-profile-change-requests/${requestId}`,
        "outside@atlasez.test",
        "PATCH",
        { action: "approve" },
      )
    ).status,
  ).toBe(403);
  const review = await request(
    `/api/admin/project-profile-change-requests/${requestId}`,
    manager,
    "PATCH",
    { action: "approve", idempotencyKey: "project-profile-approval" },
  );
  expect(review.status, await review.clone().text()).toBe(200);
  expect(
    db
      .prepare(
        "SELECT internal_bio FROM editorial_project_member_profiles WHERE email=? AND project_id='thinking-cafe'",
      )
      .get(email),
  ).toEqual({ internal_bio: "新しい本人自己紹介" });
  expect(
    (
      await request(
        `/api/admin/project-profile-change-requests/${requestId}`,
        manager,
        "PATCH",
        { action: "approve", idempotencyKey: "project-profile-approval" },
      )
    ).status,
  ).toBe(200);
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM workflow_transition_events WHERE entity_id=?",
      )
      .get(requestId),
  ).toEqual({ count: 1 });
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM atlasez_application_email_deliveries",
      )
      .get(),
  ).toEqual({ count: 0 });
});

it("紹介一覧は所属先だけを表示し通常メンバーにメールや応募個人情報を返さない", async () => {
  const { db, member, request } = fixture();
  member("member@atlasez.test");
  member("peer@atlasez.test");
  member("secret@atlasez.test", "secretariat");
  const response = await request(
    "/api/admin/project-introductions?project=thinking-cafe",
    "member@atlasez.test",
  );
  expect(response.status).toBe(200);
  const data = (await response.json()) as {
    entries: Array<Record<string, unknown>>;
  };
  expect(data.entries).toHaveLength(2);
  expect(
    data.entries.every(
      (entry) => !("email" in entry) && !("birth_date" in entry),
    ),
  ).toBe(true);
  expect(JSON.stringify(data)).not.toContain("secret@atlasez.test");
  const firstPage = (await (
    await request(
      "/api/admin/project-introductions?project=thinking-cafe&limit=1",
      "member@atlasez.test",
    )
  ).json()) as {
    entries: Array<Record<string, unknown>>;
    pagination: { nextCursor: string };
  };
  expect(firstPage.pagination.nextCursor).toMatch(/\|\d+$/);
  expect(decodeURIComponent(firstPage.pagination.nextCursor)).not.toContain(
    "@",
  );
  const secondPage = (await (
    await request(
      `/api/admin/project-introductions?project=thinking-cafe&limit=1&cursor=${encodeURIComponent(firstPage.pagination.nextCursor)}`,
      "member@atlasez.test",
    )
  ).json()) as { entries: Array<Record<string, unknown>> };
  expect(secondPage.entries).toHaveLength(1);
  expect(secondPage.entries[0].display_name).not.toBe(
    firstPage.entries[0].display_name,
  );
  expect(
    (
      await request(
        "/admin/introductions/?project=thinking-cafe",
        "member@atlasez.test",
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await request(
        "/api/admin/project-introductions?project=secretariat",
        "member@atlasez.test",
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await request(
        "/api/admin/project-profile",
        "member@atlasez.test",
        "POST",
        {},
      )
    ).status,
  ).toBe(403);
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

it("プロジェクトトップはURLの所属を検証し通常メンバーのタスク・カレンダーを所属先だけに絞る", async () => {
  const { db, member, request, now } = fixture();
  const email = "member@atlasez.test";
  const homes = [
    ["atlas", "/admin/atlas/"],
    ["secretariat", "/admin/secretariat/"],
    ["seminar-platform", "/admin/semi-platform/"],
    ["student-council-exchange", "/admin/student-council/"],
    ["thinking-cafe", "/admin/thinking-cafe/"],
  ];
  member(email);
  for (const [project, path] of homes) {
    expect((await request(`${path}?project=thinking-cafe`, email)).status).toBe(
      project === "thinking-cafe" ? 200 : 403,
    );
    if (project !== "thinking-cafe") member(email, project);
    expect((await request(path, email)).status).toBe(200);
  }
  for (const project of ["atlas", "thinking-cafe"])
    db.prepare(
      "INSERT INTO editorial_events(id,project_id,subject,title,details,starts_at,ends_at,created_by,created_at) VALUES (?,?, '',?,'','2026-10-06T04:00:00Z','2026-10-06T05:00:00Z',?,?)",
    ).run(crypto.randomUUID(), project, `${project}予定`, email, now);
  const calendar = await request(
    "/api/admin/member-calendar?project=thinking-cafe",
    email,
  );
  expect(calendar.status, await calendar.clone().text()).toBe(200);
  expect(await calendar.json()).toMatchObject({
    events: [{ title: "thinking-cafe予定" }],
  });
  expect(
    (await request("/admin/member-tasks/?project=thinking-cafe", email)).status,
  ).toBe(200);
  expect(
    (await request("/admin/member-calendar/?project=thinking-cafe", email))
      .status,
  ).toBe(200);
  db.prepare(
    "DELETE FROM atlasez_project_memberships WHERE project_id='thinking-cafe' AND email=?",
  ).run(email);
  expect(
    (await request("/admin/thinking-cafe/?project=atlas", email)).status,
  ).toBe(403);
  expect(
    (await request("/api/admin/member-calendar?project=thinking-cafe", email))
      .status,
  ).toBe(403);
  expect(
    (await request("/api/admin/project-profile?project=thinking-cafe", email))
      .status,
  ).toBe(403);
});

it("Atlasのアーカイブ・休止・退会は応募の再受入と再送を止め他プロジェクトの受入は妨げない", async () => {
  const { db, application, request, now } = fixture();
  const manager = "global@atlasez.test";
  for (const [index, state] of ["archived", "paused", "withdrawn"].entries()) {
    const id = `0000000${index}-1111-4111-8111-111111111111`;
    application(id, "atlas");
    const targetEmail = `${id}@atlasez.test`;
    if (state === "archived")
      db.prepare(
        "INSERT INTO admin_member_lifecycle(email,status,created_at,updated_at) VALUES (?,'archived',?,?)",
      ).run(targetEmail, now, now);
    else
      db.prepare(
        "INSERT INTO atlasez_project_member_lifecycle(project_id,email,state,role_snapshot,last_request_id,updated_at) VALUES ('atlas',?,?,'member','isolated',?)",
      ).run(targetEmail, state, now);
    const accepted = await request(
      `/api/admin/applications/${id}?project=atlas`,
      manager,
      "PATCH",
      { status: "accepted", idempotencyKey: `inactive-${index}` },
    );
    expect(accepted.status, await accepted.clone().text()).toBe(409);
    expect(await accepted.json()).toMatchObject({ code: "MEMBER_INACTIVE" });
    db.prepare(
      "UPDATE atlasez_member_applications SET status='reviewing' WHERE id=?",
    ).run(id);
    const workflow = await request(
      "/api/admin/workflow/transition",
      manager,
      "POST",
      {
        entityType: "application",
        entityId: id,
        fromState: "reviewing",
        toState: "accepted",
        idempotencyKey: `workflow-inactive-${index}`,
      },
    );
    expect(workflow.status, await workflow.clone().text()).toBe(409);
    db.prepare(
      "UPDATE atlasez_member_applications SET status='accepted' WHERE id=?",
    ).run(id);
    expect(
      (
        await request(
          `/api/admin/applications/${id}/discord-retry?project=atlas`,
          manager,
          "POST",
          {},
        )
      ).status,
    ).toBe(409);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM report_admin_permissions WHERE email=?",
        )
        .get(targetEmail),
    ).toEqual({ count: 0 });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM atlasez_project_memberships WHERE email=?",
        )
        .get(targetEmail),
    ).toEqual({ count: 0 });
    const cafeId = `1000000${index}-1111-4111-8111-111111111111`;
    application(cafeId);
    db.prepare("UPDATE atlasez_member_applications SET email=? WHERE id=?").run(
      targetEmail,
      cafeId,
    );
    const other = await request(
      `/api/admin/applications/${cafeId}?project=thinking-cafe`,
      manager,
      "PATCH",
      { status: "accepted" },
    );
    expect(other.status, await other.clone().text()).toBe(200);
    expect(
      db
        .prepare(
          "SELECT project_id FROM atlasez_project_memberships WHERE email=?",
        )
        .all(targetEmail),
    ).toEqual([{ project_id: "thinking-cafe" }]);
  }
  expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
});

it("事務局責任者はAtlas所属を作らず本人情報・Atlas自己紹介を審査できる", async () => {
  const { db, member, request } = fixture();
  const reviewer = "secretariat-manager@atlasez.test",
    atlasMember = "atlas-member@atlasez.test";
  member(reviewer, "secretariat", "manager");
  member(atlasMember, "atlas");
  expect((await request("/admin/profile-requests/", reviewer)).status).toBe(
    200,
  );
  expect(
    (await request("/api/admin/profile-change-requests", reviewer)).status,
  ).toBe(200);
  const submitted = await request(
    "/api/admin/project-profile",
    atlasMember,
    "PUT",
    { projectId: "atlas", internalBio: "事務局で確認する自己紹介" },
  );
  expect(submitted.status).toBe(200);
  const { requestId } = (await submitted.json()) as { requestId: string };
  const listed = await request(
    "/api/admin/project-profile-change-requests?project=atlas",
    reviewer,
  );
  expect(listed.status, await listed.clone().text()).toBe(200);
  const approved = await request(
    `/api/admin/project-profile-change-requests/${requestId}`,
    reviewer,
    "PATCH",
    { action: "approve" },
  );
  expect(approved.status, await approved.clone().text()).toBe(200);
  expect((await request("/api/admin/editor/documents", reviewer)).status).toBe(
    403,
  );
  expect(
    db
      .prepare(
        "SELECT project_id FROM atlasez_project_memberships WHERE email=?",
      )
      .all(reviewer),
  ).toEqual([{ project_id: "secretariat" }]);
});

it("Atlasだけの責任者にも対象自己紹介の承認導線とAPIを許可する", async () => {
  const { member, request } = fixture();
  const manager = "atlas-manager@atlasez.test";
  member(manager, "atlas", "manager");
  expect(
    await (
      await request("/api/admin/project-profile?project=atlas", manager)
    ).json(),
  ).toMatchObject({ canReview: true, canEditArticles: false });
  expect(
    (await request("/admin/project-profile-requests/?project=atlas", manager))
      .status,
  ).toBe(200);
  expect(
    (
      await request(
        "/api/admin/project-profile-change-requests?project=atlas",
        manager,
      )
    ).status,
  ).toBe(200);
  expect(
    (await request("/api/admin/profile-change-requests", manager)).status,
  ).toBe(403);
});

it("一般メンバーのauth-statusは管理者向けmanagerProjectsを公開しない", async () => {
  const { member, request } = fixture();
  const email = "ordinary-member@atlasez.test";
  member(email, "thinking-cafe", "member");

  const response = await request("/api/admin/auth-status", email);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toMatchObject({
    isManager: false,
    canAccessAdmin: false,
    managerProjects: [],
  });

  const globalAdminResponse = await request(
    "/api/admin/auth-status",
    "global@atlasez.test",
  );
  expect(
    globalAdminResponse.status,
    await globalAdminResponse.clone().text(),
  ).toBe(200);
  expect(await globalAdminResponse.json()).toMatchObject({
    isManager: true,
    managerProjects: expect.arrayContaining(["thinking-cafe"]),
  });
});

it("auth-status hides paused manager projects while preserving another active membership", async () => {
  const { db, member, request, now } = fixture();
  const manager = "multi-project-manager@atlasez.test";
  member(manager, "thinking-cafe", "manager");
  member(manager, "secretariat", "manager");
  db.prepare(
    `INSERT INTO atlasez_project_member_lifecycle
       (project_id,email,state,role_snapshot,last_request_id,updated_at)
     VALUES ('thinking-cafe',?,'paused','manager','lifecycle-fixture',?)`,
  ).run(manager, now);

  const response = await request("/api/admin/auth-status", manager);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toMatchObject({
    isManager: false,
    canAccessAdmin: false,
    managerProjects: ["secretariat"],
  });
  expect(
    (await request("/api/admin/member-calendar?project=thinking-cafe", manager))
      .status,
  ).toBe(403);
  expect(
    (await request("/api/admin/member-calendar?project=secretariat", manager))
      .status,
  ).toBe(200);
});

it("same interview-notification retry is idempotent but a changed schedule is queued", async () => {
  const { db, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "eeeeeeee-1111-4111-8111-111111111111";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interviews
       (id,application_id,scheduled_at,timezone,mode,zoom_url,location,status,created_by,created_at,updated_by,updated_at)
     VALUES ('interview-fixture',?,'2026-11-10T10:00:00.000Z','Asia/Tokyo','in_person','',?,'scheduled',?,?,?,?)`,
  ).run(id, "会議室A", manager, now, manager, now);
  const path = `/api/admin/applications/${id}/interview/notify?project=thinking-cafe`;

  const first = await request(path, manager, "POST", {});
  expect(first.status, await first.clone().text()).toBe(200);
  expect(await first.json()).toMatchObject({ notificationQueued: true });
  const firstDeliveryId = (
    db
      .prepare(
        "SELECT id FROM atlasez_application_email_deliveries WHERE application_id=? AND kind='applicant_interview_invitation'",
      )
      .get(id) as { id: string }
  ).id;
  db.prepare(
    `UPDATE atlasez_application_email_deliveries
        SET status='sent',sent_at=?,updated_at=?
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
  ).run(now, now, id);

  const duplicate = await request(path, manager, "POST", {});
  expect(duplicate.status, await duplicate.clone().text()).toBe(200);
  expect(await duplicate.json()).toMatchObject({
    notificationQueued: false,
    alreadyQueued: true,
    deliveryStatus: "sent",
  });
  expect(
    db
      .prepare(
        `SELECT status,sent_at,text_body FROM atlasez_application_email_deliveries
        WHERE application_id=? AND kind='applicant_interview_invitation'`,
      )
      .get(id),
  ).toMatchObject({ status: "sent", sent_at: now });
  expect(
    db
      .prepare(
        "SELECT notification_count FROM atlasez_application_interviews WHERE application_id=?",
      )
      .get(id),
  ).toEqual({ notification_count: 1 });
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM atlasez_application_interview_history WHERE application_id=? AND event_type='notification_queued'",
      )
      .get(id),
  ).toEqual({ count: 1 });

  const explicitResendKey = "123e4567-e89b-42d3-a456-426614174000";
  const explicitResend = await request(path, manager, "POST", {
    idempotencyKey: explicitResendKey,
  });
  expect(explicitResend.status, await explicitResend.clone().text()).toBe(200);
  expect(await explicitResend.json()).toMatchObject({
    notificationQueued: false,
    alreadyQueued: true,
    deliveryStatus: "sent",
  });
  expect(
    db
      .prepare(
        "SELECT notification_count FROM atlasez_application_interviews WHERE application_id=?",
      )
      .get(id),
  ).toEqual({ notification_count: 1 });
  expect(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM atlasez_application_interview_history WHERE application_id=? AND event_type='notification_queued'",
      )
      .get(id),
  ).toEqual({ count: 1 });

  db.prepare(
    `UPDATE atlasez_application_interviews
        SET scheduled_at='2026-11-11T10:00:00.000Z',location='会議室B',updated_at=?
      WHERE application_id=?`,
  ).run(new Date(Date.parse(now) + 1_000).toISOString(), id);
  const rescheduled = await request(path, manager, "POST", {
    idempotencyKey: explicitResendKey,
  });
  expect(rescheduled.status, await rescheduled.clone().text()).toBe(200);
  expect(await rescheduled.json()).toMatchObject({ notificationQueued: true });
  const delivery = db
    .prepare(
      `SELECT id,status,sent_at,text_body FROM atlasez_application_email_deliveries
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
    )
    .get(id) as {
    id: string;
    status: string;
    sent_at: string | null;
    text_body: string;
  };
  expect(delivery.status).toBe("pending");
  expect(delivery.sent_at).toBeNull();
  expect(delivery.text_body).toContain("会議室B");
  expect(delivery.id).not.toBe(firstDeliveryId);
  expect(
    db
      .prepare(
        "SELECT notification_count FROM atlasez_application_interviews WHERE application_id=?",
      )
      .get(id),
  ).toEqual({ notification_count: 2 });

  db.prepare(
    `UPDATE atlasez_application_email_deliveries
        SET status='sent',sent_at=?,updated_at=?
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
  ).run(now, now, id);
  db.prepare(
    `UPDATE atlasez_application_interviews
        SET scheduled_at='2026-11-10T10:00:00.000Z',location='会議室A',updated_at=?
      WHERE application_id=?`,
  ).run(new Date(Date.parse(now) + 2_000).toISOString(), id);
  const restoredSchedule = await request(path, manager, "POST", {});
  expect(restoredSchedule.status, await restoredSchedule.clone().text()).toBe(
    200,
  );
  expect(await restoredSchedule.json()).toMatchObject({
    notificationQueued: true,
  });
  const restoredDelivery = db
    .prepare(
      `SELECT id,status,sent_at,text_body FROM atlasez_application_email_deliveries
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
    )
    .get(id) as {
    id: string;
    status: string;
    sent_at: string | null;
    text_body: string;
  };
  expect(restoredDelivery.id).not.toBe(firstDeliveryId);
  expect(restoredDelivery.id).not.toBe(delivery.id);
  expect(restoredDelivery.status).toBe("pending");
  expect(restoredDelivery.sent_at).toBeNull();
  expect(restoredDelivery.text_body).toContain("会議室A");
  expect(
    db
      .prepare(
        "SELECT notification_count FROM atlasez_application_interviews WHERE application_id=?",
      )
      .get(id),
  ).toEqual({ notification_count: 3 });
});

it("does not replace an in-flight interview email when the schedule changes", async () => {
  const { db, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "ffffffff-1111-4111-8111-111111111111";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interviews
       (id,application_id,scheduled_at,timezone,mode,zoom_url,location,status,created_by,created_at,updated_by,updated_at)
     VALUES ('interview-sending',?,'2026-11-10T10:00:00.000Z','Asia/Tokyo','in_person','',?,'scheduled',?,?,?,?)`,
  ).run(id, "会議室A", manager, now, manager, now);
  const path = `/api/admin/applications/${id}/interview/notify?project=thinking-cafe`;
  expect((await request(path, manager, "POST", {})).status).toBe(200);
  db.prepare(
    `UPDATE atlasez_application_email_deliveries SET status='sending',claim_token='fixture-claim'
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
  ).run(id);
  db.prepare(
    `UPDATE atlasez_application_interviews SET location='会議室B' WHERE application_id=?`,
  ).run(id);

  const response = await request(path, manager, "POST", {
    idempotencyKey: "123e4567-e89b-42d3-a456-426614174001",
  });
  expect(response.status, await response.clone().text()).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "INTERVIEW_NOTIFICATION_IN_FLIGHT",
  });
  expect(
    db
      .prepare(
        `SELECT status,text_body FROM atlasez_application_email_deliveries
        WHERE application_id=? AND kind='applicant_interview_invitation'`,
      )
      .get(id),
  ).toMatchObject({ status: "sending" });
  expect(
    db
      .prepare(
        "SELECT notification_count FROM atlasez_application_interviews WHERE application_id=?",
      )
      .get(id),
  ).toEqual({ notification_count: 1 });
});

it("does not treat a queued email for a stale interview schedule as current", async () => {
  const { db, env, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "aaaaaaaa-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interviews
       (id,application_id,scheduled_at,timezone,mode,zoom_url,location,status,created_by,created_at,updated_by,updated_at)
     VALUES ('interview-stale-schedule',?,'2026-11-10T10:00:00.000Z','Asia/Tokyo','in_person','',?,'scheduled',?,?,?,?)`,
  ).run(id, "会議室A", manager, now, manager, now);
  const path = `/api/admin/applications/${id}/interview/notify?project=thinking-cafe`;
  expect((await request(path, manager, "POST", {})).status).toBe(200);
  db.prepare(
    `UPDATE atlasez_application_email_deliveries
        SET status='sent',sent_at=?,updated_at=?
      WHERE application_id=? AND kind='applicant_interview_invitation'`,
  ).run(now, now, id);

  const originalBatch = env.REPORTS.batch;
  let changedSchedule = false;
  env.REPORTS.batch = async (statements) => {
    if (
      !changedSchedule &&
      statements.length === 3 &&
      statements[0]?.query.includes("atlasez_application_email_deliveries")
    ) {
      changedSchedule = true;
      db.prepare(
        `UPDATE atlasez_application_interviews
            SET scheduled_at='2026-11-11T10:00:00.000Z',location='会議室B'
          WHERE application_id=?`,
      ).run(id);
    }
    return originalBatch(statements);
  };

  const response = await request(path, manager, "POST", {});
  expect(changedSchedule).toBe(true);
  expect(response.status, await response.clone().text()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "STALE_INTERVIEW" });
  expect(
    db
      .prepare(
        `SELECT status,text_body FROM atlasez_application_email_deliveries
          WHERE application_id=? AND kind='applicant_interview_invitation'`,
      )
      .get(id),
  ).toMatchObject({ status: "sent" });
});

it("does not overwrite a concurrent interview update or record false history", async () => {
  const { db, env, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "bbbbbbbb-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interviews
       (id,application_id,scheduled_at,timezone,mode,zoom_url,location,status,created_by,created_at,updated_by,updated_at)
     VALUES ('interview-concurrent-save',?,'2026-11-10T10:00:00.000Z','Asia/Tokyo','in_person','',?,'scheduled',?,?,?,?)`,
  ).run(id, "元の会場", manager, now, manager, now);

  const originalBatch = env.REPORTS.batch;
  let concurrentUpdate = false;
  env.REPORTS.batch = async (statements) => {
    if (
      !concurrentUpdate &&
      statements.length === 2 &&
      statements[0]?.query.includes("UPDATE atlasez_application_interviews")
    ) {
      concurrentUpdate = true;
      db.prepare(
        `UPDATE atlasez_application_interviews
            SET scheduled_at='2026-11-11T10:00:00.000Z',location='先に保存された会場',updated_at=?
          WHERE application_id=?`,
      ).run(new Date(Date.parse(now) + 5_000).toISOString(), id);
    }
    return originalBatch(statements);
  };

  const response = await request(
    `/api/admin/applications/${id}/interview?project=thinking-cafe`,
    manager,
    "PUT",
    {
      scheduledAt: "2026-11-12T10:00:00.000Z",
      timezone: "Asia/Tokyo",
      mode: "in_person",
      location: "古い入力の会場",
    },
  );
  expect(concurrentUpdate).toBe(true);
  expect(response.status, await response.clone().text()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "INTERVIEW_CHANGED" });
  expect(
    db
      .prepare(
        `SELECT scheduled_at,location FROM atlasez_application_interviews
          WHERE application_id=?`,
      )
      .get(id),
  ).toEqual({
    scheduled_at: "2026-11-11T10:00:00.000Z",
    location: "先に保存された会場",
  });
  expect(
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM atlasez_application_interview_history
          WHERE application_id=? AND event_type='schedule_updated'`,
      )
      .get(id),
  ).toEqual({ count: 0 });
});

it("reports committed interview data when its audit-history insert is ignored", async () => {
  const { db, member, application, request } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "cccccccc-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.exec(
    `CREATE TRIGGER ignore_interview_history
       BEFORE INSERT ON atlasez_application_interview_history
       BEGIN SELECT RAISE(IGNORE); END;`,
  );

  const response = await request(
    `/api/admin/applications/${id}/interview?project=thinking-cafe`,
    manager,
    "PUT",
    {
      scheduledAt: "2026-11-15T10:00:00.000Z",
      timezone: "Asia/Tokyo",
      mode: "in_person",
      location: "検証会場",
    },
  );
  expect(response.status, await response.clone().text()).toBe(503);
  expect(await response.json()).toMatchObject({
    code: "INTERVIEW_HISTORY_UNCONFIRMED",
    interviewSaved: true,
  });
  expect(
    db
      .prepare(
        `SELECT scheduled_at,location FROM atlasez_application_interviews
          WHERE application_id=?`,
      )
      .get(id),
  ).toEqual({
    scheduled_at: "2026-11-15T10:00:00.000Z",
    location: "検証会場",
  });
  expect(
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM atlasez_application_interview_history
          WHERE application_id=?`,
      )
      .get(id),
  ).toEqual({ count: 0 });
});

it("does not change an interview while its previous notification is pending", async () => {
  const { db, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "dddddddd-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interviews
       (id,application_id,scheduled_at,timezone,mode,zoom_url,location,status,created_by,created_at,updated_by,updated_at)
     VALUES ('interview-pending-notice',?,'2026-11-10T10:00:00.000Z','Asia/Tokyo','in_person','',?,'scheduled',?,?,?,?)`,
  ).run(id, "現在の会場", manager, now, manager, now);
  const notify = await request(
    `/api/admin/applications/${id}/interview/notify?project=thinking-cafe`,
    manager,
    "POST",
    {},
  );
  expect(notify.status, await notify.clone().text()).toBe(200);
  expect(await notify.json()).toMatchObject({ notificationQueued: true });

  const update = await request(
    `/api/admin/applications/${id}/interview?project=thinking-cafe`,
    manager,
    "PUT",
    {
      scheduledAt: "2026-11-12T10:00:00.000Z",
      timezone: "Asia/Tokyo",
      mode: "in_person",
      location: "変更後の会場",
    },
  );
  expect(update.status, await update.clone().text()).toBe(409);
  expect(await update.json()).toMatchObject({
    code: "INTERVIEW_NOTIFICATION_IN_PROGRESS",
  });
  expect(
    db
      .prepare(
        `SELECT scheduled_at,location FROM atlasez_application_interviews
          WHERE application_id=?`,
      )
      .get(id),
  ).toEqual({
    scheduled_at: "2026-11-10T10:00:00.000Z",
    location: "現在の会場",
  });
  expect(
    db
      .prepare(
        `SELECT status,text_body FROM atlasez_application_email_deliveries
          WHERE application_id=? AND kind='applicant_interview_invitation'`,
      )
      .get(id),
  ).toMatchObject({ status: "pending" });
});

it("does not allow a reviewer to change a finalized interview decision", async () => {
  const { db, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "eeeeeeee-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `UPDATE atlasez_member_applications SET status='accepted' WHERE id=?`,
  ).run(id);
  db.prepare(
    `INSERT INTO atlasez_application_interview_reviews
       (id,application_id,interview_id,note,assigned_subjects,decision,finalized_at,finalized_by,created_by,created_at,updated_by,updated_at)
     VALUES ('final-review',?,NULL,'承認済みの所見','mathematics','accepted',?,?,?, ?,?,?)`,
  ).run(id, now, manager, manager, now, manager, now);

  const response = await request(
    `/api/admin/applications/${id}/interview-review?project=thinking-cafe`,
    manager,
    "PUT",
    {
      note: "別の結論に変える入力",
      assignedSubjects: ["mathematics"],
      decision: "rejected",
    },
  );
  expect(response.status, await response.clone().text()).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "INTERVIEW_REVIEW_FINALIZED",
  });
  expect(
    db
      .prepare(
        `SELECT note,decision,finalized_at FROM atlasez_application_interview_reviews
          WHERE application_id=?`,
      )
      .get(id),
  ).toMatchObject({
    note: "承認済みの所見",
    decision: "accepted",
    finalized_at: now,
  });
  expect(
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM atlasez_application_interview_history
          WHERE application_id=? AND event_type='review_saved'`,
      )
      .get(id),
  ).toEqual({ count: 0 });
});

it("does not overwrite a concurrent interview-review save", async () => {
  const { db, env, member, application, request, now } = fixture();
  const manager = "cafe-manager@atlasez.test";
  const id = "ffffffff-2222-4222-8222-222222222222";
  member(manager, "thinking-cafe", "manager", false);
  application(id, "thinking-cafe");
  db.prepare(
    `INSERT INTO atlasez_application_interview_reviews
       (id,application_id,interview_id,note,assigned_subjects,decision,created_by,created_at,updated_by,updated_at)
     VALUES ('review-concurrent',?,NULL,'元のメモ','mathematics','pending',?,?,?,?)`,
  ).run(id, manager, now, manager, now);

  const originalBatch = env.REPORTS.batch;
  let concurrentUpdate = false;
  env.REPORTS.batch = async (statements) => {
    if (
      !concurrentUpdate &&
      statements.length === 2 &&
      statements[0]?.query.includes(
        "UPDATE atlasez_application_interview_reviews",
      )
    ) {
      concurrentUpdate = true;
      db.prepare(
        `UPDATE atlasez_application_interview_reviews
            SET note='先に保存されたメモ',decision='hold',updated_at=?
          WHERE application_id=?`,
      ).run(new Date(Date.parse(now) + 5_000).toISOString(), id);
    }
    return originalBatch(statements);
  };

  const response = await request(
    `/api/admin/applications/${id}/interview-review?project=thinking-cafe`,
    manager,
    "PUT",
    {
      note: "古い入力",
      assignedSubjects: ["mathematics"],
      decision: "rejected",
    },
  );
  expect(concurrentUpdate).toBe(true);
  expect(response.status, await response.clone().text()).toBe(409);
  expect(await response.json()).toMatchObject({
    code: "INTERVIEW_REVIEW_CHANGED",
  });
  expect(
    db
      .prepare(
        `SELECT note,decision FROM atlasez_application_interview_reviews
          WHERE application_id=?`,
      )
      .get(id),
  ).toEqual({ note: "先に保存されたメモ", decision: "hold" });
  expect(
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM atlasez_application_interview_history
          WHERE application_id=? AND event_type='review_saved'`,
      )
      .get(id),
  ).toEqual({ count: 0 });
});
