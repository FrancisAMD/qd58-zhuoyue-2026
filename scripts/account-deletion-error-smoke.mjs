import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
assert.match(app, /deletion_ledger_unavailable/);
assert.match(app, /账号删除安全台账暂时不可用/);
console.log("Account deletion UI error mapping: PASS");
