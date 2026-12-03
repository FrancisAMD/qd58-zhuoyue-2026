-- Replace retained user tombstones with a private encrypted R2 archive and a minimal
-- deletion ledger. The old tombstone rows already contain anonymized fields, so this
-- migration purges those legacy IDs and any remaining live references.
UPDATE teams
SET leader_user_id=NULL
WHERE leader_user_id IN (SELECT id FROM users WHERE deleted_at<>'');
DELETE FROM leader_transfers
WHERE from_user_id IN (SELECT id FROM users WHERE deleted_at<>'')
   OR to_user_id IN (SELECT id FROM users WHERE deleted_at<>'');
DELETE FROM sessions
WHERE user_id IN (SELECT id FROM users WHERE deleted_at<>'');
DELETE FROM group_chat_confirmations
WHERE user_id IN (SELECT id FROM users WHERE deleted_at<>'');
DELETE FROM otp_challenges
WHERE phone IN (SELECT phone FROM users WHERE deleted_at<>'');
DELETE FROM audit_logs
WHERE actor_id IN (SELECT id FROM users WHERE deleted_at<>'')
   OR target_id IN (SELECT id FROM users WHERE deleted_at<>'')
   OR EXISTS (
     SELECT 1 FROM users legacy
     WHERE legacy.deleted_at<>''
       AND instr(COALESCE(audit_logs.metadata_json,''),legacy.id)>0
   );
DELETE FROM users WHERE deleted_at<>'';

-- The guard exists only inside the same D1 batch that physically removes a user.
-- A user row cannot be deleted without first creating this transaction context.
CREATE TABLE IF NOT EXISTS account_deletion_guard (
  user_id TEXT PRIMARY KEY,
  archive_id TEXT NOT NULL UNIQUE CHECK(length(archive_id)=32 AND archive_id NOT GLOB '*[^0-9a-f]*'),
  actor_type TEXT NOT NULL CHECK(actor_type IN ('system','admin')),
  actor_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS users_delete_requires_archive_context
BEFORE DELETE ON users
WHEN NOT EXISTS (
  SELECT 1 FROM account_deletion_guard WHERE user_id=OLD.id
)
BEGIN
  SELECT RAISE(ABORT,'account_deletion_archive_context_required');
END;
CREATE TRIGGER IF NOT EXISTS account_deletion_guard_requires_user_purged
BEFORE DELETE ON account_deletion_guard
WHEN EXISTS (SELECT 1 FROM users WHERE id=OLD.user_id)
BEGIN
  SELECT RAISE(ABORT,'account_delete_conflict');
END;
CREATE INDEX IF NOT EXISTS idx_account_deletion_guard_created
  ON account_deletion_guard(created_at);
