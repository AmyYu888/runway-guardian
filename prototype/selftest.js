// Unit test for the deterministic analysis using SYNTHETIC rows (not Seapoint data).
// Run: node selftest.js
import assert from "node:assert/strict";
import * as A from "./analysis.js";

const tx = [];
const add = (date, amount, merchant, cat) =>
  tx.push({ id: "t" + tx.length, created_at: date, amount: { value: amount }, merchant: { name: merchant }, category: cat });

for (const m of ["2026-06", "2026-07", "2026-08", "2026-09"]) {
  add(m + "-03", -4000, "CloudCo", "Cloud");
  add(m + "-05", -12000, "Payroll", "Salaries");
  add(m + "-10", 3000, "Customer", "Revenue");
  for (let i = 0; i < 4; i++) add(m + "-1" + i, -120, "Cafe", "Meals");
}
add("2026-09-20", -3000, "CloudCo", "Cloud");
add("2026-09-21", -2500, "DesignTool", "Software");
add("2026-09-22", -2500, "DesignTool", "Software");

const rows = A.normalise({ data: { items: tx } }, { date_field: "created_at", amount_field: "amount", vendor_field: "merchant", category_field: "category" });
const h = A.healthCheck(rows, { cashBalance: 150000, today: new Date("2026-10-20") });

assert.equal(rows.length, 31);
assert.equal(h.metrics.monthlySpend, 24480);
assert.ok(h.findings.some((f) => f.title.startsWith("Total spending up") && f.risk === "High"));
assert.ok(h.findings.some((f) => f.title === "CloudCo spend up 75%"));
assert.ok(h.findings.some((f) => f.title.startsWith("Possible duplicate payment to DesignTool")));
assert.ok(!h.findings.some((f) => f.title.includes("Cafe")), "small recurring payments must not be flagged as duplicates");
assert.ok(h.findings.some((f) => f.title.startsWith("Estimated runway")));

const sc = A.scenario(rows, { cashBalance: 150000, spendChangePct: -10, today: new Date("2026-10-20") });
assert.ok(sc.hypothetical && sc.newRunwayMonths > h.metrics.runwayMonths);

console.log(`✓ ${h.findings.length} findings, runway ${h.metrics.runwayMonths} mo, all assertions passed`);
