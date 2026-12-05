import { expect, it } from "vitest";
import { summarizeTaskCompletion } from "../../src/lib/task-completion";

const task = (
  participants: Parameters<typeof summarizeTaskCompletion>[0]["participants"],
  allowSingle = false,
) =>
  summarizeTaskCompletion({
    assigneeEmail: "worker-a@example.com,worker-b@example.com",
    taskKind: "task",
    createdBy: "requester@example.com",
    allowSinglePerformerCompletion: allowSingle,
    participants,
  });

const performer = (email: string, confirmed = true) => ({
  email,
  started_at: "2026-12-01T00:00:00.000Z",
  completion_confirmed_at: confirmed ? "2026-12-01T00:01:00.000Z" : null,
  is_performer: 1,
});

it("完了は担当者1人と依頼者の確認で成立する", () => {
  const result = task([
    performer("worker-a@example.com"),
    {
      email: "requester@example.com",
      started_at: null,
      completion_confirmed_at: "2026-12-01T00:02:00.000Z",
      is_performer: 0,
    },
  ]);

  expect(result).toMatchObject({
    completed: true,
    performerConfirmations: 1,
    requesterConfirmed: true,
  });
});

it("依頼者が確認しなくても担当者2人の確認で成立する", () => {
  const result = task([
    performer("worker-a@example.com"),
    performer("worker-b@example.com"),
  ]);

  expect(result).toMatchObject({
    completed: true,
    performerConfirmations: 2,
    requesterConfirmed: false,
  });
});

it("単独担当として設定された自動タスクは担当者1人で完了する", () => {
  const result = summarizeTaskCompletion({
    assigneeEmail: "worker-a@example.com",
    taskKind: "task",
    createdBy: "応募処理監視",
    allowSinglePerformerCompletion: true,
    participants: [performer("worker-a@example.com")],
  });

  expect(result.completed).toBe(true);
  expect(result.allowSinglePerformerCompletion).toBe(true);
});

it("通常タスクでは担当者1人だけでは完了しない", () => {
  const result = task([performer("worker-a@example.com")]);

  expect(result.completed).toBe(false);
});
