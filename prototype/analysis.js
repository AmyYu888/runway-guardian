// Deterministic financial analysis. No LLM here: every number shown to the user comes from this file.

// ---- Configurable detection rules (risk levels are decided ONLY by these) ----
export const RULES = {
  totalSpendIncrease: { mediumPct: 15, highPct: 30 },
  vendorIncrease: { mediumPct: 25, highPct: 50, minAbsChange: 500 },
  newVendor: { minAmount: 1000, risk: "Low" },
  duplicate: { windowDays: 3, minAmount: 200, recentMonths: 3, risk: "Medium" },
  largeTransaction: { multipleOfMedian: 5, minAmount: 1000, risk: "Low" },
  runway: { highMonths: 6, mediumMonths: 12 },
  burnMonths: 3, // months averaged for burn rate
};

// ---- Record extraction from arbitrary MCP JSON ----
export function getPath(obj, path) {
  if (!path) return obj;
  return String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function extractRecords(data, arrayPath) {
  if (arrayPath) { const a = getPath(data, arrayPath); return Array.isArray(a) ? a : []; }
  if (Array.isArray(data)) return data;
  // Find the largest array of objects anywhere in the payload.
  let best = [];
  const walk = (o, depth) => {
    if (!o || typeof o !== "object" || depth > 5) return;
    if (Array.isArray(o)) {
      if (o.length > best.length && o.some((x) => x && typeof x === "object")) best = o;
      o.forEach((x) => walk(x, depth + 1));
    } else Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  walk(data, 0);
  return best;
}

export function parseAmount(v) {
  if (v == null) return NaN;
  if (typeof v === "number") return v;
  if (typeof v === "object") return parseAmount(v.value ?? v.amount ?? v.units);
  const s = String(v).replace(/[£$€,\s]/g, "");
  const neg = /^\(.*\)$/.test(s);
  const n = parseFloat(s.replace(/[()]/g, ""));
  return neg ? -n : n;
}

const toDate = (v) => {
  if (v == null) return null;
  const d = typeof v === "number" ? new Date(v > 1e12 ? v : v * 1000) : new Date(v);
  return isNaN(d) ? null : d.toISOString().slice(0, 10);
};

/**
 * mapping: { array_path?, id_field?, date_field, amount_field, vendor_field?, category_field?,
 *            description_field?, minor_units?: bool, outflow_is_negative?: bool (default true),
 *            direction_field?, outflow_value? }
 * Returns normalised rows: { id, date, month, amount (signed: outflow < 0), vendor, category, description }
 */
export function normalise(data, m) {
  const recs = extractRecords(data, m.array_path);
  const rows = [];
  recs.forEach((r, i) => {
    let amt = parseAmount(getPath(r, m.amount_field));
    const date = toDate(getPath(r, m.date_field));
    if (!isFinite(amt) || !date) return;
    if (m.minor_units) amt = amt / 100;
    if (m.direction_field) {
      const isOut = String(getPath(r, m.direction_field)).toLowerCase() === String(m.outflow_value ?? "debit").toLowerCase();
      amt = isOut ? -Math.abs(amt) : Math.abs(amt);
    } else if (m.outflow_is_negative === false) {
      amt = -amt; // source lists spend as positive numbers
    }
    rows.push({
      id: String(getPath(r, m.id_field || "id") ?? `row${i}`),
      date, month: date.slice(0, 7), amount: round(amt),
      vendor: (m.vendor_field && str(getPath(r, m.vendor_field))) || "Unknown",
      category: (m.category_field && str(getPath(r, m.category_field))) || "Uncategorised",
      description: m.description_field ? str(getPath(r, m.description_field)).slice(0, 120) : "",
    });
  });
  return rows;
}
const str = (v) => (v == null ? "" : typeof v === "object" ? (v.name ?? v.label ?? JSON.stringify(v)) : String(v));
const round = (n) => Math.round(n * 100) / 100;
const pct = (a, b) => (b === 0 ? null : round(((a - b) / Math.abs(b)) * 100));

// ---- Core metrics ----
export function monthly(rows) {
  const by = {};
  for (const r of rows) {
    const m = (by[r.month] ||= { month: r.month, spend: 0, income: 0, count: 0 });
    if (r.amount < 0) m.spend += -r.amount; else m.income += r.amount;
    m.count++;
  }
  return Object.values(by).sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ ...m, spend: round(m.spend), income: round(m.income), netBurn: round(m.spend - m.income) }));
}

// Months considered "complete": drop the current calendar month if present (partial).
export function completeMonths(rows, today = new Date()) {
  const cur = today.toISOString().slice(0, 7);
  const ms = monthly(rows);
  const partial = ms.find((m) => m.month === cur) || null;
  return { complete: ms.filter((m) => m.month !== cur), partial };
}

