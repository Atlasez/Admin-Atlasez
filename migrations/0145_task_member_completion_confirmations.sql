ALTER TABLE editorial_tasks
  ADD COLUMN completion_policy TEXT NOT NULL DEFAULT 'consensus'
  CHECK (completion_policy IN ('consensus', 'single'));

ALTER TABLE editorial_tasks ADD COLUMN member_progress_reset_at TEXT;

UPDATE editorial_tasks
SET completion_policy = 'single'
WHERE id LIKE 'application-response:%'
   OR id LIKE 'application-recovery:%'
   OR title LIKE '初回参加タスク：%'
   OR title LIKE '参加前の準備タスク：%'
   OR EXISTS (
     SELECT 1 FROM editorial_task_templates t
     WHERE t.last_task_id = editorial_tasks.id
       AND json_array_length(t.assignees_json) = 1
   );

CREATE TABLE editorial_task_member_progress_actions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES editorial_tasks(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  personal_status TEXT NOT NULL CHECK (personal_status IN ('open', 'doing', 'done')),
  previous_status TEXT NOT NULL CHECK (previous_status IN ('open', 'doing', 'done')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(actor_email, idempotency_key)
);

CREATE INDEX idx_task_member_progress_task_created
  ON editorial_task_member_progress_actions(task_id, created_at, id);
CREATE INDEX idx_task_member_progress_actor_key
  ON editorial_task_member_progress_actions(actor_email, idempotency_key);
