ALTER TABLE editorial_tasks
  ADD COLUMN allow_single_performer_completion INTEGER NOT NULL DEFAULT 0
  CHECK (allow_single_performer_completion IN (0, 1));

CREATE TABLE IF NOT EXISTS editorial_task_participant_states (
  task_id TEXT NOT NULL REFERENCES editorial_tasks(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  started_at TEXT,
  completion_confirmed_at TEXT,
  is_performer INTEGER NOT NULL DEFAULT 0 CHECK (is_performer IN (0, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (task_id, actor_email)
);

CREATE INDEX IF NOT EXISTS idx_task_participant_states_task
  ON editorial_task_participant_states(task_id, actor_email);

CREATE TABLE IF NOT EXISTS editorial_task_participant_actions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES editorial_tasks(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN (
    'started', 'unstarted', 'completion_confirmed', 'completion_withdrawn', 'reopened'
  )),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (actor_email, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_task_participant_actions_task_created
  ON editorial_task_participant_actions(task_id, created_at, id);

UPDATE editorial_tasks
   SET allow_single_performer_completion=1
 WHERE created_by IN ('応募フォーム', '応募処理監視')
    OR (subject IN ('member-profile-change', 'project-profile-change')
        AND (assignee_email IS NULL OR instr(assignee_email, ',')=0))
    OR ((details LIKE '初回参加タスク：%'
    OR details LIKE '参加前の準備タスク：%')
   AND assignee_email IS NOT NULL
   AND instr(assignee_email, ',')=0);

-- Template tasks are created automatically. Preserve the single-performer
-- exception for the latest task recorded by each one-person template.
UPDATE editorial_tasks
   SET allow_single_performer_completion=1
 WHERE id IN (
   SELECT last_task_id
     FROM editorial_task_templates
    WHERE last_task_id IS NOT NULL
      AND json_array_length(assignees_json)=1
 );
