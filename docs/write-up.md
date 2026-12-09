# Write-up: building Runway Guardian in two hours

## The brief

Build an AI agent that connects to Seapoint's financial data through MCP, monitors it automatically, and answers questions about it for founders who aren't finance experts. Do this in about two hours, and keep the agent read-only, accurate and evidence-based. The full brief is in [hackathon-brief.md](hackathon-brief.md).

## Timeline

| Time | Step |
|---|---|
| 0:00 | Read the brief and found the Seapoint MCP endpoint and auth model (HTTP transport, OAuth). |
| 0:10 | Scaffolded a Node server: MCP client, Claude tool-use loop, rule engine, single-page UI. |
| 0:20 | Connected Seapoint to Claude and inspected the real tools: 17 tools, including server-side aggregation and published burn and runway methodology resources. |
| 0:25 | Rewrote the health check around fixed aggregate queries, so the model is no longer in the number path. |
| 0:45 | Local OAuth failed: the staging auth server doesn't support dynamic client registration for unregistered apps. |
| 0:50 | Pivoted: captured real MCP responses through the Claude connector into a clearly labelled snapshot mode, so the demo stayed honest. |
| 1:00 | Recorded the demo. Afterwards, rebuilt the UI as a hosted page that calls the viewer's own Seapoint connector live, with a floating Claude agent. |

## Key decisions

**1. Keep the model out of the number path.**
Seapoint's `query_transactions` can total, group and filter on the server (`aggregate` mode). The health check calls it with fixed queries and computes everything else in plain code. The model never reads a figure and retypes it.

**2. Follow the platform's own definitions.**
Seapoint publishes how its dashboard computes burn and runway: which statuses count, how refunds and internal transfers are handled, and why capital investments are excluded from revenue. Runway Guardian follows those exactly, so its numbers match what the customer already sees in Seapoint.

**3. Rules, not judgement, set risk.**
Every finding records the rule that fired, e.g. "vendor increase ≥ 25% and ≥ £500 (High if ≥ 50%)". A judge or a finance lead can disagree with a threshold, but can always see why something was flagged.

**4. Safety you can see.**
- Seapoint exposes write tools (`set_transaction_category`, `update_vendor`, `approve_reconciliation`, …). The shipped app leaves them out of its connector manifest, so it can't call them at all.
- Transaction descriptions are passed to the model as untrusted data.
- Anomalies are worded as "possible duplicate", never as errors. What-if scenarios are labelled HYPOTHETICAL.

**5. Be honest when things break.**
When live OAuth failed, the fallback was a snapshot of real responses, labelled on every page with its capture time, rather than invented data. The public demo in this repo uses a generated fictional company, and says so on every page.

## Bugs caught by checking against the source

- The first duplicate rule flagged every pair of £120 coffee runs. It now looks only at payments ≥ £200 in the last three months, and pairs each payment at most once.
- The "large payment" rule flagged monthly payroll as unusual. It now skips payments that recur at a similar size.
- Net burn was labelled "average of last 3 months" while it was actually last month only. The label was fixed, because a correct number with a wrong label is still misleading.
- Raw IDs and ISO dates (`txn_…`, `2026-09`) leaked into the interface. A humanising layer now formats every finding, log and agent answer.

## What I'd do next

- Register a proper OAuth client with Seapoint so the server version can run live.
- Let finance teams tune the rule thresholds per company and track findings over time (acknowledged, resolved).
- Add invoice and payroll tools to the agent for questions like "which payments have no receipt?".