export function groupSpend(rows, key, month) {
  const g = {};
  for (const r of rows) if (r.amount < 0 && (!month || r.month === month)) {
    const k = r[key];
    (g[k] ||= { [key]: k, spend: 0, count: 0, ids: [] });
    g[k].spend += -r.amount; g[k].count++; if (g[k].ids.length < 5) g[k].ids.push(r.id);
  }
  return Object.values(g).map((x) => ({ ...x, spend: round(x.spend) })).sort((a, b) => b.spend - a.spend);
}

export function burnAndRunway(rows, cashBalance, today) {
  const { complete } = completeMonths(rows, today);
  const last = complete.slice(-RULES.burnMonths);
  if (!last.length) return { available: false, reason: "No complete months of transactions" };
  const avgNetBurn = round(last.reduce((s, m) => s + m.netBurn, 0) / last.length);
  const avgSpend = round(last.reduce((s, m) => s + m.spend, 0) / last.length);
  const out = { available: true, months: last.map((m) => m.month), avgSpend, avgNetBurn, cashBalance: cashBalance ?? null };
  if (cashBalance == null || !isFinite(cashBalance)) { out.runwayMonths = null; out.runwayNote = "Cash balance not available"; }
  else if (avgNetBurn <= 0) { out.runwayMonths = null; out.runwayNote = "Cash-flow positive (net burn ≤ 0); runway not limited by burn"; }
  else out.runwayMonths = round(cashBalance / avgNetBurn);
  return out;
}

export function findDuplicates(rows) {
  const D = RULES.duplicate;
  const months = [...new Set(rows.map((r) => r.month))].sort().slice(-D.recentMonths);
  const out = rows.filter((r) => r.amount <= -D.minAmount && months.includes(r.month)).sort((a, b) => a.date.localeCompare(b.date));
  const dups = [], used = new Set();
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j];
    const days = (new Date(b.date) - new Date(a.date)) / 864e5;
    if (days > RULES.duplicate.windowDays) break;
    if (a.vendor === b.vendor && a.vendor !== "Unknown" && a.amount === b.amount && !used.has(a.id) && !used.has(b.id)) {
      dups.push([a, b]); used.add(a.id); used.add(b.id);
    }
  }
  return dups.sort((x, y) => x[0].amount - y[0].amount);
}

