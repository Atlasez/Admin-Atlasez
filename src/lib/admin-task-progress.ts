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
  const currentRows = resetAt ? actionRows.filter((row) => row.created_at > resetAt) : actionRows;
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
  const assignees = wildcardAssignees ? [] : normalizedAssignees(rawAssignees);
  const hasExplicitAssignees = assignees.length > 0;

  // A worker is one of the named assignees. For an unassigned task, any
  // member other than its requester can count as a worker.
  const isPerformer = (actor: string) =>
    hasExplicitAssignees
      ? assignees.includes(actor)
      : actor !== creator;

  const doneActors = new Set(
    [...latestByActor.entries()]
      .filter(([, row]) => row.personal_status === "done")
      .map(([actor]) => actor),
  );
  const performerVotes = [...doneActors].filter(isPerformer);
  const isSinglePolicy = task.completion_policy === "single";
  const legacyDone = latestByActor.size === 0 && task.status === "done";

  const singleComplete =
    isSinglePolicy &&
    (wildcardAssignees
      ? [...doneActors].some((actor) => actor !== creator)
      : hasExplicitAssignees
        ? performerVotes.length > 0
        : doneActors.size > 0);

  // Consensus tasks need two distinct people: requester + worker, or two
  // workers. A person who requested and performed the task counts once.
  const requesterAndPerformer =
    Boolean(creator && doneActors.has(creator)) &&
    performerVotes.some((actor) => actor !== creator);
  const multiplePerformers = new Set(performerVotes).size >= 2;
  const consensusComplete = requesterAndPerformer || multiplePerformers;
  const complete =
    legacyDone ||
    (isSinglePolicy ? singleComplete : consensusComplete);

  const eligibleConfirmations = isSinglePolicy
    ? singleComplete
      ? 1
      : 0
    : new Set([
        ...(creator && doneActors.has(creator) ? [creator] : []),
        ...performerVotes,
      ]).size;
  const hasProgress = [...latestByActor.values()].some(
    (row) => row.personal_status === "doing" || row.personal_status === "done",
  );
  const globalStatus: TaskProgressStatus = legacyDone || complete
    ? "done"
    : hasProgress
      ? "doing"
      : "open";

  const viewer = viewerEmail.trim().toLowerCase();
  const ownAction = latestByActor.get(viewer);
  const myStatus = ownAction
    ? ownAction.personal_status
    : latestByActor.size === 0
      ? validStatus(task.status)
      : "open";

  return {
    myStatus,
    confirmedCount: legacyDone ? 1 : eligibleConfirmations,
    requiredCount: isSinglePolicy || legacyDone ? 1 : 2,
    complete,
    globalStatus,
  };
}
