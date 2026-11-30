export type TaskProgressStatus = "open" | "doing" | "done";

export type TaskProgressTask = {
  status: string;
  completion_policy?: string | null;
  assignee_email?: string | null;
  created_by?: string | null;
  member_progress_reset_at?: string | null;
};

export type TaskProgressAction = {
  actor_email: string;
  personal_status: TaskProgressStatus;
  created_at: string;
  id?: string;
};

export type TaskProgressSnapshot = {
  myStatus: TaskProgressStatus;
  confirmedCount: number;
  requiredCount: number;
  complete: boolean;
  globalStatus: TaskProgressStatus;
};

const validStatus = (value: string): TaskProgressStatus =>
  value === "doing" || value === "done" ? value : "open";

const normalizedAssignees = (value: string | null | undefined) =>
  String(value ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

export function summarizeTaskProgress(
  task: TaskProgressTask,
  actionRows: TaskProgressAction[],
  viewerEmail: string,
): TaskProgressSnapshot {
  const latestByActor = new Map<string, TaskProgressAction>();
  const resetAt = task.member_progress_reset_at ?? "";
  const currentRows = resetAt
    ? actionRows.filter((row) => row.created_at > resetAt)
    : actionRows;
  const orderedRows = [...currentRows].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) ||
      String(a.id ?? "").localeCompare(String(b.id ?? "")),
  );

  for (const row of orderedRows) {
    const actor = row.actor_email.trim().toLowerCase();
    if (actor) latestByActor.set(actor, row);
  }

  const creator = String(task.created_by ?? "").trim().toLowerCase();
  const rawAssignees = String(task.assignee_email ?? "").trim();
  const wildcardAssignees = rawAssignees === "*";
  let assignees: string[] = [];
  if (!wildcardAssignees) {
    assignees = normalizedAssignees(rawAssignees);
  }
  const hasExplicitAssignees = assignees.length > 0;
  const isPerformer = (actor: string) => {
    if (hasExplicitAssignees) return assignees.includes(actor);
    return actor !== creator;
  };

  const doneActors = new Set(
    [...latestByActor.entries()]
      .filter(([, row]) => row.personal_status === "done")
      .map(([actor]) => actor),
  );
  const performerVotes = [...doneActors].filter(isPerformer);
  const isSinglePolicy = task.completion_policy === "single";
  const legacyDone = latestByActor.size === 0 && task.status === "done";

  let singleComplete = false;
  if (isSinglePolicy) {
    if (hasExplicitAssignees) {
      singleComplete = performerVotes.length > 0;
    } else if (wildcardAssignees) {
      singleComplete = [...doneActors].some((actor) => actor !== creator);
    } else {
      singleComplete = doneActors.size > 0;
    }
  }

  const requesterConfirmed = Boolean(creator && doneActors.has(creator));
  const requesterAndPerformer =
    requesterConfirmed && performerVotes.some((actor) => actor !== creator);
  const multiplePerformers = new Set(performerVotes).size >= 2;
  const consensusComplete = requesterAndPerformer || multiplePerformers;
  let complete = consensusComplete;
  if (isSinglePolicy) {
    complete = singleComplete;
  }
  if (legacyDone) {
    complete = true;
  }

  const confirmedActors = new Set([
    ...(requesterConfirmed ? [creator] : []),
    ...performerVotes,
  ]);
  let eligibleConfirmations = confirmedActors.size;
  if (isSinglePolicy) {
    eligibleConfirmations = singleComplete ? 1 : 0;
  }

  const hasProgress = [...latestByActor.values()].some(
    (row) =>
      row.personal_status === "doing" || row.personal_status === "done",
  );
  let globalStatus: TaskProgressStatus = "open";
  if (legacyDone || complete) {
    globalStatus = "done";
  } else if (hasProgress) {
    globalStatus = "doing";
  }

  const viewer = viewerEmail.trim().toLowerCase();
  const ownAction = latestByActor.get(viewer);
  let myStatus = validStatus(task.status);
  if (ownAction) {
    myStatus = ownAction.personal_status;
  } else if (latestByActor.size > 0) {
    myStatus = "open";
  }

  return {
    myStatus,
    confirmedCount: legacyDone ? 1 : eligibleConfirmations,
    requiredCount: isSinglePolicy || legacyDone ? 1 : 2,
    complete,
    globalStatus,
  };
}
