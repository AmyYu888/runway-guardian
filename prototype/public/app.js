// Runway Guardian — front end. All figures come from /api/health-check (deterministic code over Seapoint MCP data).
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const S = { status: null, hc: null, loading: false, filter: "All", scen: 0 };
let CUR = "£";
const fmt = (n, d = 0) => n == null ? "—" : (n < 0 ? "-" : "") + CUR + Math.abs(n).toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
const compact = (n) => n == null ? "—" : Math.abs(n) >= 1e6 ? CUR + (n / 1e6).toFixed(2) + "m" : Math.abs(n) >= 1e3 ? CUR + (n / 1e3).toFixed(1) + "k" : fmt(n);
const monthName = (ym, long) => ym ? new Date(ym + "-01T00:00:00Z").toLocaleString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" }) : "";
const pct = (a, b) => (b ? ((a - b) / Math.abs(b)) * 100 : null);

/* ---------- tooltip ---------- */
const tip = $("tip");
document.addEventListener("mousemove", (e) => {
  const t = e.target.closest("[data-tip]");
  if (!t) { tip.classList.remove("on"); return; }
  tip.innerHTML = t.getAttribute("data-tip");
  tip.classList.add("on");
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(window.innerWidth - w - 10, e.clientX + 14) + "px";
  tip.style.top = Math.max(10, e.clientY - h - 12) + "px";
});

