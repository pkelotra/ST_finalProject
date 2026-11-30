#!/usr/bin/env node
// Builds reports/summary.json + reports/summary.md from Playwright's JSON reporter output.
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "reports");
const results = JSON.parse(fs.readFileSync(path.join(dir, "results.json"), "utf8"));

const rows = [];
function walk(suite, file) {
  const f = suite.file ?? file;
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) {
      const last = t.results.at(-1) ?? {};
      const id = (spec.title.match(/^(TC-[A-Za-z0-9-]+)/) ?? [])[1] ?? spec.title;
      rows.push({
        id,
        title: spec.title.replace(/^TC-[A-Za-z0-9-]+\s*/, ""),
        file: f,
        browser: t.projectName,
        status: last.status === "passed" ? "passed" : last.status === "skipped" ? "skipped" : "failed",
        durationMs: last.duration ?? 0,
        bugs: (t.annotations ?? []).filter((a) => a.type === "bug").map((a) => a.description),
        error: (last.error?.message ?? "").replace(/\u001b\[[0-9;]*m/g, "").split("\n")[0].slice(0, 160),
      });
    }
  }
  for (const s of suite.suites ?? []) walk(s, f);
}
results.suites.forEach((s) => walk(s));

const browsers = [...new Set(rows.map((r) => r.browser))];
const files = [...new Set(rows.map((r) => r.file))];
const pct = (p, n) => (n ? ((100 * p) / n).toFixed(1) + "%" : "-");
const count = (rs) => ({
  total: rs.length,
  passed: rs.filter((r) => r.status === "passed").length,
  failed: rs.filter((r) => r.status === "failed").length,
  skipped: rs.filter((r) => r.status === "skipped").length,
});

const overall = count(rows);
const perBrowser = Object.fromEntries(browsers.map((b) => [b, count(rows.filter((r) => r.browser === b))]));
const perFile = Object.fromEntries(
  files.map((f) => [f, Object.fromEntries(browsers.map((b) => [b, count(rows.filter((r) => r.file === f && r.browser === b))]))]),
);

const byId = new Map();
for (const r of rows) {
  const e = byId.get(r.id) ?? { id: r.id, title: r.title, file: r.file, bugs: new Set(), results: {} };
  e.results[r.browser] = r.status;
  r.bugs.forEach((b) => e.bugs.add(b));
  byId.set(r.id, e);
}
const cases = [...byId.values()].map((e) => ({ ...e, bugs: [...e.bugs] }));

const summary = {
  generatedAt: new Date().toISOString(),
  startTime: results.stats?.startTime,
  wallClockMs: results.stats?.duration,
  overall,
  perBrowser,
  perFile,
  cases,
  failures: rows.filter((r) => r.status === "failed"),
};
fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 2));

let md = `# Test execution summary\n\n`;
md += `| Browser | Total | Passed | Failed | Pass rate |\n|---|---|---|---|---|\n`;
for (const [b, c] of Object.entries(perBrowser)) md += `| ${b} | ${c.total} | ${c.passed} | ${c.failed} | ${pct(c.passed, c.total)} |\n`;
md += `| **All** | **${overall.total}** | **${overall.passed}** | **${overall.failed}** | **${pct(overall.passed, overall.total)}** |\n\n`;
md += `| Spec | ${browsers.map((b) => `${b} (pass/total)`).join(" | ")} |\n|---|${browsers.map(() => "---").join("|")}|\n`;
for (const [f, per] of Object.entries(perFile)) md += `| ${f} | ${browsers.map((b) => `${per[b].passed}/${per[b].total}`).join(" | ")} |\n`;
// Per-case results, grouped by area (one table per spec file).
const areas = {
  "01-auth": "Authentication and registration",
  "02-form-validation": "Form validation",
  "03-flows-crud": "Flow management",
  "04-settings-crud": "Projects, variables and API keys",
  "05-critical-workflow": "Critical workflow",
  "06-bypass-testing": "Bypass testing",
  "07-session-data": "Session-data testing",
  "08-network-failures": "Network failures",
};
md += `\n### Results per test case\n`;
const areaOf = (f) => areas[path.basename(f).replace(/\.spec\.ts$/, "")] ?? path.basename(f);
for (const f of files) {
  md += `\n#### ${areaOf(f)}\n\n| ID | Test case | ${browsers.join(" | ")} | Bug |\n|---|---|${browsers.map(() => "---").join("|")}|---|\n`;
  for (const c of cases.filter((c) => c.file === f))
    md += `| ${c.id} | ${c.title} | ${browsers.map((b) => (c.results[b] === "passed" ? "PASS" : c.results[b] === "failed" ? "**FAIL**" : "-")).join(" | ")} | ${c.bugs.join("; ") || "-"} |\n`;
}
fs.writeFileSync(path.join(dir, "summary.md"), md);
console.log(md.split("\n").slice(0, 12).join("\n"));
