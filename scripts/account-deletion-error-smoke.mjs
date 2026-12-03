import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const wrangler = await readFile(new URL("../backend/wrangler.toml", import.meta.url), "utf8");
const worker = await readFile(new URL("../backend/src/worker.js", import.meta.url), "utf8");
assert.match(app, /deletion_ledger_unavailable/);
assert.match(app, /账号删除安全台账 R2 写入或读取失败/);
assert.match(app, /deletion_ledger_binding_missing/);
assert.match(app, /account_delete_failed/);
assert.ok(wrangler.includes(`binding = "DELETE_LEDGER"
bucket_name = "qd58-account-deletion-ledger"`));
assert.match(worker, /deletionStage="verify_sms_code"[\s\S]*?deletionStage="write_deletion_ledger"[\s\S]*?deletionStage="d1_anonymization_batch"/);
assert.match(worker, /internalFailure\?500/);
assert.match(worker, /Account deletion failed/);
const adminRouteStart=worker.indexOf("const adminPersonDeleteMatch");
const adminRoute=worker.slice(adminRouteStart,adminRouteStart+2400);
assert.ok(adminRouteStart>=0&&adminRoute.includes('hasAdminPermission(admin,"people:delete")')&&adminRoute.includes("archiveAndPurgeAccount(env"),"administrator deletion must be authorized and use the shared archive-and-purge service");
assert.match(worker,/actorType:"system"/,"self-service deletion must use the shared purge service");
assert.match(worker,/actorType:"admin"/,"administrator deletion must use the shared purge service");

console.log("Account deletion diagnostics and UI mapping: PASS");
