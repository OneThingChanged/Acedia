import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { ClaudeAccounts } from "./claude-accounts.mjs";
import { RemoteClaudeAccounts } from "./remote-claude-accounts.mjs";
import { LocalDashboardService, RemoteDashboardService } from "./web-services.mjs";

const fixtures = [];
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    fixture.accounts.cancelLogin();
    await fixture.server.stop();
    expect(path.dirname(fixture.directory)).toBe(os.tmpdir());
    expect(path.basename(fixture.directory)).toMatch(/^acedia-remote-claude-/);
    fs.rmSync(fixture.directory, { recursive: true });
  }
});

async function fixture(surface) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "acedia-remote-claude-"));
  const launches = [];
  const accounts = new ClaudeAccounts(directory, { startLogin(env) {
    const launch = { env };
    launches.push(launch);
    return { onData(callback) { launch.data = callback; }, onExit(callback) { launch.exit = callback; },
      kill() { launch.killed = true; } };
  } });
  const remoteClaudeAccounts = new RemoteClaudeAccounts({ directory, accounts, beginLogin: id => accounts.beginLogin(id) });
  const created = [];
  const providers = { remoteClaudeAccounts, createSession: async payload => {
    created.push(payload);
    return { id: String(created.length) };
  } };
  const view = { projects: [{ id: "local" }, { id: "ssh", sshHostId: "host" }], agents: [] };
  const remote = surface === "remote";
  const server = remote ? new RemoteDashboardService({ baseDir: directory, ...providers })
    : new LocalDashboardService({ title: "Test", configName: "dashboard.json", defaultPort: 0, baseDir: directory, providers });
  fixtures.push({ accounts, directory, server });
  if (remote) {
    server.config.server_port = 0;
    server.config.public_hostname = "fixture.example.com/acedia";
    server.config.owner = "owner";
    server.access.approved = ["guest"];
    server.syncView(view);
  } else server.sync({ view });
  const { url } = await server.start();
  const origin = remote ? "https://fixture.example.com" : new URL(url).origin;
  const request = (route, body, { login = "owner", headers = {} } = {}) => fetch(url + route, {
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    headers: {
      ...(body === undefined ? {} : { origin, "content-type": "application/json" }),
      ...(remote ? { "cf-connecting-ip": "203.0.113.10" } : {}),
      ...(remote && login ? { cookie: `${server.cookieName()}=${server.sign(login)}` } : {}),
      ...headers,
    },
  });
  const accountRequest = (body, options) => request("/api/claude-accounts", body, options);
  const launchSession = (patch, options) => request("/api/session/create", {
    name: "Test session", projectId: "local", aiToolId: "claude", ...patch,
  }, options);
  return { directory, accounts, launches, remoteClaudeAccounts, created, accountRequest, launchSession };
}

it.each(["dashboard", "remote"])("registers and binds separate Claude accounts through %s", async surface => {
  const { directory, accounts, launches, remoteClaudeAccounts, created, accountRequest, launchSession } = await fixture(surface);
  expect(await (await accountRequest()).json()).toMatchObject({ canManage: true, enabled: false });
  expect((await accountRequest({ action: "create", label: "Work" })).status).toBe(409);
  expect((await launchSession({ claudeAccountId: "default" })).status).toBe(409);
  expect((await launchSession({ claudeAccountId: "automatic" })).status).toBe(409);
  expect((await accountRequest({ action: "configure", enabled: true })).status).toBe(200);
  expect(new RemoteClaudeAccounts({ directory, accounts }).enabled).toBe(true);
  const ids = [];
  for (const label of ["Work", "Personal"]) {
    const response = await accountRequest({ action: "create", label });
    expect(response.status).toBe(200);
    const account = (await response.json()).accounts.find(item => item.label === label);
    ids.push(account.id);
    expect((await launchSession({ claudeAccountId: account.id })).status).toBe(409);
    const pending = await accountRequest({ action: "login", id: account.id });
    expect(pending.status).toBe(200);
    expect((await pending.json()).accounts.find(item => item.id === account.id)).toEqual({ id: account.id, label, state: "pending" });
    expect((await accountRequest({ action: "login", id: account.id })).status).toBe(409);
    const job = launches.at(-1);
    expect(job.env.CLAUDE_CONFIG_DIR).toBe(accounts.home(account.id));
    job.data("fixture native output that must stay on the host");
    fs.writeFileSync(path.join(accounts.home(account.id), accounts.credentialFile), '{"fixture":"local"}');
    job.exit({ exitCode: 0 });
    const registered = await (await accountRequest()).json();
    expect(registered.accounts.find(item => item.id === account.id)).toEqual({ id: account.id, label, state: "saved" });
    expect((await launchSession({ claudeAccountId: account.id })).status).toBe(201);
  }
  expect(created.map(session => session.claudeAccountId)).toEqual(ids);
  expect((await launchSession({ claudeAccountId: "automatic" })).status).toBe(201);
  expect(created.at(-1).claudeAccountId).toBe("automatic");
  expect((await launchSession({ claudeAccountId: "automatic", projectId: "ssh" })).status).toBe(400);
  expect(launches[0].env.CLAUDE_CONFIG_DIR).not.toBe(launches[1].env.CLAUDE_CONFIG_DIR);
  expect((await launchSession({ projectId: "ssh", claudeAccountId: ids[0] })).status).toBe(400);
  expect((await launchSession({ aiToolId: "codex", claudeAccountId: ids[0] })).status).toBe(400);
  expect((await launchSession({ claudeAccountId: "unknown" })).status).toBe(400);
  expect((await accountRequest({ action: "configure", enabled: false })).status).toBe(200);
  expect((await launchSession({ claudeAccountId: ids[0] })).status).toBe(409);
  expect((await launchSession({})).status).toBe(201);
  expect(created.at(-1)).not.toHaveProperty("claudeAccountId");
  expect(remoteClaudeAccounts.snapshot().accounts.filter(account => account.state === "saved").map(account => account.id)).toEqual(ids);
});

