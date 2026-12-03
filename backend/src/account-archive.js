import { parseBackupMasterKey } from "./d1-backup-crypto.js";

const PREFIX = "account-archives/v1/";
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_ARCHIVE_BYTES = 4 * 1024 * 1024;

function fail(code) { throw new Error(code); }
function toHex(bytes) {
  return [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}
function fromHex(value) {
  return Uint8Array.from(value.match(/.{2}/g), pair => parseInt(pair, 16));
}
function toBase64(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  if (typeof value !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    fail("account_archive_invalid_encoding");
  }
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}
function validId(value) { return typeof value === "string" && /^[a-f0-9]{32}$/.test(value); }
export function accountArchiveKey(archiveId) {
  if (!validId(archiveId)) fail("account_archive_invalid_id");
  return PREFIX + archiveId + ".json.enc";
}
async function deriveArchiveKey(masterSecret) {
  const masterBytes = parseBackupMasterKey(masterSecret);
  const material = await crypto.subtle.importKey("raw", masterBytes, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF",
    hash: "SHA-256",
    salt: encoder.encode("qd58-account-archive-key-separation-v1"),
    info: encoder.encode("qd58-account-archive:payload:aes-gcm:v1")
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
function aad(archiveId, requestedAt) {
  return encoder.encode("qd58:account-archive:v1:" + archiveId + ":" + requestedAt);
}
async function encryptEnvelope(masterSecret, archiveId, requestedAt, bundle) {
  const plaintext = encoder.encode(JSON.stringify(bundle));
  if (plaintext.length > MAX_ARCHIVE_BYTES) fail("account_archive_too_large");
  const key = await deriveArchiveKey(masterSecret);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
    name: "AES-GCM", iv: nonce, additionalData: aad(archiveId, requestedAt), tagLength: 128
  }, key, plaintext));
  const digest = toHex(await crypto.subtle.digest("SHA-256", plaintext));
  return {
    schemaVersion: 1,
    archiveId,
    requestedAt,
    algorithm: "AES-256-GCM",
    nonce: toBase64(nonce),
    plaintextBytes: plaintext.length,
    plaintextSha256: digest,
    ciphertext: toBase64(ciphertext)
  };
}
export async function decryptAccountArchive(masterSecret, envelope) {
  if (!envelope || envelope.schemaVersion !== 1 || !validId(envelope.archiveId) ||
      typeof envelope.requestedAt !== "string" || envelope.algorithm !== "AES-256-GCM" ||
      !Number.isSafeInteger(envelope.plaintextBytes) || envelope.plaintextBytes < 1 ||
      envelope.plaintextBytes > MAX_ARCHIVE_BYTES ||
      typeof envelope.plaintextSha256 !== "string" || !/^[a-f0-9]{64}$/.test(envelope.plaintextSha256)) {
    fail("account_archive_invalid_envelope");
  }
  const key = await deriveArchiveKey(masterSecret);
  let plaintext;
  try {
    plaintext = new Uint8Array(await crypto.subtle.decrypt({
      name: "AES-GCM", iv: fromBase64(envelope.nonce),
      additionalData: aad(envelope.archiveId, envelope.requestedAt), tagLength: 128
    }, key, fromBase64(envelope.ciphertext)));
  } catch {
    fail("account_archive_authentication_failed");
  }
  if (plaintext.length !== envelope.plaintextBytes ||
      toHex(await crypto.subtle.digest("SHA-256", plaintext)) !== envelope.plaintextSha256) {
    fail("account_archive_integrity_failed");
  }
  let bundle;
  try { bundle = JSON.parse(decoder.decode(plaintext)); }
  catch { fail("account_archive_payload_invalid"); }
  if (!bundle || bundle.schemaVersion !== 1 || bundle.archiveId !== envelope.archiveId ||
      !bundle.account || typeof bundle.account.id !== "string") fail("account_archive_payload_invalid");
  return bundle;
}
export async function writeEncryptedAccountArchive(bucket, masterSecret, archiveId, requestedAt, bundle) {
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.get !== "function") {
    fail("account_archive_storage_unavailable");
  }
  if (!validId(archiveId) || typeof requestedAt !== "string" ||
      !Number.isFinite(Date.parse(requestedAt)) || !bundle || bundle.archiveId !== archiveId ||
      bundle.requestedAt !== requestedAt || !bundle.account?.id) fail("account_archive_invalid_input");
  const key = accountArchiveKey(archiveId);
  const envelope = await encryptEnvelope(masterSecret, archiveId, requestedAt, bundle);
  let written;
  try {
    written = await bucket.put(key, JSON.stringify(envelope), {
      onlyIf: new Headers({ "If-None-Match": "*" }),
      httpMetadata: { contentType: "application/json", cacheControl: "no-store" },
      customMetadata: { schemaVersion: "1", archiveId, requestedAt }
    });
  } catch (error) {
    console.error("Account archive R2 put failed", {
      name: error?.name || "Error",
      message: String(error?.message || "unknown").slice(0, 240)
    });
    fail("account_archive_storage_unavailable");
  }
  if (written) return { key, created: true, plaintextSha256: envelope.plaintextSha256 };
  let existing;
  try { existing = await bucket.get(key); }
  catch { fail("account_archive_storage_unavailable"); }
  if (!existing || typeof existing.text !== "function") fail("account_archive_storage_unavailable");
  let stored;
  try { stored = JSON.parse(await existing.text()); }
  catch { fail("account_archive_corrupt"); }
  const restored = await decryptAccountArchive(masterSecret, stored);
  if (restored.archiveId !== archiveId || restored.account.id !== bundle.account.id ||
      stored.plaintextSha256 !== envelope.plaintextSha256) {
    fail("account_archive_conflict");
  }
  return { key, created: false, plaintextSha256: stored.plaintextSha256 };
}
