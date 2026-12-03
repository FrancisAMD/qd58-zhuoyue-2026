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
console.log("Account deletion diagnostics and UI mapping: PASS");
