import { recordDeletionIntent } from "./account-deletion-ledger.js";
import { writeEncryptedAccountArchive } from "./account-archive.js";

const USER_ID = /^[a-f0-9]{32}$/;
const encoder = new TextEncoder();
function fail(code, status = 400) {
  const error = new Error(code);
  error.status = status;
  throw error;
}
function hex(bytes) {
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), {
    name: "HMAC", hash: "SHA-256"
  }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
async function rateLimitKey(env, scope, value) {
  if (typeof env.RATE_LIMIT_HMAC_SECRET !== "string" || env.RATE_LIMIT_HMAC_SECRET.length < 32) {
    fail("rate_limit_secret_not_configured", 503);
  }
  return "rl:v1:" + scope + ":" + await hmac(env.RATE_LIMIT_HMAC_SECRET, scope + "\0" + String(value ?? ""));
}
async function allRows(statement) {
  const result = await statement.all();
  return Array.isArray(result?.results) ? result.results : [];
}
function accountForArchive(row) {
  const { password_hash, auth_version, ...account } = row;
  return account;
}

export async function archiveAndPurgeAccount(env, {
  userId, requestedAt, eventId, actorType, actorId = null, reason, method
}) {
  if (!USER_ID.test(userId || "")) fail("account_delete_invalid_user");
  if (!["system", "admin"].includes(actorType)) fail("account_delete_invalid_actor");
  if (!env?.DB || !env.DELETE_LEDGER || !env.D1_BACKUPS || !env.BACKUP_MASTER_KEY_V1) {
    fail("account_archive_storage_unavailable", 503);
  }

  const account = await env.DB.prepare("SELECT * FROM users WHERE id=? AND deleted_at=''").bind(userId).first();
  if (!account) fail("person_not_found", 404);
  const leadership = await env.DB.prepare(`SELECT t.id,
    (SELECT COUNT(*) FROM users member
      WHERE member.university_id=t.university_id AND member.deleted_at='' AND member.id<>?) AS other_members
    FROM teams t WHERE t.leader_user_id=? LIMIT 1`).bind(userId,userId).first();
  if (leadership && Number(leadership.other_members || 0) > 0) {
    fail("leader_transfer_required", 409);
  }

  const [teams, transfers, confirmations, auditLogs] = await Promise.all([
    allRows(env.DB.prepare("SELECT * FROM teams WHERE leader_user_id=?").bind(userId)),
    allRows(env.DB.prepare("SELECT * FROM leader_transfers WHERE from_user_id=? OR to_user_id=? ORDER BY created_at,id").bind(userId,userId)),
    allRows(env.DB.prepare("SELECT * FROM group_chat_confirmations WHERE user_id=? ORDER BY created_at,id").bind(userId)),
    allRows(env.DB.prepare(`SELECT * FROM audit_logs
      WHERE actor_id=? OR target_id=?
        OR instr(COALESCE(metadata_json,''),?)>0
        OR instr(COALESCE(metadata_json,''),?)>0
      ORDER BY created_at,id LIMIT 5000`).bind(userId,userId,userId,String(account.phone || "")))
  ]);
  const auditCount = await env.DB.prepare(`SELECT COUNT(*) AS total FROM audit_logs
    WHERE actor_id=? OR target_id=?
      OR instr(COALESCE(metadata_json,''),?)>0
      OR instr(COALESCE(metadata_json,''),?)>0`)
    .bind(userId,userId,userId,String(account.phone || "")).first();
  if (Number(auditCount?.total || 0) > auditLogs.length) fail("account_archive_too_large", 413);

  const intent = await recordDeletionIntent(env.DELETE_LEDGER, userId, requestedAt, eventId);
  const archiveId = intent.record.eventId;
  const archiveAt = intent.record.requestedAt;
  const bundle = {
    schemaVersion: 1,
    archiveId,
    requestedAt: archiveAt,
    reason: String(reason || "account_deletion").slice(0, 80),
    method: String(method || "shared_account_deletion_service").slice(0, 80),
    actor: { type: actorType, id: actorType === "admin" ? actorId : null },
    account: accountForArchive(account),
    teamLeadership: teams,
    leaderTransfers: transfers,
    groupChatConfirmations: confirmations,
    auditLogs
  };
  const archive = await writeEncryptedAccountArchive(
    env.D1_BACKUPS, env.BACKUP_MASTER_KEY_V1, archiveId, archiveAt, bundle
  );

  const rateKeys = await Promise.all([
    rateLimitKey(env, "sms:cooldown", account.phone),
    rateLimitKey(env, "sms:phone", account.phone),
    rateLimitKey(env, "login:phone", account.phone)
  ]);
  const statements = [
    env.DB.prepare("INSERT INTO account_deletion_guard(user_id,archive_id,actor_type,actor_id,created_at) VALUES(?,?,?,?,?)")
      .bind(userId,archiveId,actorType,actorType === "admin" ? actorId : null,archiveAt),
    env.DB.prepare("UPDATE teams SET leader_user_id=NULL WHERE leader_user_id=?").bind(userId),
    env.DB.prepare("DELETE FROM leader_transfers WHERE from_user_id=? OR to_user_id=?").bind(userId,userId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id=?").bind(userId),
    env.DB.prepare("DELETE FROM otp_challenges WHERE phone=?").bind(account.phone),
    env.DB.prepare("DELETE FROM rate_limits WHERE bucket_key IN (?,?,?,?,?,?)")
      .bind(...rateKeys,"sms:cooldown:"+account.phone,"sms:phone:"+account.phone,"login:phone:"+account.phone),
    env.DB.prepare("DELETE FROM group_chat_confirmations WHERE user_id=?").bind(userId),
    env.DB.prepare(`DELETE FROM audit_logs
      WHERE actor_id=? OR target_id=?
        OR instr(COALESCE(metadata_json,''),?)>0
        OR instr(COALESCE(metadata_json,''),?)>0`).bind(userId,userId,userId,String(account.phone || "")),
    env.DB.prepare("DELETE FROM users WHERE id=? AND deleted_at=''").bind(userId),
    env.DB.prepare("DELETE FROM account_deletion_guard WHERE user_id=?").bind(userId),
    env.DB.prepare("INSERT INTO audit_logs(id,actor_type,actor_id,action,target_type,target_id,metadata_json) VALUES(?,?,?,?,?,?,?)")
      .bind(archiveId,actorType,actorType === "admin" ? actorId : null,
        actorType === "admin" ? "admin.user.purged" : "account.self.purged",
        "account_archive",archiveId,JSON.stringify({
          archiveId,archiveKey:archive.key,reason:String(reason || "account_deletion").slice(0,80),
          method:String(method || "shared_account_deletion_service").slice(0,80)
        }))
  ];
  const result = await env.DB.batch(statements);
  if (Number(result?.[8]?.meta?.changes || 0) !== 1) fail("account_delete_conflict", 409);
  return { archiveId, archiveKey: archive.key, archiveCreated: archive.created, purged: true };
}
