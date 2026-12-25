import fs from "node:fs";
import path from "node:path";
import { ProviderAccounts } from "./provider-accounts.mjs";

export class ClaudeAccounts extends ProviderAccounts {
  constructor(storageDir, options) { super(storageDir, "claude", options); }

  routingProfiles(refresh) {
    // The default shell may use an API key or another backend. Never route
    // subscription work there on the strength of an unrelated OAuth file.
    const override = Object.entries(this.baseEnv).some(([key, value]) => value &&
      /^(?:ANTHROPIC_.*|CLAUDE_CODE_(?:OAUTH_TOKEN.*|USE_BEDROCK|USE_VERTEX|USE_FOUNDRY)|AWS_BEARER_TOKEN_BEDROCK)$/i.test(key));
    return this.list().map(({ id, state }) => {
      const saved = id === "default"
        ? !override && fs.existsSync(path.join(this.home(), this.credentialFile))
        : state === "saved";
      return { id, available: saved && refresh.get("claude:" + id)?.status !== "login_required" };
    });
  }
}
