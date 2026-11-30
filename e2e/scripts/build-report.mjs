#!/usr/bin/env node
// docs/report.md + reports/summary.md + docs/architecture.svg  ->  docs/report.html + docs/report.pdf
import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const docs = path.join(root, "docs");
const summaryPath = path.join(root, "e2e", "reports", "summary.md");

let md = fs.readFileSync(path.join(docs, "report.md"), "utf8");
const summary = fs.existsSync(summaryPath)
  ? fs.readFileSync(summaryPath, "utf8").replace(/^# .*\n/, "")
  : "_Run `npm test && npm run summary` first._";
md = md.replace("<!-- RESULTS -->", summary).replace("<!-- DATE -->", new Date().toISOString().slice(0, 10));

// Inline every docs/*.svg image as a numbered figure, using its alt text as the caption.
let fig = 0;
let body = marked.parse(md).replace(/<p><img src="([\w-]+\.svg)" alt="([^"]*)"[^>]*><\/p>/g, (_, file, alt) => {
  const svg = fs.readFileSync(path.join(docs, file), "utf8");
  return `<figure>${svg}<figcaption>Figure ${++fig}: ${alt}</figcaption></figure>`;
});

const cover = `<section class="cover">
  <div class="cover-top">
    <div class="cover-course">CSE731 · Software Testing</div>
    <h1 class="cover-title">Software Testing Course<br>Final Project</h1>
    <div class="cover-rule"></div>
    <div class="cover-sub">End-to-end functional testing of Langflow 1.13.4</div>
    <div class="cover-desc">Playwright · PostgreSQL · bypass, session-data and network-failure testing</div>
  </div>
  <div class="cover-team">
    <div class="cover-label">Team members</div>
    <table class="cover-table">
      <tr><th>Name</th><th>Roll number</th></tr>
      <tr><td>Pranay Kelotra</td><td>IMT2023563</td></tr>
      <tr><td>Siddharth Anil</td><td>IMT2023503</td></tr>
    </table>
  </div>
  <div class="cover-foot">${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</div>
</section>`;
body = body.replace(/<strong>FAIL<\/strong>/g, '<span class="fail">FAIL</span>').replace(/<td>PASS<\/td>/g, '<td class="pass">PASS</td>');

const html = `<!doctype html><html><head><meta charset="utf-8"><title>CSE731 Final Project – Langflow E2E Testing</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; font-size: 10pt; line-height: 1.45; color: #111827; }
  h1 { font-size: 20pt; margin: 0 0 4pt; } h2 { font-size: 14pt; border-bottom: 1.5px solid #1f2937; padding-bottom: 3pt; margin-top: 18pt; }
  h3 { font-size: 11.5pt; margin: 14pt 0 4pt; color: #1e3a8a; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 8.6pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; } th, td { border: 1px solid #cbd5e1; padding: 3pt 5pt; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; } code { font-size: 8.6pt; background: #f1f5f9; padding: 0 2px; border-radius: 2px; }
  pre { background: #f8fafc; border: 1px solid #e2e8f0; padding: 6pt; font-size: 8.3pt; white-space: pre-wrap; page-break-inside: avoid; }
  pre code { background: none; } figure { margin: 8pt 0; page-break-inside: avoid; } figure svg { width: 100%; height: auto; }
  figcaption { text-align: center; font-size: 8.5pt; color: #475569; } hr { border: 0; border-top: 1px solid #e2e8f0; }
  td:first-child { white-space: nowrap; }
  .page-break { page-break-before: always; } h4 { font-size: 10.5pt; margin: 12pt 0 3pt; color: #334155; }
  .cover { box-sizing: border-box; height: 258mm; display: flex; flex-direction: column; justify-content: space-between; page-break-after: always; padding-top: 30mm; }
  .cover-course { font-size: 11pt; letter-spacing: .14em; text-transform: uppercase; color: #1e3a8a; font-weight: 700; }
  .cover-title { font-size: 34pt; line-height: 1.15; margin: 10pt 0 0; color: #0f172a; }
  .cover-rule { width: 70mm; height: 4px; background: #1e3a8a; margin: 18pt 0; }
  .cover-sub { font-size: 15pt; color: #1f2937; } .cover-desc { font-size: 10.5pt; color: #64748b; margin-top: 6pt; }
  .cover-label { font-size: 10pt; letter-spacing: .12em; text-transform: uppercase; color: #475569; font-weight: 700; margin-bottom: 6pt; }
  table.cover-table { width: 110mm; font-size: 12pt; } table.cover-table th, table.cover-table td { padding: 6pt 10pt; }
  .cover-foot { font-size: 10pt; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 6pt; }
  .fail { color: #b91c1c; font-weight: 700; } .pass { color: #15803d; } h3 + ul { margin-top: 2pt; }
</style></head><body>${cover}${body}</body></html>`;

fs.writeFileSync(path.join(docs, "report.html"), html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
await page.pdf({
  path: path.join(docs, "report.pdf"), format: "A4", printBackground: true,
  displayHeaderFooter: true, headerTemplate: "<span></span>",
  footerTemplate: '<div style="font-size:8px;width:100%;text-align:center;color:#64748b">CSE731 Final Project · Langflow E2E testing · page <span class="pageNumber"></span>/<span class="totalPages"></span></div>',
  margin: { top: "16mm", bottom: "16mm", left: "14mm", right: "14mm" },
});
await browser.close();
console.log("wrote docs/report.html and docs/report.pdf");
