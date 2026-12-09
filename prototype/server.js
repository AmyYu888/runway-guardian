import "dotenv/config";
import express from "express";
import { SeapointMCP } from "./mcp.js";
import { Agent } from "./agent.js";
import { collect, evaluate } from "./healthcheck.js";
import { SnapshotMCP } from "./snapshot.js";

const PORT = process.env.PORT || 3000;
const MCP_URL = process.env.SEAPOINT_MCP_URL || "https://mcp.seapoint.dev/mcp";
const live = new SeapointMCP(MCP_URL, `http://localhost:${PORT}/oauth/callback`);
let mcp = live;
let agent = new Agent(mcp);
let liveError = null;
const snapshotOnly = process.env.SNAPSHOT === "1";
let authUrl = null;

const app = express();
app.use(express.json());
app.use(express.static("public"));

async function ensureConnected() {
  if (mcp.connected) return true;
  if (!snapshotOnly) {
    try {
      const r = await live.connect();
      authUrl = r.authUrl || null;
      if (r.connected) return true;
      if (authUrl) return false;
    } catch (e) { liveError = e.message; }
  }
  // Live OAuth unavailable → clearly labelled replay of captured Seapoint MCP responses
  mcp = new SnapshotMCP();
  agent = new Agent(mcp);
  console.log("Using SNAPSHOT mode (captured Seapoint MCP data). Live error:", liveError);
  return true;
}

app.get("/api/status", async (_req, res) => {
  try {
    const ok = await ensureConnected();
    res.json({
      connected: ok, mcpUrl: MCP_URL, authRequired: !ok,
      snapshot: mcp.snapshot ? { captured_at: mcp.s.captured_at, source: mcp.s.source, liveError } : null,
      tools: mcp.tools.map((t) => ({ name: t.name, description: t.description })),
      blockedTools: mcp.blockedTools,
      apiKey: !!process.env.ANTHROPIC_API_KEY,
    });
  } catch (e) { res.status(500).json({ connected: false, error: e.message }); }
});

app.get("/auth/login", async (_req, res) => {
  await ensureConnected().catch(() => {});
  if (mcp.connected) return res.redirect("/");
  if (!authUrl) return res.status(500).send("Could not start Seapoint OAuth — check server logs.");
  res.redirect(authUrl);
});

app.get("/oauth/callback", async (req, res) => {
  try {
    if (!req.query.code) throw new Error(String(req.query.error_description || req.query.error || "missing code"));
    await live.finishAuth(String(req.query.code));
    mcp = live; agent = new Agent(mcp);
    res.redirect("/");
  } catch (e) { res.status(500).send("Seapoint sign-in failed: " + e.message); }
});

// Raw tool inspection — used to verify real MCP data during setup.
app.post("/api/tool/:name", async (req, res) => {
  try { await ensureConnected(); res.json(await mcp.callTool(req.params.name, req.body || {})); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/health-check", async (_req, res) => {
  try {
    if (!(await ensureConnected())) return res.status(401).json({ error: "Sign in to Seapoint first" });
    const data = await collect(mcp);
    const result = evaluate(data);
    agent.orgHint = { id: data.org.id, name: data.org.name };
    res.json({ ...result, trace: data.trace });
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

app.post("/api/chat", async (req, res) => {
  try {
    if (!(await ensureConnected())) return res.status(401).json({ error: "Sign in to Seapoint first" });
    res.json(await agent.run(String(req.body.message || "").slice(0, 2000)));
  } catch (e) { console.error(e); res.status(500).json({ error: e.message }); }
});

app.listen(PORT, () => console.log(`Runway Guardian → http://localhost:${PORT}  (MCP: ${MCP_URL})`));
