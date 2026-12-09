# Runway Guardian

**An AI financial monitoring and Q&A agent for startup finance teams, built on Seapoint's MCP server.**

Runway Guardian reads a company's accounts, transactions, categories and vendors through the [Model Context Protocol](https://modelcontextprotocol.io), flags spend spikes, possible duplicate payments and runway risk with transparent rules, and answers finance questions in plain English. Every answer shows the queries behind it.

Built in about two hours at the **Seapoint FinOps Hackathon** (London, October 2026).

![Runway Guardian home page](docs/screenshots/home.png)

**[Live app on Claude](https://claude.ai/artifact/BZbR3cVd6RftfdTtkpYXv9)**: uses your own Seapoint connector for live data and the AI agent.
**Demo with fictional data**: open `web/index.html` in any browser, or turn on GitHub Pages for this repository (Settings → Pages → Deploy from branch `main`, folder `/`). A fictional company is generated in the page, so every view works without an account.

---

## What it does

| | |
|---|---|
| **Financial Health Check** | One click runs fixed MCP queries and a rule engine. Findings come with a risk level, evidence, why it matters, the next step, and the exact rule that fired. |
| **Spend Insights** | Monthly money out against money in, category and vendor changes month on month. Totals use Seapoint's server-side aggregation, so they reconcile with its reporting page. |
| **Runway & Scenarios** | Cash ÷ last month's net burn, following Seapoint's published runway methodology, plus a spend slider for clearly labelled what-if scenarios. |
| **Guardian agent** | A floating Claude agent that picks Seapoint tools itself, does all arithmetic through a calculator tool, and attaches its evidence to every answer. |
| **Trust by design** | Read-only. Write tools are excluded from the connector manifest, transaction text is treated as untrusted input, and anomalies are "possible", never "confirmed". |

| Monitoring | Runway |
|---|---|
| ![Monitoring](docs/screenshots/monitor.png) | ![Runway](docs/screenshots/runway.png) |
| **Spend Insights** | **Trust** |
| ![Spend insights](docs/screenshots/insights.png) | ![Trust](docs/screenshots/trust.png) |

*Screenshots show demo mode with a fictional company.*

## Results at the hackathon

On the Seapoint sandbox company, the health check surfaced **20 findings (7 high-risk)**, including:

- three employees who each received two salary payments in the same month
- several same-day duplicate charges (cloud, coworking, bookkeeping)
- a 187% jump in rent and a 97% jump in subscriptions
- a runway estimate of about 20 months

Category, vendor and monthly totals were checked against each other and matched Seapoint's own figures to the penny.

## Architecture

```mermaid
flowchart LR
    U[Founder / finance lead] --> UI[Web app<br/>dashboard · charts · agent]
    UI -->|fixed queries| HC[Health check<br/>rule engine]
    UI -->|questions| AG[Claude agent<br/>tool use]
    HC -->|read-only MCP calls| SP[(Seapoint MCP<br/>accounts · transactions<br/>categories · vendors)]
    AG -->|read-only MCP calls| SP
    AG -->|arithmetic| CALC[Calculator tool]
    HC --> F[Findings<br/>risk · evidence · rule · next step]
```

Design principles:

- **AI explains, code calculates.** No figure on screen comes from the model. Totals come from Seapoint's server-side aggregation or from plain code.
- **Rules decide risk.** Risk levels follow fixed thresholds that are shown on every finding (for example, a vendor up ≥ 25% and ≥ £500 is Medium, ≥ 50% is High).
- **Humans act.** The app never pays, edits or recategorises anything.

## Repository layout

```
web/index.html      The shipped app: a single self-contained page (HTML, CSS, JS).
                    Inside Claude it uses the viewer's Seapoint connector (MCP) and Claude (sampling).
                    Anywhere else it falls back to demo mode with a generated fictional company.
prototype/          The first version: a Node/Express server with its own MCP client
                    (Streamable HTTP + OAuth/PKCE), a Claude tool-use loop and the rule engine.
docs/               Hackathon brief, demo script, write-up and screenshots.
```

## Run it

**Demo:** open `web/index.html` in a browser, or enable GitHub Pages (the root `index.html` redirects to the app).

**Prototype server** (Node 20+):

```bash
cd prototype
npm install
cp .env.example .env      # add ANTHROPIC_API_KEY
npm start                 # http://localhost:3000
npm run selftest          # unit tests for the rule engine (synthetic data)
```

The prototype's MCP client uses OAuth dynamic client registration. Seapoint's staging auth server doesn't allow that for local apps, which led to the hosted design in `web/`. See [docs/write-up.md](docs/write-up.md).

## Tech

JavaScript · Node.js · Express · Model Context Protocol (TypeScript SDK) · Claude API (tool use) · hand-built SVG charts · no front-end framework.

## How it was built

Built under hackathon time pressure with Claude as an AI pair-programmer. My part was the product definition, the architecture and safety decisions, the risk rules, checking every figure against the source data, and the demo.

---

## 中文简介

**Runway Guardian** 是一个面向初创企业财务团队的 AI 财务监控与问答 Agent，在 Seapoint FinOps Hackathon（伦敦，2026 年 10 月）上用约 2 小时完成。

- 通过 MCP 接入 Seapoint 财务平台，只读获取账户、交易、分类和供应商数据。
- 「财务健康检查」由固定查询和透明规则引擎组成，风险等级由规则决定，不依赖 AI 判断。
- 在沙盒数据中发现 20 项风险（7 项高风险），包括员工重复发薪和同日重复扣款；所有金额与 Seapoint 原始数据逐分核对一致。
- 基于 Claude 的对话式 Agent 自主选择工具查询数据，计算全部交给代码完成，每个回答附带查询证据。
- 以安全为核心：只读访问，写操作工具不在权限清单中，交易文本视为不可信输入。

## License

MIT. See [LICENSE](LICENSE).
