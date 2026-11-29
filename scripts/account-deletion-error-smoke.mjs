import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");\nconst wrangler = await readFile(new URL("../backend/wrangler.toml", import.meta.url), "utf8");
assert.match(app, /deletion_ledger_unavailable/);
assert.match(app, /账号删除安全台账 R2 写入或读取失败/);\nassert.match(app, /deletion_ledger_binding_missing/);\nassert.match(wrangler, /binding = "DELETE_LEDGER"[\\s\\S]*?bucket_name = "qd58-account-deletion-ledger"/);
console.log("Account deletion UI error mapping: PASS");
