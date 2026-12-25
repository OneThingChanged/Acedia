import fs from "node:fs";
import path from "node:path";
import { sendJson } from "./remote-http.mjs";

function reject(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

export class RemoteClaudeAccounts {
  constructor({ directory, accounts, beginLogin, routingChoices }) {
    this.file = path.join(directory, "claude-web-accounts.json");
    this.accounts = accounts;
    this.beginLogin = beginLogin;
    this.routingChoices = routingChoices;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (typeof saved?.enabled !== "boolean") throw new Error("Invalid setting");
      this.enabled = saved.enabled;
    } catch (error) {
      this.enabled = false;
      this.loadError = error.code !== "ENOENT";
    }
  }

  configure(enabled) {
    if (this.loadError) throw reject(503, "Claude multi-account settings could not be read.");
    if (typeof enabled !== "boolean") throw reject(400, "Invalid Claude multi-account setting.");
    fs.writeFileSync(this.file + ".tmp", JSON.stringify({ enabled }), { mode: 0o600 });
    fs.renameSync(this.file + ".tmp", this.file);
    this.enabled = enabled;
  }

  snapshot() {
    // Use the same local quota cache and launch reservations as the router.
    // A missing usage database should not block sign-in or account selection.
    let choices;
    try { choices = this.routingChoices?.(); } catch { /* optional diagnostics */ }
    const byId = new Map(choices?.map(choice => [choice.id, choice]));
    return {
      canManage: true,
      enabled: this.enabled,
      accounts: this.accounts.list().map(({ id, label, state }) => {
        const choice = byId.get(id);
        if (!choice) return { id, label, state };
        return { id, label, state, active: choice.active, usage: choice.usage,
          sessionIds: choice.sessionIds || [],
          available: choice.available && (choice.usage ?? 0) < 100 };
      }),
    };
  }

  validateSelection(id) {
    if (!this.enabled) throw reject(409, "Claude multi-account selection is off.");
    if (id === "default" || id === "automatic") return;
    if (this.accounts.list().find(account => account.id === id)?.state !== "saved") {
      throw reject(409, "The selected Claude account needs sign-in or is unavailable.");
    }
  }

  async api(request, response, url, { readJson, allowed, admin }) {
    if (url.pathname !== "/api/claude-accounts") return false;
    try {
      if (!admin) {
        if (request.method === "GET") sendJson(response, 200, { canManage: false });
        else throw reject(403, "Account management requires owner access.");
        return true;
      }
      if (this.loadError) throw reject(503, "Claude multi-account settings could not be read.");
      const crossSite = String(request.headers["sec-fetch-site"] || "").toLowerCase() === "cross-site";
      if (crossSite || ((request.method !== "GET" || request.headers.origin) && !allowed())) {
        throw reject(403, "Cross-origin account management is blocked.");
      }
      if (request.method === "GET") {
        sendJson(response, 200, this.snapshot());
        return true;
      }
      if (request.method !== "POST") throw reject(405, "Method not allowed.");
      if (String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") {
        throw reject(415, "A JSON request is required.");
      }

      const body = await readJson(request, 4096);
      if (body?.action === "configure") this.configure(body.enabled);
      else if (body?.action === "cancel") {
        if (!body.id || this.accounts.login?.id !== body.id) throw reject(409, "This sign-in is no longer pending.");
        this.accounts.cancelLogin({ accountId: body.id });
      } else {
        if (!this.enabled) throw reject(409, "Claude multi-account selection is off.");
        if (body?.action === "create") {
          if (typeof body.label !== "string" || !body.label.trim() || body.label.length > 80) {
            throw reject(400, "Enter an account name from 1 to 80 characters.");
          }
          this.accounts.create(body.label);
        } else if (body?.action === "login") {
          if (this.accounts.login) throw reject(409, "Complete or cancel the pending Claude sign-in first.");
          if (!this.accounts.accounts.some(account => account.id === body.id)) throw reject(404, "Claude account not found.");
          this.beginLogin(body.id);
        } else throw reject(400, "Unsupported Claude account action.");
      }
      sendJson(response, 200, this.snapshot());
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.statusCode ? error.message : "Claude account operation failed. Check the host CLI and account settings." });
    }
    return true;
  }
}
