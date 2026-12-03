import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const wrangler = await readFile(new URL("../backend/wrangler.toml", import.meta.url), "utf8");
const worker = await readFile(new URL("../backend/src/worker.js", import.meta.url), "utf8");
assert.match(app, /deletion_ledger_unavailable/);
assert.match(app, /账号删除安全台账 R2 写入或读取失败/);
assert.match(app, /deletion_ledger_binding_missing/);
assert.match(app, /account_delete_failed/);
assert.match(app, /account_archive_key_invalid/);
assert.match(app, /account_archive_schema_unavailable/);
assert.ok(wrangler.includes(`binding = "DELETE_LEDGER"
bucket_name = "qd58-account-deletion-ledger"`));
assert.ok(worker.includes('deletionStage="verify_sms_code"')&&worker.includes('deletionStage="archive_and_purge"'),"self-service deletion must verify SMS before entering the shared archive-and-purge service");
assert.match(worker, /internalFailure\?500/);
assert.match(worker, /parseBackupMasterKey\(env\.BACKUP_MASTER_KEY_V1\)/);
assert.match(worker, /deletionLedgerConfigured:!!env\.DELETE_LEDGER/);
assert.match(worker, /account_archive_schema_unavailable/);
assert.match(worker, /Account deletion failed/);
const adminRouteStart=worker.indexOf("const adminPersonDeleteMatch");
const adminRoute=worker.slice(adminRouteStart,adminRouteStart+2400);
assert.ok(adminRouteStart>=0&&adminRoute.includes('hasAdminPermission(admin,"people:delete")')&&adminRoute.includes("archiveAndPurgeAccount(env"),"administrator deletion must be authorized and use the shared archive-and-purge service");
assert.match(worker,/actorType:"system"/,"self-service deletion must use the shared purge service");
assert.match(worker,/actorType:"admin"/,"administrator deletion must use the shared purge service");

console.log("Account deletion diagnostics and UI mapping: PASS");
