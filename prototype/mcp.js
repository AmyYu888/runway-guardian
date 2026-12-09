// Seapoint MCP client: Streamable HTTP + OAuth (dynamic client registration, PKCE).
// Tokens are cached in .seapoint-auth.json so you only sign in once.
import fs from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";

const AUTH_FILE = ".seapoint-auth.json";
const load = () => { try { return JSON.parse(fs.readFileSync(AUTH_FILE, "utf8")); } catch { return {}; } };
const save = (patch) => fs.writeFileSync(AUTH_FILE, JSON.stringify({ ...load(), ...patch }, null, 2));

// Tools we never expose to the agent (MVP is strictly read-only).
const WRITE_PATTERN = /(create|update|delete|remove|pay|send|transfer|approve|submit|cancel|post|write|edit|set|move|archive|upload|reconcile|categori[sz]e)/i;

class FileOAuthProvider {
  constructor(redirectUrl) { this._redirectUrl = redirectUrl; this.pendingAuthUrl = null; }
  get redirectUrl() { return this._redirectUrl; }
  get clientMetadata() {
    return {
      client_name: "Runway Guardian (hackathon)",
      redirect_uris: [this._redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    };
  }
  clientInformation() { return load().client; }
  saveClientInformation(client) { save({ client }); }
  tokens() { return load().tokens; }
  saveTokens(tokens) { save({ tokens }); }
  redirectToAuthorization(url) { this.pendingAuthUrl = url.toString(); }
  saveCodeVerifier(v) { save({ verifier: v }); }
  codeVerifier() { const v = load().verifier; if (!v) throw new Error("No PKCE verifier saved"); return v; }
}

export class SeapointMCP {
  constructor(url, redirectUrl) {
    this.url = new URL(url);
    this.provider = new FileOAuthProvider(redirectUrl);
    this.client = null;
    this.tools = [];          // read-only tools exposed to the agent
    this.blockedTools = [];   // tools hidden because they could change data
    this.connected = false;
  }

  _transport() { return new StreamableHTTPClientTransport(this.url, { authProvider: this.provider }); }

  // Returns { connected: true } or { authUrl } when the user must sign in.
  async connect() {
    this.provider.pendingAuthUrl = null;
    this.client = new Client({ name: "runway-guardian", version: "0.1.0" });
    this.transport = this._transport();
    try {
      await this.client.connect(this.transport);
    } catch (e) {
      if (e instanceof UnauthorizedError || this.provider.pendingAuthUrl) {
        return { authUrl: this.provider.pendingAuthUrl };
      }
      throw e;
    }
    await this._loadTools();
    this.connected = true;
    return { connected: true };
  }

  async finishAuth(code) {
    await this.transport.finishAuth(code);
    return this.connect();
  }

  async _loadTools() {
    const all = [];
    let cursor;
    do {
      const page = await this.client.listTools(cursor ? { cursor } : {});
      all.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    const isReadOnly = (t) => {
      const a = t.annotations || {};
      if (a.readOnlyHint === true) return true;
      if (a.destructiveHint === true || a.readOnlyHint === false) return false;
      if (/^(get|list|search|find|fetch|query|read|describe|aggregate|report)/i.test(t.name)) return true;
      return !WRITE_PATTERN.test(t.name);
    };
    this.tools = all.filter(isReadOnly);
    this.blockedTools = all.filter((t) => !isReadOnly(t)).map((t) => t.name);
  }

  async callTool(name, args) {
    if (!this.tools.find((t) => t.name === name)) throw new Error(`Tool ${name} is not an allowed read-only tool`);
    const res = await this.client.callTool({ name, arguments: args || {} });
    // Prefer structured content; fall back to parsing text blocks as JSON.
    let data = res.structuredContent;
    const text = (res.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    if (data === undefined) { try { data = JSON.parse(text); } catch { data = text; } }
    return { isError: !!res.isError, data, text };
  }
}