/* ---------- data ---------- */
async function loadStatus() {
  try {
    S.status = await (await fetch("/api/status")).json();
    const p = $("datapill");
    if (S.status.snapshot) {
      p.className = "datapill snap";
      p.textContent = "Seapoint snapshot";
      p.title = "Real Seapoint MCP responses captured via the Claude Seapoint connector at " + new Date(S.status.snapshot.captured_at).toLocaleString("en-GB");
      $("footsrc").textContent = "Snapshot captured " + new Date(S.status.snapshot.captured_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
    } else if (S.status.connected) {
      p.className = "datapill live"; p.textContent = "Seapoint live";
    } else { p.innerHTML = '<a href="/auth/login">Sign in to Seapoint →</a>'; }
  } catch { $("datapill").textContent = "Server offline"; }
}
async function runCheck() {
  if (S.loading) return;
  S.loading = true; render();
  try {
    const d = await (await fetch("/api/health-check", { method: "POST" })).json();
    if (d.error) throw new Error(d.error);
    S.hc = d; CUR = d.metrics.currency || "£";
    $("orgname").textContent = d.organisation || "—";
  } catch (e) { S.err = e.message; }
  S.loading = false; render();
}

/* ---------- router ---------- */
const routes = { "": home, monitor, insights, runway, trust };
function render() {
  const r = (location.hash.replace(/^#\/?/, "") || "").split("?")[0];
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", (a.dataset.r === "home" ? "" : a.dataset.r) === r));
  $("view").innerHTML = (routes[r] || home)();
  after[r]?.();
}
const after = {};
window.addEventListener("hashchange", () => { render(); window.scrollTo({ top: 0, behavior: "smooth" }); });

const banner = () => S.hc?.snapshot ? `<div class="banner">Snapshot mode: real Seapoint MCP responses captured via the Claude Seapoint connector at ${new Date(S.hc.snapshot.captured_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. Every calculation below still runs live in code.</div>` : "";
const needData = () => S.loading ? `<div class="card empty"><span class="spin"></span> &nbsp;Pulling accounts, transactions and vendors from Seapoint…</div>`
  : S.err ? `<div class="card empty">Couldn't load data: ${esc(S.err)} <br><br><button class="btn dark" onclick="S.err=null;runCheck()">Retry</button></div>`
  : `<div class="card empty"><button class="btn light" onclick="runCheck()">Run Financial Health Check</button></div>`;
const M = () => S.hc?.metrics;
const counts = () => { const f = S.hc?.findings || []; return { High: f.filter((x) => x.risk === "High").length, Medium: f.filter((x) => x.risk === "Medium").length, Low: f.filter((x) => x.risk === "Low").length, all: f.length }; };

/* ---------- HOME ---------- */
function home() {
  const m = M(), c = counts();
  const node = (cls, icon, name, val) => `<div class="node ${cls}"><div class="ic">${icon}</div><div class="dotname">${name}</div><div class="val">${val}</div></div>`;
  const I = {
    cash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f2f4f3" stroke-width="2"><path d="M12 3l9 16H3z"/></svg>',
    run: '<svg width="14" height="14" viewBox="0 0 24 24" fill="#f2f4f3"><circle cx="6" cy="12" r="2.4"/><circle cx="14" cy="7" r="2.4"/><circle cx="14" cy="17" r="2.4"/><circle cx="20" cy="12" r="1.8"/></svg>',
    burn: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f2f4f3" stroke-width="2"><path d="M12 3c3 4 5 6 5 10a5 5 0 01-10 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3-1-5 1-8z"/></svg>',
    risk: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f2f4f3" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
  };
  return `<div class="page">
  <section class="hero">
    <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div class="stars"></div>
    <svg class="wire" viewBox="0 0 1000 560" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke="rgba(255,255,255,.14)">
      <path d="M0 150 H95 C150 150 170 150 200 110 L260 40"/><path d="M1000 150 H905 C850 150 830 150 800 110 L740 40"/>
      <path d="M0 410 H75 C130 410 150 410 180 450 L240 520"/><path d="M1000 410 H925 C870 410 850 410 820 450 L760 520"/>
    </svg>
    ${node("n1", I.cash, "Cash", m ? compact(m.cashBalance) : "…")}
    ${node("n2", I.run, "Runway", m?.runwayMonths != null ? m.runwayMonths.toFixed(1) + " months" : m ? (m.runwayNote || "—") : "…")}
    ${node("n3", I.burn, "Net burn", m ? compact(m.monthlyNetBurn) + " / mo" : "…")}
    ${node("n4", I.risk, "Open findings", m ? `${c.all} · ${c.High} high` : "…")}
    <div class="beams"><span style="left:10px;animation-delay:.2s"></span><span style="left:48px;animation-delay:1.1s"></span><span style="left:70px;animation-delay:.6s"></span><span style="left:104px;animation-delay:1.7s"></span></div>
    <div class="hero-in">
      <span class="eyebrow"><i></i>Finance monitoring for B2B teams · powered by Seapoint MCP</span>
      <h1>One-click for Runway <em>Defense</em></h1>
      <p>Runway Guardian watches every account, vendor and payment, flags spend spikes, duplicate charges and runway risk with transparent rules, and explains them in plain English.</p>
      <div class="ctas"><a class="btn dark" href="#/insights">Explore insights ↗</a><button class="btn light" onclick="location.hash='#/monitor';runCheck()">Run Health Check</button></div>
    </div>
    <a class="scroll" href="#/monitor"><b>↓</b> 01/05 · Monitoring</a>
    <div class="horizon">Runway horizons<div class="bars"><i class="on"></i><i></i><i></i><i></i><i></i></div></div>
  </section>
  <div class="strip"><span>Seapoint MCP</span><span>Claude agent</span><span>Deterministic rule engine</span><span>Read-only by design</span><span>Evidence on every answer</span></div>

  <section class="sect">
    <h2>Meet Marvellous Insights</h2>
    <p>Save your finance team hours. Guardian replaces manual month-end checks with automated, evidence-backed monitoring.</p>
    <div class="bento">
      <div class="card tall glow-corner" onclick="location.hash='#/monitor'">
        <div class="k">Health check</div>
        <div class="big">${m ? c.all : "—"} <span class="muted" style="font-size:16px">findings</span></div>
        ${m ? riskBar(c) : '<div class="sub">Run a check to populate</div>'}
        <div style="margin-top:18px">${(S.hc?.findings || []).slice(0, 6).map((f) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid var(--line);font-size:13px"><span class="ink2">${esc(f.title)}</span><span class="risk ${f.risk}">${f.risk}</span></div>`).join("")}</div>
        <h3>Automated anomaly monitoring</h3><div class="desc">Spend spikes, vendor jumps, possible duplicates and large one-offs, each with its rule and evidence.</div>
      </div>
      <div class="card" onclick="location.hash='#/insights'">
        <div class="k">Monthly spend</div><div class="big">${m ? compact(m.monthlySpend) : "—"}</div><div class="sub">${m ? monthName(m.lastCompleteMonth, true) : ""}</div>
        <div id="spark" style="margin-top:14px"></div>
        <h3>Spend insights</h3><div class="desc">Trends, categories and vendors, side by side.</div>
      </div>
      <div class="card" onclick="location.hash='#/runway'">
        <div class="k">Runway</div><div class="big">${m?.runwayMonths != null ? m.runwayMonths.toFixed(1) + " mo" : "—"}</div><div class="sub">${m ? "Cash " + compact(m.cashBalance) : ""}</div>
        <div id="miniring" style="margin-top:6px"></div>
        <h3>Runway & scenarios</h3><div class="desc">Cash-zero date and what-if spend changes.</div>
      </div>
      <div class="card" onclick="document.getElementById('botBtn').click()">
        <div class="k">Ask Guardian</div>
        <div class="m a" style="margin-top:12px;max-width:100%;font-size:12.5px">“Why did our expenses increase last month?”</div>
        <h3>Conversational Q&A</h3><div class="desc">Plain-English answers with the Seapoint queries behind them.</div>
      </div>
      <div class="card" onclick="location.hash='#/trust'">
        <div class="k">Safety</div><div class="big" style="font-size:26px">Read-only</div>
        <div class="sub">Write tools blocked · rules, not AI, set risk</div>
        <h3>Built for oversight</h3><div class="desc">Human-in-control by design. No payments, no edits.</div>
      </div>
    </div>
  </section></div>`;
}
after[""] = () => {
  const m = M(); if (!m) return;
  const ms = m.months.filter((x) => !x.partial);
  $("spark").innerHTML = sparkline(ms.map((x) => x.grossBurn), ms.map((x) => monthName(x.month)));
  $("miniring").innerHTML = ring(m.runwayMonths, 24, 120, 9);
};

function riskBar(c) {
  const t = c.all || 1;
  return `<div class="riskbar">${["High", "Medium", "Low"].map((r) => c[r] ? `<span style="flex:${c[r] / t};background:var(--${r === "High" ? "crit" : r === "Medium" ? "warn" : "info"})" data-tip="${c[r]} ${r} risk"></span>` : "").join("")}</div>
  <div class="legend"><span><i style="background:var(--crit)"></i>${c.High} High</span><span><i style="background:var(--warn)"></i>${c.Medium} Medium</span><span><i style="background:var(--info)"></i>${c.Low} Low</span></div>`;
}

/* ---------- MONITORING ---------- */
function monitor() {
  const m = M(), c = counts();
  const steps = ["Organisation", "Accounts & cash", "Monthly burn", "Categories", "Vendors", "Payments ≥ £200", "Risk rules"];
  let body;
  if (!m) body = needData();
  else {
    const list = S.hc.findings.filter((f) => S.filter === "All" || f.risk === S.filter);
    body = `<div class="grid mon-grid">
      <div class="card"><div class="k">Findings</div><div class="big">${c.all}</div>${riskBar(c)}</div>
      <div class="card"><div class="k">Spend · ${monthName(m.lastCompleteMonth)}</div><div class="big">${compact(m.monthlySpend)}</div><div class="sub">${chg(m)}</div></div>
      <div class="card"><div class="k">Net burn · ${monthName(m.lastCompleteMonth)}</div><div class="big">${compact(m.monthlyNetBurn)}</div><div class="sub">Spend minus income</div></div>
      <div class="card"><div class="k">Runway</div><div class="big">${m.runwayMonths != null ? m.runwayMonths.toFixed(1) + " mo" : "—"}</div><div class="sub">${m.runwayNote || "Cash ÷ last month net burn"}</div></div>
    </div>
    <div class="filters">${["All", "High", "Medium", "Low"].map((r) => `<button class="fchip ${S.filter === r ? "on" : ""}" onclick="S.filter='${r}';render()">${r}${r === "All" ? " · " + c.all : " · " + c[r]}</button>`).join("")}</div>
    <div class="grid findings">${list.map(fcard).join("")}</div>
    ${S.hc.caveats?.length ? `<div class="sub" style="margin-top:14px">Caveats: ${S.hc.caveats.map(esc).join(" ")}</div>` : ""}
    <details style="margin-top:18px"><summary>Agent activity: ${S.hc.trace.length} Seapoint MCP queries</summary><div class="trace">${esc(traceText(S.hc.trace))}</div></details>`;
  }
  return `<div class="page">${banner()}
  <div class="ph"><div><span class="eyebrow"><i></i>Feature 01 · Automated monitoring</span><h1 style="margin-top:14px">Financial Health Check</h1>
  <p>Fixed Seapoint MCP queries and transparent, configurable rules. Every finding shows its evidence, why it matters and the next step. Unusual activity is flagged, never declared an error.</p>
  ${S.loading ? `<div class="progress">${steps.map((s) => `<span>${s}</span>`).join("")}</div>` : m ? `<div class="progress">${steps.map((s) => `<span class="done">${s}</span>`).join("")}</div>` : ""}</div>
  <button class="btn light" ${S.loading ? "disabled" : ""} onclick="runCheck()">${S.loading ? '<span class="spin"></span> Running…' : m ? "Run again" : "Run Financial Health Check"}</button></div>
  ${body}</div>`;
}
const chg = (m) => { const ms = m.months.filter((x) => !x.partial); const [a, b] = ms.slice(-2); if (!a || !b) return ""; const p = pct(b.grossBurn, a.grossBurn); return `<span class="${p > 0 ? "up" : "down"}">${p > 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(1)}%</span> vs ${monthName(a.month)}`; };
const fcard = (f) => `<div class="card fcard"><div class="ft"><div class="title">${esc(f.title)}</div><span class="risk ${f.risk}">${f.risk === "High" ? "▲" : f.risk === "Medium" ? "●" : "○"} ${f.risk} risk</span></div>
  <ul>${f.evidence.map((e) => `<li>${esc(e)}</li>`).join("")}</ul><div class="why">${esc(f.why)}</div><div class="act"><b>Next step →</b> ${esc(f.action)}</div><div class="rule">Rule: ${esc(f.rule)}</div></div>`;
const traceText = (t) => (t || []).map((x) => x.kind === "mcp" ? `MCP  ${x.tool}(${JSON.stringify(x.args).slice(0, 200)})${x.records ? " → " + x.records + " rows/groups" : ""}${x.error ? " ERROR" : ""}`
  : x.kind === "calc" ? `CALC ${x.tool}${x.args?.type ? ":" + x.args.type : ""} → ${x.summary}` : `ERR  ${x.tool}: ${x.error}`).join("\n");

/* ---------- INSIGHTS ---------- */
function insights() {
  const m = M();
  return `<div class="page">${banner()}
  <div class="ph"><div><span class="eyebrow"><i></i>Feature 02 · Spend intelligence</span><h1 style="margin-top:14px">Spend Insights</h1>
  <p>Where the money goes, month by month. Totals are aggregated server-side by Seapoint, so they reconcile with the Seapoint reporting page.</p></div></div>
  ${!m ? needData() : `
  <div class="card"><div class="ch-head"><div><h3>Money out vs money in</h3><div class="sub">Monthly, ${monthName(m.months[0]?.month)} – ${monthName(m.months.at(-1)?.month)} · internal transfers and failed payments excluded</div></div>
    <div class="legend"><span><i style="background:var(--spend)"></i>Spend</span><span><i style="background:var(--income)"></i>Income</span><span><i style="background:repeating-linear-gradient(45deg,var(--spend) 0 2px,transparent 2px 4px)"></i>Month to date</span></div></div>
    <div id="monthly"></div></div>
  <div class="grid ins-grid" style="margin-top:16px">
    <div class="card"><div class="ch-head"><div><h3>Spend by category</h3><div class="sub">${monthName(S.hc.breakdown.prev)} vs ${monthName(S.hc.breakdown.last)}</div></div>
      <div class="legend"><span><i style="background:var(--prev)"></i>${monthName(S.hc.breakdown.prev)}</span><span><i style="background:var(--spend)"></i>${monthName(S.hc.breakdown.last)}</span></div></div>
      <div id="cats"></div></div>
    <div class="card"><div class="ch-head"><div><h3>Top vendors</h3><div class="sub">${monthName(S.hc.breakdown.last, true)} · change vs prior month</div></div></div>
      <div id="vendors"></div></div>
  </div>`}</div>`;
}
after.insights = () => {
  const m = M(); if (!m) return;
  $("monthly").innerHTML = monthlyChart(m.months);
  const b = S.hc.breakdown, P = b.byCategory[b.prev] || {}, C = b.byCategory[b.last] || {};
  const names = [...new Set([...Object.keys(P), ...Object.keys(C)])].sort((x, y) => (C[y]?.spend || 0) - (C[x]?.spend || 0));
  const max = Math.max(...names.map((n) => Math.max(P[n]?.spend || 0, C[n]?.spend || 0)));
  $("cats").innerHTML = names.map((n) => {
    const p = P[n]?.spend || 0, c = C[n]?.spend || 0, ch = pct(c, p);
    return `<div class="hbar" data-tip="<b>${esc(n)}</b><br>${monthName(b.prev)}: ${fmt(p, 2)}<br>${monthName(b.last)}: ${fmt(c, 2)}${ch != null ? `<br>Change: ${ch > 0 ? "+" : ""}${ch.toFixed(1)}%` : "<br>New this month"}">
      <span class="nm">${esc(n)}</span><span class="tr"><i class="p" style="width:${(p / max) * 100}%"></i><i class="c" style="width:${(c / max) * 100}%"></i></span>
      <span class="dv">${compact(c)} ${ch == null ? '<span class="muted">new</span>' : `<span class="${ch > 0 ? "up" : "down"}">${ch > 0 ? "▲" : "▼"}${Math.abs(ch).toFixed(0)}%</span>`}</span></div>`;
  }).join("");
  const VP = b.byVendor[b.prev] || {}, VC = b.byVendor[b.last] || {};
  const top = Object.entries(VC).sort((x, y) => y[1].spend - x[1].spend).slice(0, 10), vmax = top[0]?.[1].spend || 1;
  $("vendors").innerHTML = top.map(([n, v]) => {
    const p = VP[n]?.spend, ch = p ? pct(v.spend, p) : null;
    return `<div class="hbar" data-tip="<b>${esc(n)}</b><br>${monthName(b.last)}: ${fmt(v.spend, 2)} · ${v.n} payment(s)${p ? `<br>${monthName(b.prev)}: ${fmt(p, 2)}` : "<br>No spend prior month"}">
      <span class="nm">${esc(n)}</span><span class="tr"><i class="one" style="width:${(v.spend / vmax) * 100}%"></i></span>
      <span class="dv">${compact(v.spend)} ${ch == null ? '<span class="muted">new</span>' : Math.abs(ch) < 0.5 ? '<span class="muted">=</span>' : `<span class="${ch > 0 ? "up" : "down"}">${ch > 0 ? "▲" : "▼"}${Math.abs(ch).toFixed(0)}%</span>`}</span></div>`;
  }).join("");
};

/* ---------- RUNWAY ---------- */
function runway() {
  const m = M();
  return `<div class="page">${banner()}
  <div class="ph"><div><span class="eyebrow"><i></i>Feature 03 · Cash runway</span><h1 style="margin-top:14px">Runway & Scenarios</h1>
  <p>Runway = current cash ÷ last full month's net burn, following Seapoint's own runway methodology. Scenarios below are hypothetical and clearly labelled.</p></div></div>
  ${!m ? needData() : `<div class="grid rw-grid">
    <div class="card"><div class="k">Estimated runway</div>
      <div class="ring-wrap">${ring(m.runwayMonths, 24, 230, 14)}<div class="ring-c"><div class="big">${m.runwayMonths != null ? m.runwayMonths.toFixed(1) : "∞"}</div><div class="sub">months</div></div></div>
      <div class="sub" style="text-align:center">Cash ${fmt(m.cashBalance)} ÷ net burn ${fmt(m.monthlyNetBurn)} (${monthName(m.lastCompleteMonth)})</div>
      <div style="margin-top:22px"><div class="ch-head" style="margin-bottom:6px"><h3 style="font-size:15px">Cash by account</h3></div><div id="accts"></div></div>
    </div>
    <div class="card"><div class="ch-head"><div><h3>Projected cash</h3><div class="sub">Straight-line projection at constant monthly net burn</div></div><span class="tag hypo">HYPOTHETICAL SCENARIO</span></div>
      <div id="proj"></div>
      <div style="margin-top:16px"><label class="k" for="scen">Change monthly spend: <b id="scenv" style="color:var(--ink)">${S.scen > 0 ? "+" : ""}${S.scen}%</b></label>
      <input id="scen" class="slider" type="range" min="-30" max="30" step="5" value="${S.scen}"></div>
      <div class="scen" id="scenout"></div>
    </div></div>`}</div>`;
}
after.runway = () => {
  const m = M(); if (!m) return;
  const accts = S.hc.breakdown.accounts.slice().sort((a, b) => b.value - a.value), max = accts[0]?.value || 1;
  $("accts").innerHTML = accts.map((a) => `<div class="hbar" style="grid-template-columns:130px 1fr 74px" data-tip="<b>${esc(a.name)}</b><br>${esc(a.institution || "")} · ${a.type}${a.currency && a.currency !== "GBP" ? " · held in " + a.currency : ""}<br>${fmt(a.value, 2)}"><span class="nm">${esc(a.name)}</span><span class="tr"><i class="one" style="width:${(a.value / max) * 100}%;background:${a.type === "INVESTMENT" ? "var(--income)" : "var(--spend)"}"></i></span><span class="dv">${compact(a.value)}</span></div>`).join("")
    + `<div class="legend" style="margin-top:8px"><span><i style="background:var(--spend)"></i>Banking (cash position)</span><span><i style="background:var(--income)"></i>Treasury (total)</span></div>`;
  const draw = () => {
    const ms = m.months.filter((x) => !x.partial), last = ms.at(-1);
    const delta = last.grossBurn * (S.scen / 100), burn2 = m.monthlyNetBurn + delta;
    const rw2 = burn2 > 0.01 ? m.cashBalance / burn2 : null;
    $("scenv").textContent = (S.scen > 0 ? "+" : "") + S.scen + "%";
    $("proj").innerHTML = projChart(m.cashBalance, m.monthlyNetBurn, burn2, m.lastCompleteMonth);
    const zero = (r) => { if (r == null) return "No limit"; const d = new Date(m.lastCompleteMonth + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(d.getUTCDate() + Math.round(r * 30.44)); return d.toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }); };
    $("scenout").innerHTML = `<div><span class="k">Net burn</span><b>${fmt(burn2)}</b><span class="sub">${S.scen ? (delta > 0 ? "+" : "") + fmt(delta) + "/mo" : "baseline"}</span></div>
      <div><span class="k">Runway</span><b>${rw2 != null ? rw2.toFixed(1) + " mo" : "No limit"}</b><span class="sub">baseline ${m.runwayMonths?.toFixed(1) ?? "—"} mo</span></div>
      <div><span class="k">Cash-zero</span><b>${zero(rw2)}</b><span class="sub">baseline ${zero(m.runwayMonths)}</span></div>`;
  };
  $("scen").oninput = (e) => { S.scen = +e.target.value; draw(); };
  draw();
};

/* ---------- TRUST ---------- */
function trust() {
  const blocked = S.status?.blockedTools?.length ? S.status.blockedTools : ["set_transaction_category", "set_transaction_coding", "set_transaction_vendor", "update_vendor", "approve_reconciliation"];
  const allowed = S.status?.tools?.length ? S.status.tools.map((t) => t.name) : ["get_current_user", "query_accounts", "query_transactions", "query_categories", "query_transaction_participants", "query_invoices", "query_payments", "query_payroll", "query_cards"];
  const rules = [["Total spend increase", "≥ 15% month-on-month", "Medium · High if ≥ 30%"], ["Category / vendor increase", "≥ 25% and ≥ £500", "Medium · High if ≥ 50%"], ["New vendor", "No prior-month spend, ≥ £1,000", "Low"],
    ["Possible duplicate", "Same vendor & amount within 3 days, ≥ £200", "Medium"], ["Unusually large payment", "≥ 20× average payment, ≥ £1,000, first or ≥ 2× vendor's previous", "Low"], ["Runway", "< 6 months / < 12 months", "High / Medium, else Low"]];
  return `<div class="page">
  <div class="ph"><div><span class="eyebrow"><i></i>Feature 04 · Safety & oversight</span><h1 style="margin-top:14px">Trust by design</h1>
  <p>Decision support, not an autonomous payment system. AI explains; code calculates; rules decide risk; humans act.</p></div></div>
  <div class="pipe">
    <div class="card"><div class="num">1</div><h3>Seapoint MCP</h3><p>Read-only queries over accounts, transactions, categories and vendors using your existing Seapoint permissions.</p></div>
    <div class="card"><div class="num">2</div><h3>Deterministic maths</h3><p>Server-side aggregation and plain code. Burn and runway follow Seapoint's published methodology.</p></div>
    <div class="card"><div class="num">3</div><h3>Transparent rules</h3><p>Risk levels come from fixed thresholds, shown on every finding. No unsupported AI judgement.</p></div>
    <div class="card"><div class="num">4</div><h3>Human decides</h3><p>Guardian suggests next steps. It never pays, edits or recategorises. Transaction text is treated as untrusted data.</p></div>
  </div>
  <div class="grid ins-grid" style="margin-top:16px">
    <div class="card"><div class="ch-head"><h3>Detection rules</h3><span class="tag">configurable · analysis.js</span></div>
      <table class="tbl"><tr><th>Rule</th><th>Trigger</th><th>Risk</th></tr>${rules.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join("")}</table></div>
    <div class="card"><div class="ch-head"><h3>Tool access</h3></div>
      <div class="k" style="margin-bottom:6px">Allowed (read)</div>${allowed.map((t) => `<span class="toolchip ok">✓ ${esc(t)}</span>`).join("")}
      <div class="k" style="margin:14px 0 6px">Blocked (write)</div>${blocked.map((t) => `<span class="toolchip blocked">${esc(t)}</span>`).join("")}
      <div class="sub" style="margin-top:14px">${S.hc?.snapshot ? "Data source: Seapoint MCP snapshot captured via the Claude Seapoint connector, " + new Date(S.hc.snapshot.captured_at).toLocaleString("en-GB") + "." : "Data source: Seapoint MCP (live)."}</div></div>
  </div></div>`;
}

/* ---------- charts (hand-built SVG) ---------- */
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); return Math.ceil(v / p / 2) * 2 * p; }
function monthlyChart(months) {
  const W = 900, H = 300, L = 54, R = 10, T = 16, B = 30, iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...months.map((x) => Math.max(x.grossBurn, x.revenue))));
  const y = (v) => T + ih - (v / max) * ih, gw = iw / months.length, bw = Math.min(26, gw / 3.2);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly spend and income"><defs><pattern id="hatch" width="5" height="5" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="2.4" height="5" fill="var(--spend)"/></pattern></defs>`;
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; s += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`; }
  months.forEach((mo, i) => {
    const cx = L + gw * i + gw / 2, x1 = cx - bw - 1, x2 = cx + 1;
    const bar = (x, v, fill) => { const h = Math.max(0, (v / max) * ih), r = Math.min(4, h); return `<path d="M${x} ${T + ih} V${T + ih - h + r} q0 -${r} ${r} -${r} H${x + bw - r} q${r} 0 ${r} ${r} V${T + ih} Z" fill="${fill}"/>`; };
    s += bar(x1, mo.grossBurn, mo.partial ? "url(#hatch)" : "var(--spend)") + bar(x2, mo.revenue, "var(--income)");
    s += `<text x="${cx}" y="${H - 10}" text-anchor="middle">${monthName(mo.month)}${mo.partial ? "*" : ""}</text>`;
    if (i === months.length - 2 || mo.partial) s += `<text x="${x1 + bw / 2}" y="${y(mo.grossBurn) - 6}" text-anchor="middle" style="fill:var(--ink2)">${compact(mo.grossBurn)}</text>`;
    s += `<rect class="hit" x="${L + gw * i}" y="${T}" width="${gw}" height="${ih}" data-tip="<b>${monthName(mo.month, true)}${mo.partial ? " (month to date)" : ""}</b><br>Spend: ${fmt(mo.grossBurn, 2)} · ${mo.count} payments<br>Income: ${fmt(mo.revenue, 2)}<br>Net burn: ${fmt(mo.netBurn, 2)}"/>`;
  });
  return s + `<line x1="${L}" x2="${W - R}" y1="${T + ih}" y2="${T + ih}" stroke="rgba(255,255,255,.18)"/></svg><div class="sub">* month to date</div>`;
}
function sparkline(vals, labels) {
  const W = 300, H = 70, max = Math.max(...vals) * 1.05, min = Math.min(...vals) * 0.9;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 6 - ((v - min) / (max - min)) * (H - 14)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><path d="${d} L${W} ${H} L0 ${H}Z" fill="rgba(90,127,208,.12)"/><path d="${d}" fill="none" stroke="var(--spend)" stroke-width="2" stroke-linejoin="round"/>
  ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i === pts.length - 1 ? 4 : 0}" fill="var(--spend)" stroke="#121414" stroke-width="2"/><rect class="hit" x="${p[0] - 20}" y="0" width="40" height="${H}" data-tip="${labels[i]}: ${fmt(vals[i])}"/>`).join("")}</svg>`;
}
function ring(val, maxV, size, sw) {
  const r = (size - sw) / 2, c = 2 * Math.PI * r, f = val == null ? 1 : Math.min(1, val / maxV);
  const col = val == null || val >= 12 ? "var(--sage)" : val >= 6 ? "var(--warn)" : "var(--crit)";
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform:rotate(-90deg)" data-tip="${val != null ? val.toFixed(1) + " months of runway (scale: " + maxV + " months)" : "No limit"}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="${sw}"/>
  <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c * f} ${c}" style="filter:drop-shadow(0 0 8px rgba(169,194,176,.45))"/></svg>`;
}
function projChart(cash, burn, burn2, startYm) {
  const W = 760, H = 280, L = 58, R = 14, T = 14, B = 28, iw = W - L - R, ih = H - T - B, N = 30;
  const max = niceMax(cash), x = (i) => L + (i / N) * iw, y = (v) => T + ih - (Math.max(0, v) / max) * ih;
  const series = (b) => Array.from({ length: N + 1 }, (_, i) => cash - b * i);
  const path = (arr) => arr.map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  const lab = (i) => { const d = new Date(startYm + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1 + i); return d.toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }); };
  const a = series(burn), b = series(burn2);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Projected cash">`;
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; s += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`; }
  for (let i = 0; i <= N; i += 6) s += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${lab(i)}</text>`;
  s += `<path d="${path(a)}" fill="none" stroke="var(--prev)" stroke-width="2" stroke-dasharray="5 5"/>`;
  s += `<path d="${path(b)} L${x(N)} ${T + ih} L${L} ${T + ih}Z" fill="rgba(90,127,208,.10)"/><path d="${path(b)}" fill="none" stroke="var(--spend)" stroke-width="2"/>`;
  for (let i = 0; i <= N; i++) s += `<rect class="hit" x="${x(i) - iw / N / 2}" y="${T}" width="${iw / N}" height="${ih}" data-tip="<b>${lab(i)}</b><br>Scenario: ${a[i] !== undefined ? fmt(Math.max(0, b[i])) : ""}<br>Baseline: ${fmt(Math.max(0, a[i]))}"/>`;
  s += `<text x="${W - R}" y="${y(b[N]) - 8 < T + 10 ? T + 10 : y(b[N]) - 8}" text-anchor="end" style="fill:var(--ink2)">Scenario</text>`;
  return s + `<line x1="${L}" x2="${W - R}" y1="${T + ih}" y2="${T + ih}" stroke="rgba(255,255,255,.18)"/></svg>
  <div class="legend"><span><i style="background:var(--spend)"></i>Scenario</span><span><i style="background:var(--prev)"></i>Baseline (dashed)</span></div>`;
}

