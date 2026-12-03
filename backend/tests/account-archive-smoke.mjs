import assert from "node:assert/strict";
import { decryptAccountArchive, writeEncryptedAccountArchive, accountArchiveKey } from "../src/account-archive.js";

function memoryBucket() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options = {}) {
      if (options.onlyIf instanceof Headers && options.onlyIf.get("If-None-Match") === "*" && objects.has(key)) return null;
      objects.set(key, String(value));
      return { key };
    },
    async get(key) {
      if (!objects.has(key)) return null;
      const value = objects.get(key);
      return { async text() { return value; } };
    }
  };
}

const bucket = memoryBucket();
const master = "ab".repeat(32);
const archiveId = "a".repeat(32);
const requestedAt = "2026-12-03T10:00:00.000Z";
const bundle = {
  schemaVersion: 1, archiveId, requestedAt,
  account: { id: "b".repeat(32), phone: "13800000000", name: "Synthetic Student" },
  leaderTransfers: [{ from_name_snapshot: "Synthetic Student", to_name_snapshot: "Another Student" }]
};
const first = await writeEncryptedAccountArchive(bucket, master, archiveId, requestedAt, bundle);
assert.equal(first.created, true);
assert.equal(first.key, accountArchiveKey(archiveId));
const raw = bucket.objects.get(first.key);
assert.equal(raw.includes("13800000000"), false, "archive object must not expose plaintext phone");
assert.equal(raw.includes("Synthetic Student"), false, "archive object must not expose plaintext profile data");

const envelope = JSON.parse(raw);
const opened = await decryptAccountArchive(master, envelope);
assert.deepEqual(opened, bundle);

const second = await writeEncryptedAccountArchive(bucket, master, archiveId, requestedAt, bundle);
assert.equal(second.created, false, "retry must reuse the original immutable archive");
assert.equal(bucket.objects.size, 1);
const changedBundle = {
  ...bundle,
  account: { ...bundle.account, name: "Changed after failed deletion attempt" }
};
await assert.rejects(
  () => writeEncryptedAccountArchive(bucket, master, archiveId, requestedAt, changedBundle),
  /account_archive_conflict/,
  "a retry must not delete a changed profile using an outdated archive"
);

const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + "AAAA" };
await assert.rejects(() => decryptAccountArchive(master, tampered), /account_archive_/);
await assert.rejects(() => decryptAccountArchive("cd".repeat(32), envelope), /account_archive_authentication_failed/);

console.log("account-archive-smoke: encrypted R2 archive, idempotent retry and tamper detection passed");
