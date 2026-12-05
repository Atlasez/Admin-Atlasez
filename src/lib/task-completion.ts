export type TaskParticipantState = {
  email: string;
  started_at: string | null;
  completion_confirmed_at: string | null;
  is_performer: number | boolean;
  display_name?: string;
};

export type TaskCompletionInput = {
  assigneeEmail: string | null;
  taskKind: string;
  createdBy: string;
  allowSinglePerformerCompletion: number | boolean;
  participants: TaskParticipantState[];
};

export type TaskCompletionSummary = {
  completed: boolean;
  performerConfirmations: number;
  requesterConfirmed: boolean;
  requesterIsPerformer: boolean;
  allowSinglePerformerCompletion: boolean;
  ruleLabel: string;
  progressLabel: string;
};

const normalizeEmail = (value: string) => value.trim().toLowerCase();
const validEmail = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/**
 * A task is complete when its requester and a performer confirm, or when two
 * performers confirm. System-created single-owner tasks can opt into one
 * performer confirmation. A self-assigned task also avoids asking the same
 * person to confirm twice.
 */
export function summarizeTaskCompletion(
  input: TaskCompletionInput,
): TaskCompletionSummary {
  const assignees = (input.assigneeEmail ?? "")
    .split(",")
    .map(normalizeEmail)
    .filter(Boolean);
  const wildcardAssignee =
    input.taskKind === "feedback" &&
    assignees.length === 1 &&
    assignees[0] === "*";
  const specificAssignees = wildcardAssignee ? [] : assignees;
  const requesterCandidate = normalizeEmail(input.createdBy);
  const requesterEmail = validEmail.test(requesterCandidate)
    ? requesterCandidate
    : null;
  const performerRows = input.participants.filter((participant) => {
    const email = normalizeEmail(participant.email);
    return (
      Boolean(participant.completion_confirmed_at) &&
      Boolean(participant.is_performer) &&
      (wildcardAssignee ||
        specificAssignees.length === 0 ||
        specificAssignees.includes(email))
    );
  });
  const performerEmails = new Set(
    performerRows.map((participant) => normalizeEmail(participant.email)),
  );
  const requesterRow = requesterEmail
    ? input.participants.find(
        (participant) => normalizeEmail(participant.email) === requesterEmail,
      )
    : undefined;
  const requesterConfirmed = Boolean(requesterRow?.completion_confirmed_at);
  const requesterIsPerformer = Boolean(
    requesterEmail && performerEmails.has(requesterEmail),
  );
  const configuredSinglePerformer = Boolean(
    input.allowSinglePerformerCompletion,
  );
  const selfAssignedSinglePerformer =
    !wildcardAssignee &&
    specificAssignees.length === 1 &&
    (!requesterEmail || requesterEmail === specificAssignees[0]);
  const allowSinglePerformerCompletion =
    !wildcardAssignee &&
    (configuredSinglePerformer || selfAssignedSinglePerformer);
  const completed = allowSinglePerformerCompletion
    ? performerEmails.size >= 1
    : (Boolean(requesterEmail) &&
        requesterConfirmed &&
        !requesterIsPerformer &&
        performerEmails.size >= 1) ||
      performerEmails.size >= 2;
  const ruleLabel = allowSinglePerformerCompletion
    ? selfAssignedSinglePerformer && requesterEmail
      ? "担当者兼依頼者本人の確認で完了"
      : "担当者1名の確認で完了"
    : requesterEmail
      ? "担当者と依頼者、または担当者2名の確認で完了"
      : "担当者2名の確認で完了";
  const progressLabel = allowSinglePerformerCompletion
    ? `担当者の確認 ${performerEmails.size}名 / 1名`
    : `担当者の確認 ${performerEmails.size}名・依頼者 ${requesterConfirmed ? "確認済み" : "未確認"}`;

  return {
    completed,
    performerConfirmations: performerEmails.size,
    requesterConfirmed,
    requesterIsPerformer,
    allowSinglePerformerCompletion,
    ruleLabel,
    progressLabel,
  };
}
