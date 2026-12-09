# Prototype server

The first version of Runway Guardian: a Node/Express app with its own MCP client.

| File | Role |
|---|---|
| `mcp.js` | MCP client over Streamable HTTP with OAuth (PKCE + dynamic client registration). Lists tools at runtime and hides any write tool. |
| `healthcheck.js` | Fixed Seapoint aggregate queries and the risk rules that turn them into findings. Burn and runway follow Seapoint's published methodology. |
| `analysis.js` | Rule thresholds (`RULES`), duplicate detection and generic metric helpers. |
| `agent.js` | Claude tool-use loop. The model picks Seapoint tools; arithmetic goes through a `sum` tool; tool output is wrapped as untrusted data. |
| `snapshot.js` | Replays captured MCP responses when live OAuth isn't available. The capture itself isn't committed. |
| `server.js` | Express routes: `/api/status`, `/api/health-check`, `/api/chat`, OAuth callback. |
| `public/` | Single-page UI. |
| `selftest.js` | Unit tests for the rule engine on synthetic data: `npm run selftest`. |

```bash
npm install
cp .env.example .env   # add ANTHROPIC_API_KEY
npm start
```

Seapoint's staging auth server doesn't support dynamic client registration for local apps, so live sign-in fails here. The shipped app in `../web/` avoids this by calling Seapoint through the viewer's Claude connector.
