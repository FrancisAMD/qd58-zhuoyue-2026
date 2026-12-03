import assert from "node:assert/strict";
import worker, { createRateLimitKey, derivePassword, PBKDF2_ITERATIONS } from "../src/worker.js";
import { decryptAccountArchive } from "../src/account-archive.js";

const ORIGIN = "https://58er.eon21.space";
const API = "https://api.58er.eon21.space";
const PHONE = "13800000000";
const USER_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TEAM_ID = "team-account-delete-001";
const PASSWORD = "Test-Account-Password-2026!";
const COOKIE = "__Host-qd58_session=" + "a".repeat(64);

function fakeR2Bucket({ failPut = false } = {}) {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options = {}) {
      if (failPut) throw new Error("simulated_r2_failure");
      const createOnly = options.onlyIf instanceof Headers
        ? options.onlyIf.get("If-None-Match") === "*"
        : options.onlyIf?.etagDoesNotMatch === "*";
      if (createOnly && objects.has(key)) return null;
      objects.set(key, String(value));
      return { key };
    },
    async get(key) {
      const value = objects.get(key);
      return value === undefined ? null : { text: async () => value };
    }
  };
}

async function passwordHash(password) {
  const salt = Uint8Array.from({ length: 16 }, (_, i) => i + 1);
  const bits = await derivePassword(password, salt);
  return "pbkdf2-sha256$" + PBKDF2_ITERATIONS + "$" +
    Buffer.from(salt).toString("base64") + "$" + Buffer.from(bits).toString("base64");
}

