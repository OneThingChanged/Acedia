import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { findExecutableOnPath } from "./executable-path.mjs";
import { ProviderAccounts } from "./provider-accounts.mjs";

export const apiKeyArgs = ["-c", "cli_auth_credentials_store=keyring", "-c", "forced_login_method=api"];

function keyringEnvironment(base, home) {
  const env = { ...base };
  for (const name of Object.keys(env)) {
    if (/^(?:OPENAI_(?:API_KEY|BASE_URL|API_BASE|ORGANIZATION|ORG_ID|PROJECT_ID)|CODEX_(?:HOME|API_KEY|ACCESS_TOKEN)|ACEDIA_(?:ACCOUNT_POOL_KEY|CODEX_REMOTE_TOKEN))$/i.test(name)) delete env[name];
  }
  env.CODEX_HOME = home;
  return env;
}

// Never start a PTY, echo stdin, capture CLI diagnostics or put the key on argv.
// A successful login stores a credential locally. The first request validates it.
export function runKeyringCommand(env, action, key, start = spawn) {
  const file = findExecutableOnPath(process.platform === "win32" ? "codex.exe" : "codex", { env });
  if (!file) throw new Error("Codex CLI를 찾을 수 없습니다. Codex를 설치한 후 다시 시도하세요.");
  const args = action === "save" ? ["login", "--with-api-key"] : action === "check" ? ["login", "status"] : ["logout"];
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("Codex CLI와 운영체제 자격 증명 저장소를 확인하세요."));
    try {
      const child = start(file, [...apiKeyArgs, ...args], {
        env, cwd: env.CODEX_HOME, windowsHide: true, shell: false, timeout: 15000,
        stdio: [action === "save" ? "pipe" : "ignore", "ignore", "ignore"],
      });
      child.once("error", fail);
      child.once("close", code => code === 0 ? resolve() : fail());
      if (action === "save") {
        child.stdin.once("error", fail);
        child.stdin.end(key + "\n");
      }
    } catch { fail(); }
  });
}

export class CodexAccounts extends ProviderAccounts {
  constructor(storageDir, { keyringCommand = runKeyringCommand, ...options } = {}) {
    super(storageDir, "codex", options);
    this.keyringCommand = keyringCommand;
    this.clearing = new Set();
  }

  isApiKey(id) {
    return this.accounts.some(a => a.id === id && a.authType === "apiKey");
  }

  environment(id) {
    if (this.clearing.has(id)) throw new Error("API 키 계정 삭제 중입니다.");
    return this.isApiKey(id) ? keyringEnvironment(this.baseEnv, this.home(id)) : super.environment(id);
  }

  async addApiKey(label, key) {
    if (this.loadError) throw this.loadError;
    if (typeof label !== "string" || !label.trim() || label.length > 80 || /sk-[\w-]{12,}/i.test(label))
      throw new Error("API 키 대신 계정 이름을 입력하세요.");
    if (typeof key !== "string" || !/^sk-[a-zA-Z0-9_-]{12,1021}$/.test(key)) throw new Error("OpenAI API 키 형식을 확인하세요.");
    const account = { id: randomUUID(), label: label.trim(), authType: "apiKey" };
    fs.mkdirSync(this.storedHome(account.id), { recursive: true, mode: 0o700 });
    const home = this.storedHome(account.id);
    fs.writeFileSync(path.join(home, "config.toml"), 'cli_auth_credentials_store = "keyring"\nforced_login_method = "api"\n', { mode: 0o600, flag: "wx" });
    const env = keyringEnvironment(this.baseEnv, home);
    try {
      await this.keyringCommand(env, "save", key);
      await this.keyringCommand(env, "check");
      const next = [...this.accounts, account];
      this.saveRegistry(next);
      this.accounts = next;
      return account.id;
    } catch {
      try { await this.keyringCommand(env, "clear"); } catch { /* No fallback to file storage. */ }
      throw new Error("API 키를 저장할 수 없습니다. Codex CLI 설치와 운영체제 자격 증명 저장소를 확인하세요.");
    }
  }

  async checkApiKey(id) {
    try { await this.keyringCommand(this.environment(id), "check"); }
    catch { throw new Error("저장된 API 키를 읽을 수 없습니다. 설정에서 API 키 계정을 다시 추가하세요."); }
    if (!this.isApiKey(id) || this.clearing.has(id)) throw new Error("API 키 계정이 변경되었습니다.");
  }

  async clearApiKey(id) {
    if (!this.isApiKey(id)) return;
    const env = this.environment(id);
    this.clearing.add(id);
    try { await this.keyringCommand(env, "clear"); }
    finally { this.clearing.delete(id); }
  }
}
