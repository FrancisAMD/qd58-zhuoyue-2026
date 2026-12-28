import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";

const APP_ORIGIN = "https://58er.eon21.space";
const PII_TOKEN = "13800000000";

const summaryRow = {
  totalAccounts: "391",
  completedProfiles: "351",
  consentedProfiles: "351",
  completedRegistrations: "351"
};
const gradeRows = [
  { grade: "大一", count: 277 },
  { grade: "大二", count: 51 },
  { grade: "大三", count: 17 },
  { grade: "大四", count: 3 },
  { grade: "已毕业", count: 2 },
  { grade: "研究生", count: 1 }
];
const universityRows = [
  { name: "山东大学", nameEn: "Shandong University", category: "mainland", count: 32 },
  { name: "武汉大学", nameEn: "Wuhan University", category: "mainland", count: 17 },
  { name: "中国海洋大学", nameEn: "Ocean University of China", category: "mainland", count: 15 },
  { name: "", nameEn: null, category: "mainland", count: 9 },
  { name: "不计入的空记录", nameEn: null, category: "mainland", count: 0 }
];
const regionRow = { regionCount: 25 };

function makeReportDb() {
  const state = { statements: [] };
  const DB = {
    prepare(sql) {
      const statement = {
        sql,
        bindings: [],
        bind(...values) {
          this.bindings = values;
          return this;
        }
      };
      return statement;
    },
    async batch(statements) {
      state.statements.push(...statements.map(statement => ({
        sql: statement.sql,
        bindings: [...(statement.bindings || [])]
      })));
      return statements.map(statement => {
        const sql = statement.sql;
        if (sql.includes("AS totalAccounts")) return { results: [summaryRow] };
        if (sql.includes("AS grade,COUNT(*) AS count")) return { results: gradeRows };
        if (sql.includes("uni.canonical_name AS name")) return { results: universityRows };
        if (sql.includes("AS regionCount")) return { results: [regionRow] };
        throw new Error("Unexpected report query: " + sql);
      });
    }
  };
  return { DB, state };
}

function reportRequest(headers = { origin: APP_ORIGIN }) {
  return new Request("https://api.58er.eon21.space/api/report", { method: "GET", headers });
}

const { DB, state } = makeReportDb();
const response = await worker.fetch(reportRequest(), { APP_ORIGIN, DB });
assert.equal(response.status, 200);
assert.equal(response.headers.get("access-control-allow-origin"), APP_ORIGIN);
assert.equal(response.headers.get("cache-control"), "no-store");
assert.match(response.headers.get("content-type") || "", /^application\/json/);
const body = await response.json();

assert.equal(body.totalAccounts, 391);
assert.equal(body.completedProfiles, 351);
assert.equal(body.consentedProfiles, 351);
assert.equal(body.completedRegistrations, 351);
assert.equal(body.universityCount, 3, "empty names and zero counts are excluded from the ranking");
assert.equal(body.regionCount, 25);
assert.ok(!Number.isNaN(Date.parse(body.generatedAt)), "generatedAt must be an ISO timestamp");
assert.deepEqual(body.gradeBreakdown, gradeRows);
assert.deepEqual(body.universityRanking.map(item => [item.name, item.count]), [
  ["山东大学", 32],
  ["武汉大学", 17],
  ["中国海洋大学", 15]
]);
assert.deepEqual(Object.keys(body).sort(), [
  "completedProfiles",
  "completedRegistrations",
  "consentedProfiles",
  "generatedAt",
  "gradeBreakdown",
  "regionCount",
  "totalAccounts",
  "universityCount",
  "universityRanking"
]);
for (const row of body.universityRanking) {
  assert.deepEqual(Object.keys(row).sort(), ["category", "count", "name", "nameEn"]);
}
for (const row of body.gradeBreakdown) {
  assert.deepEqual(Object.keys(row).sort(), ["count", "grade"]);
}

assert.equal(state.statements.length, 4, "the public report should read D1 in one four-statement batch");
for (const statement of state.statements) {
  assert.match(statement.sql, /deleted_at=''/, "every report query must ignore deleted accounts");
  assert.deepEqual(statement.bindings, [], "the public report must not accept caller-controlled SQL bindings");
}
for (const statement of state.statements.slice(1)) {
  assert.match(statement.sql, /consent_given=1/, "aggregates must only count consenting users");
  assert.match(statement.sql, /university_id IS NOT NULL/, "aggregates must only count completed university registrations");
}
assert.match(state.statements[0].sql, /AS consentedProfiles/, "summary must include the consented record count");
assert.doesNotMatch(JSON.stringify(body), new RegExp(PII_TOKEN), "report must never include row-level personal data");

