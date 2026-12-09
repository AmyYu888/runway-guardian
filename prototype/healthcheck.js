// Deterministic Financial Health Check built on Seapoint MCP's server-side aggregation.
// Fixed MCP queries + coded rules. The LLM is NOT involved in any number here.
// Burn/runway follow seapoint://finance/methodology/burn-rate and /runway.
import { RULES, findDuplicates } from "./analysis.js";

const NON_SETTLING = ["FAILED", "CANCELLED", "FULL_REVERSAL"];
const REFUND_TYPES = ["REFUND", "CARD_REFUND", "CARD_CHARGEBACK"];
const r2 = (n) => Math.round(n * 100) / 100;
const pct = (a, b) => (b ? r2(((a - b) / Math.abs(b)) * 100) : null);
const ym = (d) => String(d).slice(0, 7);
const addMonths = (ymStr, k) => { const [y, m] = ymStr.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
const metric = (g, as) => g.metrics?.[as] ?? 0;

export async function pickOrganisation(mcp, trace) {
  const me = (await call(mcp, "get_current_user", {}, trace)).data;
  const orgs = (me.organisations || []).filter((o) => o.ai_access === "included");
  const want = process.env.SEAPOINT_ORG_ID;
  const org = orgs.find((o) => o.id === want) || orgs.find((o) => /hackathon/i.test(o.name)) || orgs[0];
  if (!org) throw new Error("No Seapoint organisation with AI access found for this user");
  return { org, orgs };
}

async function call(mcp, name, args, trace) {
  const res = await mcp.callTool(name, args);
  const d = res.data || {};
  trace.push({ kind: "mcp", tool: name, args, records: Array.isArray(d.data) ? d.data.length : 0, error: res.isError });
  if (res.isError) throw new Error(`${name}: ${res.text.slice(0, 300)}`);
  return res;
}

async function pageAll(mcp, name, args, trace, maxPages = 10) {
  const rows = []; let cursor; let pages = 0;
  do {
    const d = (await call(mcp, name, cursor ? { cursor, limit: 100 } : { ...args, limit: 100 }, trace)).data;
    rows.push(...(d.data || [])); cursor = d.has_more ? d.next_cursor : null; pages++;
  } while (cursor && pages < maxPages);
  return { rows, truncated: !!cursor };
}

export async function collect(mcp, today = new Date()) {
  if (mcp.snapshot) today = new Date(mcp.s.captured_at);
  const trace = [];
  const { org } = await pickOrganisation(mcp, trace);
  const O = { organisation_id: org.id };
  const curMonth = today.toISOString().slice(0, 7);
  const last = addMonths(curMonth, -1), prev = addMonths(curMonth, -2), start = addMonths(curMonth, -6);

  // Categories (names + capital-investment ids)
  const cats = (await pageAll(mcp, "query_categories", { ...O }, trace)).rows;
  const catName = Object.fromEntries(cats.map((c) => [c.id, c.leaf || c.name]));
  const capIds = cats.filter((c) => /capital investments/i.test(c.name)).map((c) => c.id);

  // Cash: BANKING → cash_position, INVESTMENT → total (reporting currency)
  const accounts = (await pageAll(mcp, "query_accounts", { ...O }, trace)).rows;
  let cash = 0, excluded = 0, currency = null;
  for (const a of accounts) {
    const rb = a.reporting_balance;
    if (!rb) { excluded++; continue; }
    currency ||= rb.currency;
    cash += Number(a.type === "INVESTMENT" ? rb.total : rb.cash_position) || 0;
  }

  // Monthly burn components (net mode, per methodology), last 6 months incl. current partial
  const burnWhere = {
    date: { gte: `${start}-01`, lt: `${addMonths(curMonth, 1)}-01` },
    not: { status: NON_SETTLING },
    or: [
      { direction: "debit" },
      { direction: "credit", type: REFUND_TYPES },
      capIds.length ? { direction: "credit", not: { category_id: capIds } } : { direction: "credit" },
    ],
  };
  const burnAgg = (await pageAll(mcp, "query_transactions", {
    ...O, where: burnWhere, include_excluded_from_runway: false,
    aggregate: { group_by: [{ field: "date", interval: "month" }, { field: "direction" }, { field: "type" }],
      metrics: [{ function: "sum", field: "reporting_amount", as: "total" }, { function: "count", as: "n" }] },
  }, trace)).rows;
  const months = {};
  let incomplete = false;
  for (const g of burnAgg) {
    const m = ym(g.group.date); const t = metric(g, "total");
    const M = (months[m] ||= { month: m, debits: 0, refunds: 0, revenue: 0, count: 0 });
    if (g.money?.total && g.money.total.complete === false) incomplete = true;
    if (g.group.direction === "debit") { M.debits += t; M.count += metric(g, "n"); }
    else if (REFUND_TYPES.includes(g.group.type)) M.refunds += t;
    else M.revenue += t;
  }
  const monthList = Object.values(months).sort((a, b) => a.month.localeCompare(b.month)).map((M) => ({
    ...M, debits: r2(M.debits), refunds: r2(M.refunds), revenue: r2(M.revenue),
    grossBurn: r2(M.debits - M.refunds), netBurn: r2(M.debits - M.refunds - M.revenue), partial: M.month === curMonth,
  }));

  // Spend by category and by vendor for the last two complete months (settled debits, runway view)
  const spendWhere = { date: { gte: `${prev}-01`, lt: `${curMonth}-01` }, direction: "debit", not: { status: NON_SETTLING } };
  const byKey = async (field) => (await pageAll(mcp, "query_transactions", {
    ...O, where: spendWhere, include_excluded_from_runway: false,
    aggregate: { group_by: [{ field: "date", interval: "month" }, { field }], metrics: [{ function: "sum", field: "reporting_amount", as: "spend" }, { function: "count", as: "n" }] },
  }, trace)).rows;
  const catAgg = await byKey("category_id");
  const venAgg = await byKey("participant_id");

  // Larger individual payments in the last 3 months (for duplicates, large payments, vendor names)
  const { rows: bigRows, truncated } = await pageAll(mcp, "query_transactions", {
    ...O, where: { date: { gte: `${addMonths(curMonth, -2)}-01` }, direction: "debit", not: { status: NON_SETTLING }, amount: { gte: RULES.duplicate.minAmount } },
    order_by: { field: "date", direction: "desc" },
  }, trace, 5);
  const venName = {};
  bigRows.forEach((t) => { if (t.participant?.id) venName[t.participant.id] = t.participant.name; });
  if (venAgg.some((g) => g.group.participant_id && !venName[g.group.participant_id])) {
    const { rows: parts } = await pageAll(mcp, "query_transaction_participants", { ...O }, trace, 3);
    parts.forEach((p) => { venName[p.id] ||= p.name; });
  }

  const pivot = (agg, field, nameOf) => {
    const out = { [prev]: {}, [last]: {} };
    for (const g of agg) {
      const m = ym(g.group.date); if (!out[m]) continue;
      const key = g.group[field]; const name = key ? (nameOf[key] || key) : (field === "participant_id" ? "Unmatched counterparty" : "Uncategorised");
      out[m][name] = { spend: r2((out[m][name]?.spend || 0) + metric(g, "spend")), n: (out[m][name]?.n || 0) + metric(g, "n") };
    }
    return out;
  };

  const rows = bigRows.map((t) => ({
    id: t.id, date: String(t.date).slice(0, 10), month: ym(t.date), amount: -Number(t.reporting_amount?.amount ?? t.amount),
    vendor: t.participant?.name || "Unknown", category: t.category?.name || "Uncategorised", description: String(t.description || "").slice(0, 100),
  }));

  return {
    snapshot: mcp.snapshot ? { captured_at: mcp.s.captured_at, source: mcp.s.source } : null,
    org, currency: currency || "GBP", cash: r2(cash), accountsExcluded: excluded, accounts: accounts.length,
    accountList: accounts.map((a) => ({ name: a.name, type: a.type, institution: a.institution?.name || null, currency: a.currency || a.reporting_balance?.currency, value: r2(Number(a.type === "INVESTMENT" ? a.reporting_balance?.total : a.reporting_balance?.cash_position) || 0) })),
    months: monthList, last, prev, incomplete,
    byCategory: pivot(catAgg, "category_id", catName), byVendor: pivot(venAgg, "participant_id", venName),
    rows, rowsTruncated: truncated, trace,
  };
}

const SYM = { GBP: "£", USD: "$", EUR: "€" };

export function evaluate(d) {
  const cur = SYM[d.currency] || d.currency + " ";
  const money = (n) => `${n < 0 ? "-" : ""}${cur}${Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const findings = [];
  const M = Object.fromEntries(d.months.map((m) => [m.month, m]));
  const L = M[d.last], P = M[d.prev];

  // 1. Total spend change (gross burn = debits − refunds)
  if (L && P) {
    const ch = pct(L.grossBurn, P.grossBurn), R = RULES.totalSpendIncrease;
    if (ch !== null && ch >= R.mediumPct) findings.push({
      title: `Total spending up ${ch}% in ${d.last}`, risk: ch >= R.highPct ? "High" : "Medium",
      rule: `spend increase ≥ ${R.mediumPct}% (Medium), ≥ ${R.highPct}% (High)`,
      evidence: [`${d.prev}: ${money(P.grossBurn)} (${P.count} payments)`, `${d.last}: ${money(L.grossBurn)} (${L.count} payments)`],
      why: "If this level of spending continues it shortens your cash runway.",
      action: "Check the categories and vendors below that drove the increase, and confirm the spend was planned.",
    });
  }

  // 2. Category and vendor increases / new vendors
  const V = RULES.vendorIncrease, N = RULES.newVendor;
  const compare = (pv, label, maxUp = 5, maxNew = 3) => {
    const before = pv[d.prev] || {}, now = pv[d.last] || {};
    const start = findings.length;
    for (const [name, v] of Object.entries(now)) {
      const b = before[name];
      if (!b) {
        if (label === "Vendor" && v.spend >= N.minAmount && Object.keys(before).length) findings.push({
          title: `New vendor: ${name}`, risk: N.risk,
          rule: `no spend in ${d.prev}, ≥ ${money(N.minAmount)} in ${d.last}`,
          evidence: [`${d.last}: ${money(v.spend)} across ${v.n} payment(s)`],
          why: "New costs can quietly become recurring and add to monthly burn.",
          action: `Confirm ${name} was approved and whether it is one-off or recurring.`,
        });
        continue;
      }
      const diff = v.spend - b.spend, p = pct(v.spend, b.spend);
      if (diff >= V.minAbsChange && p >= V.mediumPct) findings.push({
        title: `${label === "Category" ? name + " spending" : name} up ${p}%`, risk: p >= V.highPct ? "High" : "Medium",
        rule: `${label.toLowerCase()} increase ≥ ${V.mediumPct}% and ≥ ${money(V.minAbsChange)} (High if ≥ ${V.highPct}%)`,
        evidence: [`${d.prev}: ${money(b.spend)} (${b.n} payments)`, `${d.last}: ${money(v.spend)} (${v.n} payments), +${money(diff)}`],
        why: label === "Category" ? "A jump in a whole cost category affects your monthly burn." : "An unexpected rise in one supplier's cost may mean price changes, extra usage or a billing error.",
        action: label === "Category" ? `Review ${name} payments for ${d.last}.` : `Review recent ${name} invoices and usage.`,
      });
    }
  };
  compare(d.byCategory, "Category");
  compare(d.byVendor, "Vendor");
  // keep the biggest movers only (by £ change), so the list stays readable
  const isNew = (f) => f.title.startsWith("New vendor");
  const delta = (f) => Number(String(f.evidence[1] || f.evidence[0]).replace(/.*[+]|[^0-9.]/g, "")) || 0;
  const cat = findings.filter((f) => !isNew(f) && f.rule.startsWith("category"));
  const ven = findings.filter((f) => !isNew(f) && f.rule.startsWith("vendor")).sort((a, b) => delta(b) - delta(a)).slice(0, 5);
  const nv = findings.filter(isNew).slice(0, 3);
  const total = findings.filter((f) => f.rule.startsWith("spend increase"));
  findings.length = 0; findings.push(...total, ...cat, ...ven, ...nv);

  // 3. Possible duplicates (same vendor, same amount, within N days)
  for (const [a, b] of findDuplicates(d.rows).slice(0, 6)) findings.push({
    title: `Possible duplicate payment: ${a.vendor}`, risk: RULES.duplicate.risk,
    rule: `same vendor and amount within ${RULES.duplicate.windowDays} days (≥ ${money(RULES.duplicate.minAmount)})`,
    evidence: [`${a.date}: ${money(-a.amount)} — ${a.description} (${a.id})`, `${b.date}: ${money(-b.amount)} — ${b.description} (${b.id})`],
    why: "Unusual, not a confirmed error — it may be a legitimate repeat charge.",
    action: "Compare both invoices; ask the vendor for a refund only if it is confirmed as a duplicate.",
  });

  // 4. Unusually large payments vs average payment size
  if (L && L.count) {
    const avg = L.grossBurn / L.count, LT = RULES.largeTransaction;
    const prior = (r) => Math.max(0, ...d.rows.filter((x) => x.vendor === r.vendor && x.date < r.date).map((x) => -x.amount));
    d.rows.filter((r) => r.month >= d.last && -r.amount >= Math.max(LT.minAmount, avg * LT.multipleOfMedian * 4) && (prior(r) === 0 || -r.amount >= 2 * prior(r)))
      .sort((a, b) => a.amount - b.amount).slice(0, 3).forEach((r) => findings.push({
        title: `Unusually large payment: ${r.vendor}`, risk: LT.risk,
        rule: `≥ ${LT.multipleOfMedian * 4}× average payment (${money(avg)}), and first or ≥ 2× previous payment to this vendor`,
        evidence: [`${r.date}: ${money(-r.amount)} — ${r.description} (${r.id})`, `Category: ${r.category}`],
        why: "Large one-off payments materially change your cash position.",
        action: "Confirm the payment was expected and correctly categorised.",
      }));
  }

  // 5. Runway = cash ÷ net burn (last full month basis, per Seapoint default preference)
  let runway = null, runwayNote = null;
  if (L) {
    if (L.netBurn <= 0.01) runwayNote = `No limit — inflows exceeded spend in ${d.last}`;
    else runway = r2(d.cash / L.netBurn);
  }
  if (runway != null) {
    const R = RULES.runway, risk = runway < R.highMonths ? "High" : runway < R.mediumMonths ? "Medium" : "Low";
    findings.push({
      title: `Estimated runway: ${runway.toFixed(1)} months`, risk,
      rule: `runway < ${R.highMonths} months = High, < ${R.mediumMonths} = Medium, else Low`,
      evidence: [`Cash across ${d.accounts - d.accountsExcluded} account(s): ${money(d.cash)}`, `Net burn ${d.last}: ${money(L.netBurn)} (spend ${money(L.grossBurn)} − income ${money(L.revenue)})`],
      why: "Runway is how long current cash lasts at last month's net burn (Seapoint's default basis).",
      action: risk === "Low" ? "No action needed — keep monitoring monthly." : "Prioritise the cost findings above and start financing plans early.",
    });
  }

  const order = { High: 0, Medium: 1, Low: 2 };
  findings.sort((a, b) => order[a.risk] - order[b.risk]);
  const caveats = [];
  if (d.accountsExcluded) caveats.push(`${d.accountsExcluded} account(s) had no FX rate and were excluded from cash.`);
  if (d.incomplete) caveats.push("Some transactions had no FX rate, so totals may be slightly under-counted.");
  if (d.rowsTruncated) caveats.push("Duplicate check covered the most recent 500 larger payments only.");
  caveats.push("Card debt not reported by a bank shows as £0 and may overstate cash and runway.");

  return {
    organisation: d.org.name, snapshot: d.snapshot, findings, caveats,
    breakdown: { prev: d.prev, last: d.last, byCategory: d.byCategory, byVendor: d.byVendor, accounts: d.accountList },
    metrics: {
      currency: cur, cashBalance: d.cash, lastCompleteMonth: d.last,
      monthlySpend: L?.grossBurn ?? null, monthlyNetBurn: L?.netBurn ?? null,
      runwayMonths: runway, runwayNote, months: d.months,
    },
  };
}