it("shares the desktop web switch and only projects safe, cached routing information to the owner", async () => {
  const { accountRequest, remoteClaudeAccounts } = await fixture("remote");
  remoteClaudeAccounts.configure(true);
  remoteClaudeAccounts.routingChoices = () => [
    { id: "default", available: true, active: 2, sessionIds: ["art", "dev"], usage: 100, score: 140, path: "private-path" },
  ];
  const data = await (await accountRequest()).json();
  expect(data.enabled).toBe(true);
  expect(data.accounts[0]).toMatchObject({ id: "default", available: false, usage: 100, active: 2 });
  expect(data.accounts[0].sessionIds).toEqual(["art", "dev"]);
  expect(JSON.stringify(data)).not.toContain("private-path");
  expect(await (await accountRequest(undefined, { login: "guest" })).json()).toEqual({ canManage: false });
  remoteClaudeAccounts.routingChoices = () => { throw Error("fixture database unavailable"); };
  expect((await (await accountRequest()).json()).accounts[0]).not.toHaveProperty("usage");
  await accountRequest({ action: "configure", enabled: false });
  expect(remoteClaudeAccounts.enabled).toBe(false);
});

it("requires owner and same-origin access to Claude account data and actions", async () => {
  const { accountRequest, launchSession } = await fixture("remote");
  expect((await accountRequest(undefined, { login: "" })).status).toBe(401);
  expect(await (await accountRequest(undefined, { login: "guest" })).json()).toEqual({ canManage: false });
  expect((await launchSession({ claudeAccountId: "automatic" }, { login: "guest" })).status).toBe(403);
  expect((await accountRequest({ action: "configure", enabled: true }, { login: "guest" })).status).toBe(403);
  expect((await launchSession({ claudeAccountId: "default" }, { login: "guest" })).status).toBe(403);
  expect((await accountRequest({ action: "configure", enabled: true }, { headers: { origin: "https://other.example" } })).status).toBe(403);
  expect((await accountRequest(undefined, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  expect((await accountRequest({ action: "configure", enabled: true }, { headers: { "content-type": "text/plain" } })).status).toBe(415);
  expect(await (await accountRequest()).json()).toMatchObject({ enabled: false, accounts: [{ id: "default" }] });
});

it("cancels only the requested pending sign-in and lets the profile retry", async () => {
  const { accountRequest, launches } = await fixture("remote");
  await accountRequest({ action: "configure", enabled: true });
  const response = await accountRequest({ action: "create", label: "Retry profile" });
  const { id } = (await response.json()).accounts.at(-1);
  await accountRequest({ action: "login", id });
  expect((await accountRequest({ action: "cancel", id: "default" })).status).toBe(409);
  expect(launches[0].killed).toBeUndefined();
  const cancelled = await accountRequest({ action: "cancel", id });
  expect(cancelled.status).toBe(200);
  expect((await cancelled.json()).accounts.at(-1)).toMatchObject({ id, state: "cancelled" });
  expect(launches[0].killed).toBe(true);
  expect((await accountRequest({ action: "login", id })).status).toBe(200);
  expect(launches[1].env.CLAUDE_CONFIG_DIR).toBe(launches[0].env.CLAUDE_CONFIG_DIR);
});