function makeDb({ hash, otherMembers = 0, forceDeleteConflict = false } = {}) {
  const state = {
    active: true, tombstone: false, phone: PHONE, passwordHash: hash, userId: USER_ID,
    leadership: otherMembers === null ? null : { id: TEAM_ID, other_members: otherMembers },
    forceDeleteConflict, rateLimits: new Map(), challenge: null,
    challengeDeleted: false, challengeConsumed: false, sessionsRevoked: false,
    leaderReleased: false, pendingTransfersExpired: false, profileFieldsCleared: false,
    confirmationsDeleted: false, transfersDeleted: false, auditLogsDeleted: false,
    userRowDeleted: false, archiveGuard: null,
    audit: null, batchCount: 0
  };
  const db = {
    prepare(sql) {
      return {
        sql, args: [],
        bind(...args) { this.args = args; return this; },
        async first() {
          const a = this.args;
          if (sql.startsWith("SELECT * FROM users WHERE id=? AND deleted_at=''")) {
            if (!state.active || a[0] !== state.userId) return null;
            return { id: state.userId, phone: state.phone, password_hash: state.passwordHash, auth_version: 1,
              name: "Example Student", high_school: "青岛五十八中", class_name: "高三(1)班",
              university_id: "uni-test", grade: "大一", province: "山东省", city: "青岛", bio: "private note",
              greeting: "hello", gender: "undisclosed", major_group: "理学", major_discipline_code: "07",
              secondary_phone: "13900000000", wechat_id: "private-wechat", phone_visible_to_team: 0,
              consent_given: 1, consent_at: "2026-11-14T00:00:00Z", consent_version: "test-v1",
              account_consent_at: "2026-11-14T00:00:00Z", account_consent_version: "test-v1", deleted_at: "" };
          }
          if (sql.startsWith("SELECT COUNT(*) AS total FROM audit_logs")) return { total: 1 };
          if (sql.startsWith("SELECT u.id,u.phone")) {
            if (!state.active) return null;
            return {
              id: USER_ID, phone: state.phone, name: "Example Student",
              high_school: "青岛五十八中", class_name: "高三(1)班",
              university_id: "uni-test", grade: "大一", province: "山东省",
              city: "青岛", bio: "private note", phone_visible_to_team: 0,
              consent_given: 1, consent_at: "2026-11-14T00:00:00Z",
              consent_version: "test-v1", account_consent_at: "2026-11-14T00:00:00Z",
              account_consent_version: "test-v1"
            };
          }
          if (sql.startsWith("SELECT id FROM users WHERE phone=? AND deleted_at=''")) {
            return state.active && a[0] === state.phone ? { id: USER_ID } : null;
          }
          if (sql.startsWith("SELECT window_started_at,hit_count FROM rate_limits")) return state.rateLimits.get(a[0]) || null;
          if (sql.startsWith("INSERT INTO rate_limits(") && sql.includes("RETURNING window_started_at")) {
            const [key, startedAt, resetBefore, , , limit] = a;
            const old = state.rateLimits.get(key);
            if (!old || old.window_started_at <= resetBefore) {
              state.rateLimits.set(key, { window_started_at: startedAt, hit_count: 1 });
              return { window_started_at: startedAt };
            }
            if (old.hit_count < limit) {
              old.hit_count += 1;
              return { window_started_at: old.window_started_at };
            }
            return null;
          }
          if (sql.startsWith("SELECT window_started_at FROM rate_limits")) {
            const row = state.rateLimits.get(a[0]);
            return row ? { window_started_at: row.window_started_at } : null;
          }
          if (sql.startsWith("SELECT password_hash,auth_version FROM users WHERE id=? AND deleted_at=''")) {
            return state.active && a[0] === USER_ID ? { password_hash: state.passwordHash, auth_version: 1 } : null;
          }
          if (sql.startsWith("SELECT t.id,")) return state.leadership;
          if (sql.startsWith("SELECT id FROM otp_challenges WHERE phone=? AND purpose=?")) {
            if (!state.challenge || state.challenge.phone !== a[0] || state.challenge.purpose !== a[1] ||
                state.challenge.consumed_at != null || state.challenge.superseded_at != null) return null;
            return { id: state.challenge.id };
          }
          if (sql.includes("UPDATE otp_challenges") && sql.includes("RETURNING out_id,expires_at")) {
            const [id, phone, purpose, timestamp, maxAttempts] = a;
            const c = state.challenge;
            if (!c || c.id !== id || c.phone !== phone || c.purpose !== purpose ||
                c.consumed_at != null || c.superseded_at != null ||
                c.expires_at <= timestamp || c.attempts >= maxAttempts) return null;
            c.attempts += 1;
            return { out_id: c.out_id, expires_at: c.expires_at };
          }
          return null;
        },
        async all() {
          if (sql.startsWith("SELECT * FROM teams WHERE leader_user_id=?")) {
            return { results: state.leadership ? [{ id: state.leadership.id, university_id: "uni-test", leader_user_id: USER_ID }] : [] };
          }
          if (sql.startsWith("SELECT * FROM leader_transfers WHERE from_user_id=?")) {
            return { results: [{ id: "transfer-test", from_user_id: USER_ID, to_user_id: "b".repeat(32), status: "accepted",
              from_name_snapshot: "Example Student", to_name_snapshot: "Another Student" }] };
          }
          if (sql.startsWith("SELECT * FROM group_chat_confirmations WHERE user_id=?")) {
            return { results: [{ user_id: USER_ID, region_key: "shanghai", confirmed_at: "2026-11-25T00:00:00Z" }] };
          }
          if (sql.startsWith("SELECT * FROM audit_logs")) {
            return { results: [{ id: "prior-audit", actor_id: USER_ID, target_id: "team-test",
              action: "team.transfer.created", metadata_json: JSON.stringify({ userId: USER_ID, phone: PHONE }) }] };
          }
          return { results: [] };
        },
        async run() {
          const a = this.args;
          if (sql.startsWith("INSERT INTO rate_limits(")) {
            const [key, startedAt, resetBefore, , , limit] = a;
            const old = state.rateLimits.get(key);
            if (!old || old.window_started_at <= resetBefore) {
              state.rateLimits.set(key, { window_started_at: startedAt, hit_count: 1 });
              return { meta: { changes: 1 } };
            }
            if (old.hit_count < limit) {
              old.hit_count += 1;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith("UPDATE otp_challenges SET superseded_at=?")) {
            const [supersededAt, phone, purpose] = a;
            if (state.challenge && state.challenge.phone === phone && state.challenge.purpose === purpose &&
                state.challenge.consumed_at == null && state.challenge.superseded_at == null) {
              state.challenge.superseded_at = supersededAt;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          if (sql.startsWith("INSERT INTO otp_challenges")) {
            state.challenge = {
              id: a[0], phone: a[1], code_hash: a[2], expires_at: a[3],
              attempts: 0, consumed_at: null, superseded_at: null, created_at: a[4],
              purpose: a[5], out_id: a[6]
            };
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE otp_challenges SET attempts=attempts+1")) {
            if (!state.challenge || state.challenge.consumed_at || state.challenge.attempts >= 5) return { meta: { changes: 0 } };
            state.challenge.attempts += 1;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE otp_challenges SET consumed_at=?")) {
            const [consumedAt, id, phone, purpose, timestamp] = a;
            const c = state.challenge;
            if (!c || c.id !== id || c.phone !== phone || c.purpose !== purpose ||
                c.consumed_at != null || c.superseded_at != null || c.expires_at <= timestamp) {
              return { meta: { changes: 0 } };
            }
            c.consumed_at = consumedAt;
            state.challengeConsumed = true;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT INTO account_deletion_guard")) {
            state.archiveGuard = { userId: a[0], archiveId: a[1] };
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM leader_transfers")) {
            state.transfersDeleted = true;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM sessions")) {
            state.sessionsRevoked = true;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM otp_challenges")) {
            state.challengeDeleted = true;
            state.challenge = null;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM group_chat_confirmations")) {
            state.confirmationsDeleted = true;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM audit_logs")) {
            state.auditLogsDeleted = true;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM users WHERE id=?")) {
            if (!state.active || state.forceDeleteConflict) return { meta: { changes: 0 } };
            state.active = false;
            state.userRowDeleted = true;
            state.phone = null;
            state.passwordHash = null;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM account_deletion_guard")) {
            if (state.active) throw new Error("account_delete_conflict");
            state.archiveGuard = null;
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("DELETE FROM rate_limits")) {
            for (const key of a) state.rateLimits.delete(key);
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE teams SET leader_user_id=NULL")) {
            if (state.leadership && a[0] === USER_ID && a[1] === state.leadership.id) {
              state.leaderReleased = true;
              state.leadership = null;
            }
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT INTO audit_logs")) {
            state.audit = { id: a[0], actorType: a[1], actorId: a[2], action: a[3],
              targetType: a[4], targetId: a[5], metadata: a[6] };
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        }
      };
    },
    async batch(statements) {
      if (statements.some(statement => statement.sql.startsWith("DELETE FROM users WHERE id=?"))) {
        state.batchCount += 1;
      }
      const snapshot = {
        active: state.active, tombstone: state.tombstone, phone: state.phone,
        passwordHash: state.passwordHash,
        leadership: state.leadership ? { ...state.leadership } : null,
        rateLimits: new Map([...state.rateLimits].map(([k, v]) => [k, { ...v }])),
        challenge: state.challenge ? { ...state.challenge } : null,
        challengeDeleted: state.challengeDeleted, sessionsRevoked: state.sessionsRevoked,
        leaderReleased: state.leaderReleased, pendingTransfersExpired: state.pendingTransfersExpired,
        profileFieldsCleared: state.profileFieldsCleared, confirmationsDeleted: state.confirmationsDeleted,
        transfersDeleted: state.transfersDeleted, auditLogsDeleted: state.auditLogsDeleted,
        userRowDeleted: state.userRowDeleted, archiveGuard: state.archiveGuard ? { ...state.archiveGuard } : null, audit: state.audit
      };
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        return results;
      } catch (error) {
        Object.assign(state, snapshot);
        throw error;
      }
    }
  };
  return { db, state };
}

function envFor(DB, DELETE_LEDGER = fakeR2Bucket(), D1_BACKUPS = fakeR2Bucket()) {
  return {
    APP_ORIGIN: ORIGIN, DB, DELETE_LEDGER, D1_BACKUPS, BACKUP_MASTER_KEY_V1: "01".repeat(32),
    RATE_LIMIT_HMAC_SECRET: "account-delete-rate-limit-secret-0123456789abcdef",
    TURNSTILE_SECRET_KEY: "turnstile-test-secret",
    ALIBABA_ACCESS_KEY_ID: "test-access-key-id",
    ALIBABA_ACCESS_KEY_SECRET: "test-access-key-secret",
    ALIBABA_SIGN_NAME: "test-sign", ALIBABA_TEMPLATE_CODE: "test-template",
    OTP_TTL_SECONDS: "300", OTP_SEND_COOLDOWN_SECONDS: "60"
  };
}

function request(path, body, authenticated = true) {
  const headers = {
    "content-type": "application/json", origin: ORIGIN,
    "CF-Connecting-IP": "198.51.100.20"
  };
  if (authenticated) headers.cookie = COOKIE;
  return new Request(API + path, { method: "POST", headers, body: JSON.stringify(body || {}) });
}

let turnstileMode = "pass";
const providerCalls = [];
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.hostname === "challenges.cloudflare.com") {
    const form = new URLSearchParams(init.body);
    const success = turnstileMode === "pass" && form.get("response") === "turnstile-valid";
    return new Response(JSON.stringify({
      success, action: "account_delete", hostname: "58er.eon21.space"
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (url.hostname === "dypnsapi.aliyuncs.com") {
    const action = init.headers?.["x-acs-action"];
    const phone = url.searchParams.get("PhoneNumber");
    const code = url.searchParams.get("VerifyCode");
    providerCalls.push({ action, phone, code });
    if (action === "SendSmsVerifyCode") {
      return new Response(JSON.stringify({ Success: true, Code: "OK", RequestId: "pnvs-send-test" }), { status: 200 });
    }
    if (action === "CheckSmsVerifyCode") {
      const pass = code === "246810";
      return new Response(JSON.stringify({
        Success: true, Code: "OK",
        Model: { VerifyResult: pass ? "PASS" : "FAIL" },
        RequestId: "pnvs-check-test"
      }), { status: 200 });
    }
  }
  throw new Error("Unexpected outbound request in account deletion test: " + url.hostname);
};

try {
  for (const path of ["/api/account/delete/request-code", "/api/account/delete"]) {
    const response = await worker.fetch(request(path, {}, false), { APP_ORIGIN: ORIGIN });
    assert.equal(response.status, 401, path + " must require an authenticated session");
  }
  const unauthenticatedProfile = await worker.fetch(new Request(API + "/api/profile", {
    headers: { origin: ORIGIN }
  }), { APP_ORIGIN: ORIGIN });
  assert.equal(unauthenticatedProfile.status, 401);

  const hash = await passwordHash(PASSWORD);
  const { db, state } = makeDb({ hash });
  const ledger = fakeR2Bucket();
  const backups = fakeR2Bucket();
  const env = envFor(db,ledger,backups);

  turnstileMode = "reject";
  const rejected = await worker.fetch(request("/api/account/delete/request-code", {
    phone: "13911112222", turnstileToken: "turnstile-rejected"
  }), env);
  const rejectedBody = await rejected.json();
  assert.equal(rejected.status, 403);
  assert.equal(rejectedBody.error, "turnstile_failed");
  assert.equal(rejectedBody.refreshTurnstile, true);
  assert.equal(providerCalls.length, 0, "failed Turnstile must not send SMS");
  assert.equal(state.rateLimits.size, 0, "failed Turnstile must not reserve SMS quota");

  turnstileMode = "pass";
  const sent = await worker.fetch(request("/api/account/delete/request-code", {
    phone: "13911112222", turnstileToken: "turnstile-valid"
  }), env);
  const sentBody = await sent.json();
  assert.equal(sent.status, 200);
  assert.deepEqual(sentBody, { ok: true }, "publicly visible SMS response must not expose provider request IDs");
  assert.equal(JSON.stringify(sentBody).includes("246810"), false);
  const sendCall = providerCalls.find(call => call.action === "SendSmsVerifyCode");
  assert.equal(sendCall?.phone, PHONE, "PNVS must receive the session-bound phone");
  assert.equal(state.challenge?.purpose, "account_delete");
  assert.equal(state.challenge?.code_hash, "ALIYUN", "the verification code itself must not be stored");
  assert([...state.rateLimits.keys()].every(key => !key.includes(PHONE) && !key.includes("198.51.100.20")), "rate-limit rows must not contain raw phone or IP identifiers");

  const wrongCode = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "000000"
  }), env);
  assert.equal(wrongCode.status, 400);
  assert.equal((await wrongCode.json()).error, "invalid_code");
  assert.equal(state.batchCount, 0);
  assert.equal(state.active, true);

  const deleted = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), env);
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ok: true, deleted: true, archived: true });
  assert.match(deleted.headers.get("set-cookie") || "", /Max-Age=0/);
  assert.equal(state.active, false);
  assert.equal(state.tombstone, false, "the users row must be physically removed rather than retained as a tombstone");
  assert.equal(state.userRowDeleted, true);
  assert.equal(state.phone, null, "the deleted phone must no longer be occupied in the active users table");
  assert.equal(state.passwordHash, null);
  assert.equal(state.transfersDeleted, true, "all old user-ID transfer rows must leave the live database");
  assert.equal(state.auditLogsDeleted, true, "audit rows linked to the old user ID or phone must leave the live database");
  assert.equal(state.confirmationsDeleted, true);
  assert.equal(state.sessionsRevoked, true);
  assert.equal(state.challengeDeleted, true);
  assert.equal(state.archiveGuard, null, "transaction-scoped deletion guard must be removed after successful purge");
  for (const scope of ["sms:cooldown","sms:phone","login:phone"]) {
    const key = await createRateLimitKey(env.RATE_LIMIT_HMAC_SECRET,scope,PHONE);
    assert.equal(state.rateLimits.has(key),false,"account deletion must clear phone-scoped rate-limit keys");
  }
  const deletionIntent = JSON.parse(ledger.objects.get("account-deletion-intents/v1/"+USER_ID+".json"));
  assert.equal(deletionIntent.userId,USER_ID);
  assert.equal(deletionIntent.schemaVersion,1);
  assert.equal(state.audit?.id,deletionIntent.eventId,"audit event must correlate with the deletion ledger");
  assert.equal(state.audit?.action,"account.self.purged");
  assert.equal(state.audit?.targetType,"account_archive");
  assert.equal(state.audit?.targetId,deletionIntent.eventId);
  assert.equal(state.audit?.metadata.includes(PHONE),false);
  const archiveKey="account-archives/v1/"+deletionIntent.eventId+".json.enc";
  const archiveRaw=backups.objects.get(archiveKey);
  assert.ok(archiveRaw,"complete profile archive must be written before the D1 purge");
  assert.equal(archiveRaw.includes(PHONE),false,"R2 archive object must not expose phone in plaintext");
  assert.equal(archiveRaw.includes("Example Student"),false,"R2 archive object must not expose profile data in plaintext");
  const archiveBundle=await decryptAccountArchive(env.BACKUP_MASTER_KEY_V1,JSON.parse(archiveRaw));
  assert.equal(archiveBundle.account.id,USER_ID);
  assert.equal(archiveBundle.account.phone,PHONE);
  assert.equal(archiveBundle.account.name,"Example Student");
  assert.equal(Object.hasOwn(archiveBundle.account,"password_hash"),false,"password hashes must never enter the archive");
  assert.equal(Object.hasOwn(archiveBundle.account,"auth_version"),false,"authentication version must never enter the archive");
  assert.ok(archiveBundle.leaderTransfers.length>0,"historical transfers must be preserved in the encrypted archive");
  assert.ok(archiveBundle.groupChatConfirmations.length>0,"group-chat confirmations must be preserved in the archive");
  assert.ok(archiveBundle.auditLogs.length>0,"associated audit records must be preserved in the archive");

  const afterDeleteProfile = await worker.fetch(new Request(API + "/api/profile", {
    headers: { origin: ORIGIN, cookie: COOKIE }
  }), env);
  assert.equal(afterDeleteProfile.status, 401);
  const afterDeleteSms = await worker.fetch(request("/api/account/delete/request-code", {
    turnstileToken: "turnstile-valid"
  }), env);
  assert.equal(afterDeleteSms.status, 401);

  const wrongPasswordDb = makeDb({ hash });
  const checksBeforePassword = providerCalls.filter(call => call.action === "CheckSmsVerifyCode").length;
  const wrongPassword = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: "incorrect-password", code: "246810"
  }), envFor(wrongPasswordDb.db));
  assert.equal(wrongPassword.status, 401);
  assert.equal((await wrongPassword.json()).error, "current_password_invalid");
  assert.equal(wrongPasswordDb.state.batchCount, 0);
  assert.equal(providerCalls.filter(call => call.action === "CheckSmsVerifyCode").length, checksBeforePassword);

  const leaderDb = makeDb({ hash, otherMembers: 2 });
  const leaderBlocked = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), envFor(leaderDb.db));
  assert.equal(leaderBlocked.status, 409);
  assert.equal((await leaderBlocked.json()).error, "leader_transfer_required");
  assert.equal(leaderDb.state.batchCount, 0);

  // If the guarded user update affects zero rows, migration 0009 makes the
  // final audit insert fail; D1 batch then rolls back all earlier cleanup.
  const conflictDb = makeDb({ hash, forceDeleteConflict: true });
  const conflictLedger = fakeR2Bucket();
  const conflictBackups = fakeR2Bucket();
  const conflictEnv = envFor(conflictDb.db,conflictLedger,conflictBackups);
  const conflictCode = await worker.fetch(request("/api/account/delete/request-code", {
    turnstileToken: "turnstile-valid"
  }), conflictEnv);
  assert.equal(conflictCode.status, 200);
  const conflict = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), conflictEnv);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "account_delete_conflict");
  assert.equal(conflictDb.state.active, true);
  assert.equal(conflictDb.state.sessionsRevoked, false);
  assert.equal(conflictDb.state.leaderReleased, false);
  assert.equal(conflictDb.state.pendingTransfersExpired, false);
  assert.equal(conflictDb.state.audit, null);
  assert.equal(conflictDb.state.transfersDeleted, false);
  assert.equal(conflictDb.state.userRowDeleted, false);
  assert.equal(conflictDb.state.archiveGuard, null);
  assert.equal(conflictLedger.objects.has("account-deletion-intents/v1/"+USER_ID+".json"),true,
    "the independent deletion intent survives a D1 transaction conflict");
  const conflictIntent = JSON.parse(conflictLedger.objects.get("account-deletion-intents/v1/"+USER_ID+".json"));
  assert.equal(conflictDb.state.audit,null,"failed D1 transaction must not leave a deletion audit row");
  assert.equal(conflictBackups.objects.size,1,"encrypted archive remains available after D1 transaction rollback");
  conflictDb.state.forceDeleteConflict = false;

  // The first delete request already sent an SMS and consumed this account's
  // 60-second cooldown. Simulate the cooldown elapsing before requesting a
  // fresh one-time code for the retry; keep the daily-phone and hourly-IP
  // counters intact so this still exercises the production limit buckets.
  const retryCooldownKey = await createRateLimitKey(
    conflictEnv.RATE_LIMIT_HMAC_SECRET,"sms:cooldown",PHONE
  );
  const retryCooldown = conflictDb.state.rateLimits.get(retryCooldownKey);
  assert.ok(retryCooldown,"the initial SMS must have reserved its cooldown bucket");
  retryCooldown.window_started_at -= 61;

  const retryCode = await worker.fetch(request("/api/account/delete/request-code", {
    turnstileToken: "turnstile-valid"
  }), conflictEnv);
  assert.equal(retryCode.status,200);
  const retryDelete = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), conflictEnv);
  assert.equal(retryDelete.status,200,"a retry after the failed transaction should complete");
  assert.equal(conflictDb.state.audit?.id,conflictIntent.eventId,
    "the retry must correlate its D1 audit row with the original create-once R2 event");
  assert.equal(conflictLedger.objects.size,1,"retry must reuse, not replace, the create-once intent");
  assert.equal(conflictBackups.objects.size,1,"retry must reuse the same encrypted archive object");

  const ledgerFailureDb = makeDb({ hash });
  const ledgerFailureEnv = envFor(ledgerFailureDb.db,fakeR2Bucket({failPut:true}),fakeR2Bucket());
  const ledgerFailureCode = await worker.fetch(request("/api/account/delete/request-code", {
    turnstileToken: "turnstile-valid"
  }), ledgerFailureEnv);
  assert.equal(ledgerFailureCode.status,200);
  const ledgerFailure = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), ledgerFailureEnv);
  assert.equal(ledgerFailure.status,503);
  assert.equal((await ledgerFailure.json()).error,"deletion_ledger_unavailable");
  assert.equal(ledgerFailureDb.state.batchCount,0,"D1 purge must not start when the external ledger write fails");
  assert.equal(ledgerFailureDb.state.active,true);

  const archiveFailureDb = makeDb({ hash });
  const archiveFailureEnv = envFor(archiveFailureDb.db,fakeR2Bucket(),fakeR2Bucket({failPut:true}));
  const archiveFailureCode = await worker.fetch(request("/api/account/delete/request-code", {
    turnstileToken: "turnstile-valid"
  }), archiveFailureEnv);
  assert.equal(archiveFailureCode.status,200);
  const archiveFailure = await worker.fetch(request("/api/account/delete", {
    confirmText: "DELETE", password: PASSWORD, code: "246810"
  }), archiveFailureEnv);
  assert.equal(archiveFailure.status,503);
  assert.equal((await archiveFailure.json()).error,"account_archive_storage_unavailable");
  assert.equal(archiveFailureDb.state.batchCount,0,"D1 purge must not start if encrypted archive storage fails");
  assert.equal(archiveFailureDb.state.active,true);

  console.log("Account lifecycle tests: PASS (session binding, Turnstile, mocked PNVS send/check, password gate, leadership guard, anonymization, session revocation and atomic conflict handling).");
} finally {
  globalThis.fetch = originalFetch;
}
