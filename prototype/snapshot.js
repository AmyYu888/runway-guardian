// SNAPSHOT MODE — replays real Seapoint MCP responses captured via the Claude Seapoint connector.
// Used only when the live OAuth connection is unavailable. Always labelled in the UI.
import fs from "node:fs";

export class SnapshotMCP {
  constructor(file = "data/seapoint-snapshot.json") {
    if (!fs.existsSync(file)) throw new Error(`Snapshot file ${file} not found. It is not committed (it holds account data); capture your own or use live mode.`);
    this.s = JSON.parse(fs.readFileSync(file, "utf8"));
    this.snapshot = true;
    this.connected = true;
    this.tools = [];
    this.blockedTools = [];
  }
  async connect() { return { connected: true }; }
  async callTool(name, args = {}) {
    const s = this.s, wrap = (data) => ({ isError: false, data, text: "" });
    const list = (rows) => ({ object: "list", data: rows, has_more: false, total_count: rows.length });
    const agg = (rows) => ({ object: "aggregate", data: rows, has_more: false });
    if (args.cursor) return wrap(list([]));
    switch (name) {
      case "get_current_user": return wrap(s.get_current_user);
      case "query_categories": return wrap(list(s.categories));
      case "query_accounts": return wrap(list(s.accounts));
      case "query_transaction_participants": return wrap(list(s.participants));
      case "query_transactions": {
        const gb = (args.aggregate?.group_by || []).map((g) => g.field);
        if (gb.includes("type")) return wrap(agg(s.burn_agg));
        if (gb.includes("category_id")) return wrap(agg(s.category_agg));
        if (gb.includes("participant_id")) return wrap(agg(s.vendor_agg));
        return wrap(list(s.transactions_ge_200_since_aug));
      }
    }
    return { isError: true, data: null, text: `Tool ${name} not in snapshot` };
  }
}