const noOrigin = await worker.fetch(reportRequest({}), { APP_ORIGIN, DB: makeReportDb().DB });
assert.equal(noOrigin.status, 200, "the public aggregate report must remain available without an Origin header");

const foreignDb = makeReportDb();
const foreign = await worker.fetch(reportRequest({ origin: "https://evil.example" }), { APP_ORIGIN, DB: foreignDb.DB });
assert.equal(foreign.status, 403);
assert.equal((await foreign.json()).error, "origin_forbidden");
assert.equal(foreignDb.state.statements.length, 0, "untrusted origins must not reach D1");

const failingDb = {
  prepare() { return { bind() { return this; } }; },
  async batch() { throw new Error("D1 unavailable at secret-host"); }
};
const failed = await worker.fetch(reportRequest(), { APP_ORIGIN, DB: failingDb });
assert.equal(failed.status, 503);
const failedBody = await failed.json();
assert.equal(failedBody.error, "report_unavailable");
assert.doesNotMatch(JSON.stringify(failedBody), /secret-host|D1 unavailable/);

const emptyDb = {
  prepare(sql) { return { sql, bind() { return this; } }; },
  async batch(statements) {
    return statements.map(statement => {
      if (statement.sql.includes("AS totalAccounts")) {
        return { results: [{ totalAccounts: 0, completedProfiles: 0, consentedProfiles: 0, completedRegistrations: 0 }] };
      }
      if (statement.sql.includes("uni.canonical_name AS name")) return { results: [] };
      if (statement.sql.includes("AS regionCount")) return { results: [{ regionCount: 0 }] };
      return { results: [] };
    });
  }
};
const empty = await worker.fetch(reportRequest(), { APP_ORIGIN, DB: emptyDb });
assert.equal(empty.status, 200);
const emptyBody = await empty.json();
assert.equal(emptyBody.completedRegistrations, 0);
assert.equal(emptyBody.universityCount, 0);
assert.equal(emptyBody.universityRanking.length, 0);
assert.equal(emptyBody.regionCount, 0);

// Static checks for the standalone page wiring.
const root = new URL("../../", import.meta.url);
const html = readFileSync(new URL("report.html", root), "utf8");
const css = readFileSync(new URL("report.css", root), "utf8");
const js = readFileSync(new URL("report.js", root), "utf8");
assert.match(html, /<script src="theme\.js\?v=[^"]+"[^>]*><\/script>/, "report must follow the shared color scheme");
assert.match(html, /href="style\.css\?v=[^"]+"/, "report must reuse the site stylesheet");
assert.match(html, /href="typography\.css\?v=20261216-font-subset-v1"/, "report must load the shared typography system");
assert.match(html, /href="report\.css\?v=20261228-report-v1"/);
assert.match(html, /src="report\.js\?v=20261228-report-v1"/);
for (const id of ["reportRegistered", "reportAccounts", "reportConsented", "reportUniversities", "reportRegions", "reportGradeBar", "reportGradeLegend", "reportRankList", "reportRefresh", "reportError", "reportRetry"]) {
  assert.ok(html.includes(`id="${id}"`), `report.html must provide #${id}`);
}
assert.doesNotMatch(html, />\s*351\s*</, "the headline figure must come from the live API, not static HTML");
assert.match(js, /https:\/\/api\.58er\.eon21\.space\/api\/report/, "report.js must read the public aggregate endpoint");
assert.match(js, /const POLL_MS = 60000/, "report must poll once a minute");
assert.match(js, /document\.visibilityState === "visible"/, "polling must pause while the tab is hidden");
assert.match(js, /cache: "no-store"/, "report requests must bypass browser caching");
assert.match(js, /prefers-reduced-motion: reduce/, "report must honor reduced motion");
assert.match(js, /IntersectionObserver/, "ranking rows should reveal as they scroll into view");
assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML/, "API values must be rendered with DOM text nodes");
assert.match(css, /:root\[data-theme="dark"\] body\.report-page/, "report needs explicit dark theme tokens");
assert.match(css, /@media\(prefers-reduced-motion:reduce\)/, "report needs a reduced-motion fallback");
assert.match(css, /\.report-rank-list\{[\s\S]*?columns:3;/, "desktop ranking uses three balanced columns");

console.log("Report API smoke tests: PASS (aggregate schema, privacy filters, CORS, batching, error handling and page wiring).");