// ---- Rule engine → findings ----
const money = (n, cur = "£") => `${n < 0 ? "-" : ""}${cur}${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function healthCheck(rows, { cashBalance = null, currency = "£", today = new Date() } = {}) {
  const findings = [];
  const { complete, partial } = completeMonths(rows, today);
  const months = complete.map((m) => m.month);
  const [prev, cur] = complete.slice(-2);

  if (prev && cur) {
    // 1. Total spend change
    const ch = pct(cur.spend, prev.spend);
    const R = RULES.totalSpendIncrease;
    if (ch !== null && ch >= R.mediumPct) findings.push({
      title: `Total spending up ${ch}% in ${cur.month}`,
      risk: ch >= R.highPct ? "High" : "Medium",
      rule: `total spend increase ≥ ${R.mediumPct}% (Medium) / ≥ ${R.highPct}% (High)`,
      evidence: [`${prev.month}: ${money(prev.spend, currency)} (${prev.count} txns)`, `${cur.month}: ${money(cur.spend, currency)} (${cur.count} txns)`],
      why: "Sustained higher spending shortens your cash runway.",
      action: "Review the vendors driving the increase (see vendor findings) and confirm the spend was planned.",
    });

    // 2. Vendor-level changes and new vendors
    const pv = Object.fromEntries(groupSpend(rows, "vendor", prev.month).map((v) => [v.vendor, v]));
    const V = RULES.vendorIncrease, N = RULES.newVendor;
    for (const v of groupSpend(rows, "vendor", cur.month)) {
      const before = pv[v.vendor];
      if (!before) {
        if (v.spend >= N.minAmount && months.length >= 2) findings.push({
          title: `New vendor: ${v.vendor}`, risk: N.risk,
          rule: `vendor with no spend in ${prev.month} and ≥ ${money(N.minAmount, currency)} in ${cur.month}`,
          evidence: [`${cur.month}: ${money(v.spend, currency)} across ${v.count} txns`], refs: v.ids,
          why: "New recurring costs can quietly add to monthly burn.",
          action: "Confirm this vendor was approved and whether it is a one-off or recurring cost.",
        });
        continue;
      }
      const d = v.spend - before.spend, p = pct(v.spend, before.spend);
      if (d >= V.minAbsChange && p >= V.mediumPct) findings.push({
        title: `${v.vendor} spend up ${p}%`, risk: p >= V.highPct ? "High" : "Medium",
        rule: `vendor increase ≥ ${V.mediumPct}% and ≥ ${money(V.minAbsChange, currency)} (High if ≥ ${V.highPct}%)`,
        evidence: [`${prev.month}: ${money(before.spend, currency)}`, `${cur.month}: ${money(v.spend, currency)} (+${money(d, currency)})`], refs: v.ids,
        why: "An unexpected jump in a vendor's cost may indicate price changes, extra usage or billing errors.",
        action: `Review recent ${v.vendor} invoices and usage.`,
      });
    }
  }

  // 3. Possible duplicates
  for (const [a, b] of findDuplicates(rows).slice(0, 5)) findings.push({
    title: `Possible duplicate payment to ${a.vendor}`, risk: RULES.duplicate.risk,
    rule: `same vendor and amount within ${RULES.duplicate.windowDays} days`,
    evidence: [`${a.date} ${money(-a.amount, currency)} (${a.id})`, `${b.date} ${money(-b.amount, currency)} (${b.id})`], refs: [a.id, b.id],
    why: "This is unusual, not a confirmed error — it may be a legitimate repeat charge.",
    action: "Check both invoices; request a refund only if the charge is confirmed as duplicated.",
  });

  // 4. Unusually large transactions
  const outs = rows.filter((r) => r.amount < 0).map((r) => -r.amount).sort((a, b) => a - b);
  if (outs.length >= 10) {
    const median = outs[Math.floor(outs.length / 2)];
    const L = RULES.largeTransaction;
    const recent = new Set(months.slice(-2).concat(partial ? [partial.month] : []));
    // Skip recurring payments: only flag if the vendor had no earlier payment, or this one is >= 2x its previous max.
    const priorMax = (r) => Math.max(0, ...rows.filter((x) => x.vendor === r.vendor && x.amount < 0 && x.date < r.date).map((x) => -x.amount));
    rows.filter((r) => r.amount < 0 && recent.has(r.month) && -r.amount >= Math.max(L.minAmount, median * L.multipleOfMedian)
      && (priorMax(r) === 0 || -r.amount >= 2 * priorMax(r)))
      .sort((a, b) => a.amount - b.amount).slice(0, 3).forEach((r) => findings.push({
        title: `Unusually large payment: ${r.vendor}`, risk: L.risk,
        rule: `≥ ${L.multipleOfMedian}× median outflow (${money(median, currency)}) ≥ ${money(L.minAmount, currency)}, and new vendor or ≥ 2× its previous max`,
        evidence: [`${r.date} ${money(-r.amount, currency)} (${r.id}) ${r.description ? "— " + r.description : ""}`], refs: [r.id],
        why: "Large one-off payments materially affect cash position.",
        action: "Confirm the payment was expected and correctly categorised.",
      }));
  }

  // 5. Runway
  const br = burnAndRunway(rows, cashBalance, today);
  if (br.available && br.runwayMonths != null) {
    const R = RULES.runway;
    const risk = br.runwayMonths < R.highMonths ? "High" : br.runwayMonths < R.mediumMonths ? "Medium" : "Low";
    findings.push({
      title: `Estimated runway: ${br.runwayMonths} months`, risk,
      rule: `runway < ${R.highMonths} mo = High, < ${R.mediumMonths} mo = Medium, else Low`,
      evidence: [`Cash balance: ${money(cashBalance, currency)}`, `Avg net burn (${br.months.join(", ")}): ${money(br.avgNetBurn, currency)}/mo`],
      why: "Runway is how long current cash lasts at the recent burn rate.",
      action: risk === "Low" ? "No action needed; keep monitoring monthly." : "Prioritise cost review and plan financing early.",
    });
  }

  const order = { High: 0, Medium: 1, Low: 2 };
  findings.sort((a, b) => order[a.risk] - order[b.risk]);
  return {
    findings,
    metrics: {
      cashBalance, currency,
      lastCompleteMonth: cur?.month ?? null,
      monthlySpend: cur?.spend ?? null,
      monthlyNetBurn: br.available ? br.avgNetBurn : null,
      runwayMonths: br.runwayMonths ?? null,
      runwayNote: br.runwayNote ?? br.reason ?? null,
      months: complete, partialMonth: partial,
      transactionsAnalysed: rows.length,
    },
  };
}

// What-if: hypothetical scenario, clearly labelled.
export function scenario(rows, { cashBalance, spendChangePct = 0, today } = {}) {
  const br = burnAndRunway(rows, cashBalance, today);
  if (!br.available) return { available: false, reason: br.reason };
  const newSpend = round(br.avgSpend * (1 + spendChangePct / 100));
  const newBurn = round(br.avgNetBurn + (newSpend - br.avgSpend));
  return {
    hypothetical: true, baseline: br, spendChangePct, newAvgSpend: newSpend, newAvgNetBurn: newBurn,
    newRunwayMonths: cashBalance != null && newBurn > 0 ? round(cashBalance / newBurn) : null,
  };
}