/* ---------- floating agent ---------- */
const chat = $("chat"), botBtn = $("botBtn");
botBtn.onclick = () => { const open = chat.hidden; chat.hidden = !open; botBtn.classList.toggle("open", open); if (open) setTimeout(() => $("q").focus(), 50); };
$("chatClose").onclick = () => { chat.hidden = true; botBtn.classList.remove("open"); };
const SUGGEST = ["Why did expenses increase last month?", "Top 5 vendors by spend?", "Any duplicate payments?", "How many months of runway?", "What if we cut spend 10%?", "Which expenses should we investigate first?"];
$("chips").innerHTML = SUGGEST.map((s) => `<button type="button">${s}</button>`).join("");
$("chips").onclick = (e) => { if (e.target.tagName === "BUTTON") { $("q").value = e.target.textContent; $("ask").requestSubmit(); } };
function md(t) {
  const lines = esc(t).split("\n"); let html = "", inList = false;
  for (let l of lines) {
    l = l.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
    if (/^\s*[-*•]\s+/.test(l)) { if (!inList) { html += "<ul>"; inList = true; } html += "<li>" + l.replace(/^\s*[-*•]\s+/, "") + "</li>"; }
    else if (/^\s*\|/.test(l)) { html += `<div style="font-family:ui-monospace,monospace;font-size:11.5px;white-space:pre">${l}</div>`; }
    else { if (inList) { html += "</ul>"; inList = false; } html += l.replace(/^#+\s*/, "<b>").replace(/^(<b>.*)$/, "$1</b>") + (l ? "<br>" : ""); }
  }
  return html + (inList ? "</ul>" : "");
}
$("ask").onsubmit = async (e) => {
  e.preventDefault(); const q = $("q").value.trim(); if (!q) return; $("q").value = "";
  $("msgs").insertAdjacentHTML("beforeend", `<div class="m u">${esc(q)}</div>`);
  const p = document.createElement("div"); p.className = "m a"; p.innerHTML = '<span class="spin"></span> Querying Seapoint…';
  $("msgs").appendChild(p); $("msgs").scrollTop = 1e9;
  try {
    const d = await (await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: q }) })).json();
    if (d.error) throw new Error(d.error);
    const n = (d.trace || []).filter((t) => t.kind === "mcp").length;
    p.innerHTML = md(d.text) + (d.trace?.length ? `<details class="ev"><summary>Evidence · ${n} Seapoint ${S.status?.snapshot ? "snapshot" : "MCP"} call(s), ${d.trace.length - n} calculation(s)</summary><div class="trace">${esc(traceText(d.trace))}</div></details>` : "");
  } catch (err) { p.textContent = "Sorry, " + err.message; }
  $("msgs").scrollTop = 1e9;
};

/* ---------- boot ---------- */
render();
loadStatus().then(() => { if (S.status?.snapshot) $("chatsub").textContent = "Reads Seapoint snapshot data · never moves money"; runCheck(); });
