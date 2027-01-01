import fs from "node:fs";
import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalDashboardService, RemoteDashboardService, TunnelService } from "./web-services.mjs";
import { AsyncQuestionNotifier } from "./active-questions.mjs";

const services = [];
const roots = [];
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.stop()));
  roots.splice(0).forEach((root) => {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("multiagent-")) throw Error("Unexpected web test cleanup path");
    fs.rmSync(root, { recursive: true, maxRetries: 5, retryDelay: 100 });
  });
});

describe("Electron dashboard server", () => {
  it.each([
    ['fixture.example.com/acedia', '1.8.1.39', '/acedia', false],
    ['fixture.example.com/acedia', '1.8.2.30', '/acedia', true],
    ['fixture.example.com/services/acedia', '1.8.2.42', '/services/acedia', true],
    ['fixture.example.com', '1.8.1.39', '', true],
  ])('offers only a compatible APK for %s at version %s', async (hostname, version, basePath, available) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'multiagent-remote-apk-'));
    roots.push(root);
    const mobileApkPath = path.join(root, 'Acedia-Mobile.apk');
    fs.writeFileSync(mobileApkPath, 'apk-fixture');
    const service = new RemoteDashboardService({ baseDir: root, mobileApkPath, mobileApkVersion: version });
    services.push(service);
    await service.setConfig({ public_hostname: hostname, server_port: 0 });
    const { url } = await service.start();
    const base = new URL(url).origin + basePath;
    const mode = await fetch(`${base}/auth/mode`);
    expect(mode.status).toBe(200);
    const state = await fetch(`${base}/api/state`).then(response => response.json());
    expect(state.mobileApp).toMatchObject(available
      ? { available: true, downloadUrl: `${basePath}/downloads/Acedia-Mobile.apk` }
      : { available: false, reason: 'service-path-incompatible', version, minimumVersion: '1.8.2.30' });
    for (const name of ['Acedia-Mobile.apk', 'MultiAgent-Mobile.apk']) {
      const asset = `${base}/downloads/${name}`;
      const download = await fetch(asset);
      expect(download.status).toBe(available ? 200 : 409);
      if (available) expect(await download.text()).toBe('apk-fixture');
      else expect(await download.json()).toMatchObject({ reason: 'service-path-incompatible', version, minimumVersion: '1.8.2.30' });
      expect((await fetch(asset, { headers: { 'cf-connecting-ip': '203.0.113.5' } })).status).toBe(401);
    }
  });

  it('cancels a pending tunnel download without starting a late background process',async()=>{
    const service=new TunnelService({baseDir:'unused',getConfig:()=>({client_id:'fake',owner:'fixture',tunnel_token:'fake',public_hostname:'fixture.example.com',server_port:18800}),getLocalUrl:()=>null,spawnImpl:()=>{throw Error('Late tunnel spawn');}});
    let downloaded;service.ensureExecutable=()=>new Promise(resolve=>{downloaded=resolve;});
    const pending=service.start();const rejected=expect(pending).rejects.toThrow('cancelled');
    await service.stop();downloaded('fake-cloudflared.exe');await rejected;
    expect(service.status().running).toBe(false);
  });
  it('persists Remote startup opt-ins independently from the running server and older clients',async()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'multiagent-remote-startup-'));roots.push(root);
    const service=new RemoteDashboardService({baseDir:root});services.push(service);
    expect(service.config).toMatchObject({auto_start:false,auto_start_tunnel:false});
    await service.setConfig({auto_start:true,server_port:0});expect(service.status().running).toBe(false);
    const restored=new RemoteDashboardService({baseDir:root});services.push(restored);expect(restored.config.auto_start).toBe(true);
    await restored.setConfig({owner:'changed'});expect(restored.config.auto_start).toBe(true);
    await expect(restored.setConfig({auto_start:'yes'})).rejects.toThrow();
    await expect(restored.setConfig({auto_start_tunnel:true})).rejects.toThrow('named tunnel');
    expect(restored.config.auto_start_tunnel).toBe(false);
    await restored.setConfig({auto_start_tunnel:true,tunnel_token:'fake-token',public_hostname:'fixture.example.com',server_port:18800});
    expect(restored.config.auto_start_tunnel).toBe(true);
    await restored.setConfig({auto_start:false,tunnel_token:''});expect(restored.config.auto_start).toBe(false);
    const [a,b]=await Promise.all([service.start(),service.start()]);expect(a).toEqual(b);expect(a.running).toBe(true);
    await service.stop();expect(service.config.auto_start).toBe(true);
  });
  it.each(["remote", "dashboard"])("preserves new-session permission defaults and explicit choices on %s", async surface => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-permission-default-api-")); roots.push(root);
    const creations = [];
    const createSession = async payload => { creations.push(payload); return { id: `new-${creations.length}` }; };
    const service = surface === "remote" ? new RemoteDashboardService({ baseDir: root, createSession })
      : new LocalDashboardService({ title: "Defaults", defaultPort: 0, baseDir: root, configName: "defaults.json", providers: { createSession } });
    const view = { projects: [{ id: "p", name: "Project" }], agents: [], availableTools: [
      { id: "codex", supportsDangerous: true }, { id: "cline", supportsDangerous: false },
    ] };
    if (surface === "remote") { service.config.server_port = 0; service.syncView(view); } else service.sync({ view });
    services.push(service); const status = await service.start();
    const request = patch => fetch(`${status.url}/api/session/create`, { method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ projectId: "p", name: "New", aiToolId: "codex", ...patch }) });
    expect((await request({})).status).toBe(201);
    expect(creations.at(-1)).not.toHaveProperty("dangerous");
    for (const dangerous of [false, true]) {
      expect((await request({ dangerous })).status).toBe(201);
      expect(creations.at(-1).dangerous).toBe(dangerous);
    }
    expect((await request({ aiToolId: "cline", dangerous: true })).status).toBe(201);
    expect(creations.at(-1).dangerous).toBe(false);
    for (const dangerous of ["true", 1, null]) expect((await request({ dangerous })).status).toBe(400);
    expect(creations).toHaveLength(4);
  });

  it.each(["remote", "dashboard"])("distinguishes explicit Restart from activation on %s", async surface => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-restart-api-")); roots.push(root);
    const calls = [];
    const restartSession = async (...args) => { calls.push(args); return { id: args[0], active: true, restarted: args[1]?.restart === true }; };
    const service = surface === "remote" ? new RemoteDashboardService({ baseDir: root, restartSession })
      : new LocalDashboardService({ title: "Restart", defaultPort: 0, baseDir: root, configName: "restart.json", providers: { restartSession } });
    if (surface === "remote") service.config.server_port = 0;
    services.push(service); const status = await service.start();
    const request = body => fetch(`${status.url}/api/session/restart`, { method: "POST",
      headers: { "content-type": "application/json", origin: status.url }, body: JSON.stringify(body) });
    expect((await request({ id: "clicked" })).status).toBe(200);
    const restarted = await request({ id: "clicked", restart: true });
    expect(restarted.status).toBe(200);
    await expect(restarted.json()).resolves.toMatchObject({ id: "clicked", restarted: true });
    expect(calls).toEqual([["clicked"], ["clicked", { restart: true }]]);
    expect((await request({ id: "clicked", restart: "true" })).status).toBe(400);
    expect(calls).toHaveLength(2);
  });

  it("serves synchronized state on a loopback-only random port", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-web-"));
    roots.push(root);
    const service = new LocalDashboardService({ title: "Test", defaultPort: 0, baseDir: root, configName: "test.json" });
    services.push(service);
    service.sync({ language: "en", agents: [{ id: "a", name: "세션", status: "working" }] });
    const status = await service.start();
    const state = await fetch(`${status.url}/api/state`).then((response) => response.json());
    expect(state.title).toBe("Test");
    expect(state.language).toBe("en");
    expect(state.agents[0].name).toBe("세션");
  });

  it("serves the authenticated mobile PWA shell and live session state", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-pwa-"));
    roots.push(root);
    const mobileApkPath = path.join(root, "MultiAgent-Mobile.apk");
    fs.writeFileSync(mobileApkPath, "0123456789");
    const usageRefreshes = [];
    const usageSelections = [];
    const browserRequests = [];
    const service = new RemoteDashboardService({
      baseDir: root,
      mobileApkPath,
      usageProvider: async (refresh, historySelection) => {
        usageRefreshes.push(refresh);
        usageSelections.push(historySelection);
        return {
          updatedAt: 1_785_484_800_000,
          limits: [{
            limitId: "codex",
            limitName: "Codex",
            planType: "plus",
            primary: { usedPercent: 42, windowMinutes: 300, resetsAt: 1_785_488_400 },
            secondary: { usedPercent: 18, windowMinutes: 10_080, resetsAt: 1_786_089_600 },
            credits: { hasCredits: false, unlimited: false, balance: null },
            updatedAt: 1_785_484_800_000,
          }],
          tokens: {
            events: 12,
            inputTokens: 1_000,
            outputTokens: 250,
            cacheReadTokens: 400,
            cacheWriteTokens: 50,
            reasoningOutputTokens: 75,
            totalTokens: 1_775,
          },
          periods: {
            day: { events: 2, totalTokens: 180 },
            week: { events: 8, totalTokens: 920 },
            month: { events: 12, totalTokens: 1_775 },
          },
          timeline: [
            { date: "2026-08-07", events: 1, totalTokens: 120 },
            { date: "2026-08-08", events: 2, totalTokens: 180 },
          ],
        };
      },
      stateProvider: () => ({
        agents: [{
          id: "agent-1",
          name: "세션 1",
          project: "ProjectA",
          status: "working",
          output: "최근 출력",
          hook: { event: "waiting", interactive_question: "계속할까요?" },
        }],
      }),
      writePty: () => true,
      browserProvider: async (request) => {
        browserRequests.push(request);
        if (request.action === "status") {
          return {
            ok: true,
            agentId: request.agentId,
            activeTabId: "tab-1",
            tabs: [{
              tabId: "tab-1",
              title: "Local app",
              url: "http://127.0.0.1:3000/",
              canGoBack: false,
              canGoForward: true,
              loading: false,
            }],
          };
        }
        if (request.action === "frame") {
          return {
            ok: true,
            contentType: "image/jpeg",
            data: Buffer.from("jpeg-frame"),
            width: 640,
            height: 360,
            sourceWidth: 1280,
            sourceHeight: 720,
          };
        }
        return { ok: true };
      },
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([{ id: "agent-1", name: "세션 1", project: "ProjectA", status: "working" }]);
    service.syncView({
      language: "en",
      projects: [{ id: "p1", name: "ProjectA" }],
      agents: [
        { id: "agent-1", projectId: "p1" },
        { id: "agent-2", projectId: "p1" },
      ],
      groups: [{
        id: "screen-1",
        layout: {
          type: "split",
          direction: "h",
          children: [
            { type: "leaf", id: "leaf-1", tabs: ["agent-1"], activeIndex: 0 },
            { type: "leaf", id: "leaf-2", tabs: ["agent-2"], activeIndex: 0 },
          ],
          sizes: [0.5, 0.5],
        },
      }],
      activeGroupId: "screen-1",
    });

    const status = await service.start();
    const [page, appScript, touchScript, styles, manifest, worker, state, usage, apkDownload, apkHead, apkRange, apkBadRange] = await Promise.all([
      fetch(status.url),
      fetch(`${status.url}/pwa/app.js`),
      fetch(`${status.url}/pwa/terminal-touch.js`),
      fetch(`${status.url}/pwa/styles.css`),
      fetch(`${status.url}/manifest.webmanifest`),
      fetch(`${status.url}/sw.js`),
      fetch(`${status.url}/api/state`),
      fetch(`${status.url}/api/usage?refresh=1&period=year&year=2025`),
      fetch(`${status.url}/downloads/MultiAgent-Mobile.apk`),
      fetch(`${status.url}/downloads/MultiAgent-Mobile.apk`, { method: "HEAD" }),
      fetch(`${status.url}/downloads/MultiAgent-Mobile.apk`, {
        headers: { range: "bytes=2-5" },
      }),
      fetch(`${status.url}/downloads/MultiAgent-Mobile.apk`, {
        headers: { range: "bytes=99-120" },
      }),
    ]);
    const externalRoot = await fetch(status.url, {
      redirect: "manual",
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const externalLogin = await fetch(`${status.url}/login`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const externalDownload = await fetch(
      `${status.url}/downloads/MultiAgent-Mobile.apk`,
      { headers: { "cf-connecting-ip": "203.0.113.10" } },
    );
    const externalUsage = await fetch(`${status.url}/api/usage`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const browserTabs = await fetch(`${status.url}/api/browser/tabs?agentId=agent-1`);
    const browserTabsBody = await browserTabs.json();
    const browserFrame = await fetch(`${status.url}/api/browser/frame?agentId=agent-1&tabId=tab-1&quality=55`);
    const browserFrameBody = Buffer.from(await browserFrame.arrayBuffer()).toString();
    const browserAction = await fetch(`${status.url}/api/browser/action`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: JSON.stringify({ agentId: "agent-1", tabId: "tab-1", action: "pointer", x: 12, y: 24 }),
    });
    const crossOriginBrowserAction = await fetch(`${status.url}/api/browser/action`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ agentId: "agent-1", tabId: "tab-1", action: "reload" }),
    });
    const invalidBrowserAction = await fetch(`${status.url}/api/browser/action`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: JSON.stringify({ agentId: "agent-1", tabId: "tab-1", action: "cookies" }),
    });
    const externalBrowser = await fetch(`${status.url}/api/browser/tabs?agentId=agent-1`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const pushKey = await fetch(`${status.url}/api/push/public-key`).then((response) => response.json());
    const pushSubscription = await fetch(`${status.url}/api/push/subscription`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: JSON.stringify({
        endpoint: "https://push.example.test/device-1",
        keys: { p256dh: "p256dh-key", auth: "auth-key" },
      }),
    });
    const throttledUsage = await fetch(`${status.url}/api/usage?refresh=1`);
    const invalidUsage = await fetch(`${status.url}/api/usage?period=quarter&year=2025`);
    const pageBody = await page.text();
    const appScriptBody = await appScript.text();
    expect(appScriptBody).toContain("from './usage-view.js'");
    const usageResponse = await fetch(`${status.url}/pwa/usage-view.js`);
    expect(usageResponse.status).toBe(200);
    const usageScriptBody = await usageResponse.text();
    const [editorScript, terminalScript] = await Promise.all(['session-editor.js', 'live-terminals.js'].map(async file => {
      expect(appScriptBody).toContain("./" + file);
      const response = await fetch(status.url + '/pwa/' + file);
      expect(response.status).toBe(200);
      return response.text();
    }));
    const touchScriptBody = await touchScript.text();
    const stylesBody = await styles.text();
    const manifestBody = await manifest.json();
    const workerBody = await worker.text();
    const stateBody = await state.json();
    const usageBody = await usage.json();
    const apkBody = Buffer.from(await apkDownload.arrayBuffer()).toString();
    const apkRangeBody = Buffer.from(await apkRange.arrayBuffer()).toString();

    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(page.headers.get("permissions-policy")).toContain("microphone=(self)");
    expect(pageBody).toContain('id="voiceButton"');
    const voiceWorker = await fetch(status.url + "/pwa/voice/dictation-worker.js");
    expect(voiceWorker.headers.get("content-security-policy")).toContain("wasm-unsafe-eval");
    expect(await voiceWorker.text()).toContain("whisper-base");
    const engine = await fetch(status.url + "/pwa/voice/transformers.min.js");
    expect(engine.status).toBe(200);
    expect((await engine.text()).length).toBeGreaterThan(100000);
    expect(pageBody).toContain("Acedia Remote");
    expect(pageBody).toContain('id="openSearchResult"');
    expect(pageBody).toContain('id="relatedSearchResults"');
    expect(appScriptBody).toContain('bindSessionSearch();');
    expect(pageBody).toContain("/manifest.webmanifest");
    expect(pageBody).toContain("Remote Monitor");
    expect(pageBody).toContain("interactive-widget=resizes-content");
    expect(pageBody).toContain("/pwa/terminal-touch.js");
    expect(pageBody).toContain('id="attachmentButton"');
    expect(pageBody).toContain('id="attachmentInput" type="file" multiple');
    expect(pageBody).toContain('id="photoInput" type="file" accept="image/*" multiple');
    expect(pageBody).toContain('id="attachmentCount"');
    expect(pageBody).toContain('aria-label="이미지, 텍스트 문서 또는 ZIP 첨부"');
    expect(appScriptBody).toContain("ui.attachmentInput.accept = REMOTE_ATTACHMENT_ACCEPT");
    expect(pageBody).toContain('id="filePreviewOverlay"');
    expect(pageBody).toContain('id="filePreviewMarkdown"');
    expect(pageBody).not.toContain('id="filePreviewHtml"');
    expect(pageBody).toContain('id="filePreviewImage"');
    expect(pageBody).not.toContain('id="composerKeys"');
    expect(pageBody).toContain('id="sessionNavButton"');
    expect(pageBody).toContain('id="newSessionButton"');
    expect(pageBody).toContain('id="renameSessionButton"');
    expect(pageBody).toContain('id="sessionEditorOverlay"');
    expect(pageBody).toContain('id="androidDownloadButton"');
    expect(pageBody).toContain("SCREENS");
    expect(pageBody).toContain('id="documentsView"');
    expect(pageBody).toContain('id="documentList" role="tree"');
    expect(pageBody).toContain('id="documentHtmlLaunch"');
    expect(pageBody).toContain('id="documentOpenHtmlButton"');
    expect(pageBody).not.toContain('id="documentHtml"');
    expect(pageBody).toContain('id="usageView"');
    expect(pageBody).toContain('id="usageTotalTokens"');
    expect(pageBody).toContain('id="usageHistoryMode"');
    expect(pageBody).toContain('id="usageYearSelect"');
    expect(pageBody).toContain('id="usageMonthSelect"');
    expect(pageBody).toContain('id="usageWeekSelect"');
    expect(pageBody).toContain('data-usage-period="year"');
    expect(pageBody).toContain('id="usageChart"');
    expect(pageBody).toContain('id="mobileSessionsButton"');
    expect([...pageBody.matchAll(/data-filter="([^"]+)"/g)].map(match => match[1])).toEqual(['all', 'active', 'favorites', 'sleeping']);
    const sessionState = await fetch(`${status.url}/pwa/session-state.js`);
    expect(sessionState.status).toBe(200);
    expect(sessionState.headers.get('cache-control')).toBe('no-cache');
    expect(await sessionState.text()).toContain('export function matchesSessionFilter');
    expect(pageBody).toContain('id="restartSessionButton" type="button">활성화</button>');
    expect(pageBody).toContain('data-mode="browser"');
    expect(pageBody).toContain('id="browserViewport"');
    expect(pageBody).toContain('id="browserAddressInput"');
    expect(pageBody).not.toContain('id="mobileScreensButton"');
    expect(pageBody).not.toContain('id="mobileQuestionsButton"');
    expect(pageBody).toContain('id="overviewButton" type="button" hidden');
    expect(pageBody).toContain('id="mobileMonitorButton" type="button" hidden');
    expect(pageBody).toContain('class="monitor-strip" aria-label="세션 상태 요약" hidden');
    expect(appScriptBody).toContain("function renderScreen()");
    expect(appScriptBody).toContain("function renderScreenChat(container, data, agent)");
    expect(appScriptBody).toContain("function syncScreenChats(screen = selectedScreen())");
    expect(appScriptBody).toContain('dataset.screenPaneMode = mode');
    expect(appScriptBody).toContain('"remote-workspace-locked"');
    expect(appScriptBody).toContain("function renderMonitor()");
    expect(appScriptBody).toContain("function renderDocuments()");
    expect(appScriptBody).toContain("function buildDocumentTree(documents)");
    expect(appScriptBody).toContain("function appendDocumentTree(container, node, projectId, query");
    expect(appScriptBody).toContain("const documentExpandedFolders = new Map()");
    expect(usageScriptBody).toContain("function renderUsage()");
    expect(usageScriptBody).toContain("function renderUsageChart()");
    expect(usageScriptBody).toContain("function formatTokenCount(value)");
    const usageHistoryRenderer = usageScriptBody.slice(
      usageScriptBody.indexOf("function renderUsageHistory()"),
      usageScriptBody.indexOf("function renderUsage()"),
    );
    expect(usageHistoryRenderer).not.toContain("usageSelection =");
    expect(usageScriptBody).toContain("const requestedSelection = { ...usageSelection };");
    expect(usageScriptBody).toContain("period: requestedSelection.mode");
    expect(appScriptBody).toContain("ui.appShell.dataset.view = selection.type");
    expect(appScriptBody).toContain("function setSessionViewMode(mode)");
    expect(appScriptBody).toContain("function loadRemoteBrowserFrame()");
    expect(appScriptBody).toContain('fetch(remotePath(`/api/browser/frame?${query}`');
    expect(appScriptBody).toContain('fetch(remotePath("/api/browser/action"');
    expect(appScriptBody).toContain("function remoteBrowserPoint(clientX, clientY)");
    expect(appScriptBody).toContain("function requestSessionActivation(agentId");
    expect(appScriptBody).toContain("async function cancelSession(agentId)");
    expect(appScriptBody).toContain('fetch(remotePath("/api/session/cancel"');
    expect(editorScript).toContain('"/api/session/create"');
    expect(editorScript).toContain('"/api/session/rename"');
    expect(editorScript).toContain("function openCreateSessionEditor()");
    expect(editorScript).toContain("function openRenameSessionEditor()");
    expect(appScriptBody).toContain("function waitForSessionReady(agentId)");
    expect(appScriptBody).toContain("SESSION_ACTIVATION_TIMEOUT_MS = 30_000");
    expect(appScriptBody).toContain('activeFilter === "active"');
    expect(appScriptBody).toContain('rawStatus === "recovering"');
    expect(appScriptBody).toContain('const agentInitializing = (agent)');
    expect(appScriptBody).toContain('inactive && sessionViewMode !== "chat"');
    expect(appScriptBody).toContain("dataset.sessionMode = sessionViewMode");
    expect(appScriptBody).toContain('fetch(remotePath("/api/attachment"');
    expect(usageScriptBody).toContain("refreshPending");
    expect(usageScriptBody).toContain("usageRefreshPollTimer");
    expect(appScriptBody).toContain("function clipboardAttachmentFiles(event)");
    expect(appScriptBody).toContain("function handleComposerPaste(event)");
    expect(appScriptBody).toContain('addEventListener("paste", handleComposerPaste)');
    expect(appScriptBody).toContain('addAttachments(files, { source: "clipboard" })');
    expect(appScriptBody).toContain("function handleComposerImageDrop(event)");
    expect(appScriptBody).toContain('addEventListener("drop", handleComposerImageDrop)');
    expect(appScriptBody).toContain('addAttachments(files, { source: "drop" })');
    expect(appScriptBody).toContain("function openChatFilePreview(agentId, projectId, rawPath, kind)");
    expect(appScriptBody).toContain("async function openChatHtmlDocument(agentId, projectId, rawPath)");
    expect(appScriptBody).toContain('if (kind === "html")');
    expect(appScriptBody).toContain("await openRemoteHtmlPreview(projectId, path, agentId)");
    const markupResponse = await fetch(`${status.url}/pwa/chat-markup.js`);
    expect(markupResponse.status).toBe(200);
    const markupBody = await markupResponse.text();
    expect(markupBody).toContain('if (/\\.(?:html|htm)$/i.test(path)) return "html";');
    expect(appScriptBody).toContain("async function openRemoteHtmlPreview(projectId, relativePath, agentId");
    expect(appScriptBody).toContain("window.__MULTIAGENT_NATIVE_EXTERNAL_PREVIEW__");
    expect(appScriptBody).toContain('query.set("format", "json")');
    expect(appScriptBody).not.toContain("function inlineRemoteHtmlAssets(html, context)");
    expect(appScriptBody).toContain('fetch(remotePath(`/api/files/image?${query}`');
    expect(appScriptBody).toContain('closest(".chat-file-link")');
    expect(markupBody).toContain("CHAT_FILE_PATH_RE");
    expect(appScriptBody).toContain("function syncMobileAppDownload(info)");
    expect(appScriptBody).toContain("function ensureBackgroundPush(registration)");
    expect(terminalScript).toContain("function syncVisualViewport()");
    expect(appScriptBody).toContain("function resizeComposerInput()");
    expect(appScriptBody).toContain("input.scrollHeight + borderHeight");
    expect(appScriptBody).toContain('input.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden"');
    expect(terminalScript).toContain('style.setProperty("--visual-viewport-height"');
    expect(terminalScript).toContain('classList.toggle("keyboard-visible"');
    expect(terminalScript).toContain("availableHeight / naturalHeight");
    expect(terminalScript).not.toContain("Math.ceil(element.offsetHeight * scale)");
    expect(appScriptBody).toContain('fetch(remotePath("/api/push/subscription"');
    expect(appScriptBody).toContain('fetch(remotePath("/api/monitor/device"');
    expect(appScriptBody).toContain('type: "multiagent:start-native-monitor"');
    expect(appScriptBody).toContain('fetch(remotePath("/api/mobile/device"');
    expect(appScriptBody).toContain('type: "multiagent:register-native-session-access"');
    expect(appScriptBody).not.toContain("/api/push/native-subscription");
    expect(appScriptBody).not.toContain("ExpoPushToken");
    expect(appScriptBody).not.toContain("compactWorkspaceMedia.matches");
    expect(terminalScript).toContain("MultiAgentTerminalTouch?.install");
    expect(touchScriptBody).toContain("function scrollLinesImmediately");
    expect(touchScriptBody).toContain('addEventListener("touchmove"');
    expect(stylesBody).toContain(".monitor-board");
    expect(stylesBody).toContain(".screen-layout");
    expect(stylesBody).toContain(".screen-pane-mode");
    expect(stylesBody).toContain(".screen-chat-view");
    expect(stylesBody).toContain("html.remote-workspace-locked .workspace");
    expect(stylesBody).toContain("html.remote-workspace-locked .chat-view");
    expect(stylesBody).toContain("html.remote-workspace-locked .usage-view");
    expect(stylesBody).toContain(".session-nav-button:hover");
    expect(stylesBody).toContain(".documents-layout");
    expect(stylesBody).toContain(".document-folder-row");
    expect(stylesBody).toContain("grid-template-rows: auto auto minmax(0, 1fr)");
    expect(stylesBody).not.toContain("max-height: 625px");
    expect(stylesBody).toContain(".usage-provider-grid");
    expect(stylesBody).toContain(".usage-token-grid");
    expect(stylesBody).toContain(".usage-period-grid");
    expect(stylesBody).toContain(".usage-chart-bar");
    expect(stylesBody).toContain(".usage-remaining-progress");
    expect(stylesBody).toContain('.app-shell[data-view="session"] .chat-view');
    expect(stylesBody).toMatch(/\.composer textarea \{[^}]*width: 100%[^}]*border: 0/);
    expect(stylesBody).toContain("max-height: min(220px, 34dvh)");
    expect(stylesBody).toMatch(/\.composer-toolbar \{[^}]*display: flex[^}]*user-select: none/);
    expect(stylesBody).toContain(".composer-attachment");
    expect(stylesBody).toContain(".composer.drag-active::after");
    expect(stylesBody).toContain(".file-preview-overlay");
    expect(stylesBody).not.toContain(".file-preview-html");
    expect(stylesBody).toContain(".chat-file-link");
    expect(stylesBody).toContain(".session-head-actions");
    expect(stylesBody).toContain(".session-editor-overlay");
    expect(stylesBody).toContain(".browser-panel");
    expect(stylesBody).toContain("touch-action: none");
    expect(stylesBody).toContain(".nav-add-button");
    expect(stylesBody).toContain('[data-session-mode="chat"] .question-panel');
    expect(pageBody).toContain('width=device-width, initial-scale=1');
    expect(pageBody).not.toContain('maximum-scale=1');
    expect(pageBody).not.toContain('user-scalable=no');
    expect(stylesBody).toContain('html { touch-action: pan-x pan-y pinch-zoom; }');
    expect(stylesBody).toContain('touch-action: pan-y;');
    expect(stylesBody).toContain("--visual-viewport-height: 100dvh");
    expect(stylesBody).toContain("html.keyboard-visible .mobile-nav");
    expect(terminalScript).toContain("mobile streams only its selected pane");
    expect(stylesBody).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(stylesBody).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(manifestBody.display).toBe("standalone");
    expect(worker.headers.get("service-worker-allowed")).toBe("/");
    expect(workerBody).toContain("notificationclick");
    expect(workerBody).toContain('multiagent-remote-v157');
    expect(pageBody).toContain('id="childSessionVisibility"');
    for (const status of ['idle', 'stopped', 'sleeping']) expect(pageBody).toContain(`data-child-visibility="${status}"`);
    for (const asset of ['session-notes.js', 'session-notes.css', 'session-notes-client.js']) expect(workerBody).toContain(`/pwa/${asset}`);
    expect(workerBody).toContain('/pwa/usage-sessions.js');
    expect(workerBody).toContain('/pwa/usage-view.js');
    expect(workerBody).toContain('/pwa/session-editor.js');
    expect(workerBody).toContain('/pwa/live-terminals.js');
    expect(pageBody).toContain('type="module" src="/pwa/startup.js"');
    for (const name of ["workspace-shell.js", "markdown-blocks.js", "dom.js", "i18n.js", "translations.js", "chat-markup.js", "image-annotation.js", "chat-render.js", "chat-history.js", "chat-prompt.js", "requests.js", "attachments.js", "session-model.js", "session-state.js", "session-tree.js", "chat-requests.js", "queue-delivery.js", "codex-quota.js"]) {
      const module = await fetch(`${status.url}/pwa/${name}`);
      expect(module.status).toBe(200);
      expect(module.headers.get("content-type")).toContain("javascript");
      expect(module.headers.get("cache-control")).toBe("no-cache");
      expect(workerBody).toContain(`/pwa/${name}`);
      if (name === 'codex-quota.js') expect(await module.text()).toContain('export function codexQuotaInfo');
    }
    expect(workerBody).toContain('addEventListener("push"');
    expect(workerBody).toContain('pathname.startsWith("/downloads/")');
    expect(workerBody).toContain('pathname.startsWith("/preview/")');
    expect(stateBody.pwa).toBe(true);
    expect(stateBody.language).toBe("en");
    service.syncView({ ...service.view, language: "ja" });
    expect((await fetch(`${status.url}/api/state`).then(r => r.json())).language).toBe("ja");
    expect((await fetch(`${status.url}/auth/mode`).then(r => r.json())).language).toBe("ja");
    expect(stateBody.mobileApp).toEqual({
      available: true,
      downloadUrl: "/downloads/Acedia-Mobile.apk",
      filename: "MultiAgent-Mobile.apk",
      size: 10,
      architecture: "arm64-v8a",
      minAndroidApi: 24,
    });
    expect(stateBody.agents[0].output).toBe("최근 출력");
    expect(stateBody.agents[0].hook.interactive_question).toBe("계속할까요?");
    expect(stateBody.view.projects[0].name).toBe("ProjectA");
    expect(stateBody.view.groups[0].id).toBe("screen-1");
    expect(stateBody.view.activeGroupId).toBe("screen-1");
    expect(usageBody.limits[0]).toMatchObject({
      limitId: "codex",
      primary: { usedPercent: 42, windowMinutes: 300 },
    });
    expect(usageBody.tokens).toMatchObject({
      events: 12,
      inputTokens: 1_000,
      totalTokens: 1_775,
    });
    expect(usageBody.periods).toMatchObject({
      day: { totalTokens: 180 },
      week: { totalTokens: 920 },
      month: { totalTokens: 1_775 },
    });
    expect(usageBody.timeline).toHaveLength(2);
    expect(usageRefreshes).toEqual([true, false]);
    expect(usageSelections).toEqual([{ mode: "year", year: 2025 }, null]);
    expect(throttledUsage.status).toBe(200);
    expect(invalidUsage.status).toBe(400);
    expect(apkDownload.status).toBe(200);
    expect(apkDownload.headers.get("content-type")).toBe("application/vnd.android.package-archive");
    expect(apkDownload.headers.get("content-disposition")).toContain("Acedia-Mobile.apk");
    expect(apkBody).toBe("0123456789");
    expect(apkHead.status).toBe(200);
    expect(apkHead.headers.get("content-length")).toBe("10");
    expect(apkRange.status).toBe(206);
    expect(apkRange.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(apkRangeBody).toBe("2345");
    expect(apkBadRange.status).toBe(416);
    expect(apkBadRange.headers.get("content-range")).toBe("bytes */10");
    expect(externalRoot.status).toBe(302);
    expect(externalRoot.headers.get("location")).toBe("/login");
    expect(externalLogin.status).toBe(200);
    expect(externalDownload.status).toBe(401);
    expect(externalUsage.status).toBe(401);
    expect(browserTabs.status).toBe(200);
    expect(browserTabsBody.activeTabId).toBe("tab-1");
    expect(browserFrame.status).toBe(200);
    expect(browserFrame.headers.get("content-type")).toBe("image/jpeg");
    expect(browserFrame.headers.get("cache-control")).toContain("no-store");
    expect(browserFrame.headers.get("x-browser-source-width")).toBe("1280");
    expect(browserFrameBody).toBe("jpeg-frame");
    expect(browserAction.status).toBe(200);
    expect(crossOriginBrowserAction.status).toBe(403);
    expect(invalidBrowserAction.status).toBe(400);
    expect(externalBrowser.status).toBe(401);
    expect(browserRequests).toEqual(expect.arrayContaining([
      expect.objectContaining({ agentId: "agent-1", action: "status" }),
      expect.objectContaining({ agentId: "agent-1", action: "frame", body: expect.objectContaining({ tabId: "tab-1" }) }),
      expect.objectContaining({ agentId: "agent-1", action: "pointer", body: expect.objectContaining({ x: 12, y: 24 }) }),
    ]));
    expect(pushKey.supported).toBe(true);
    expect(pushKey.publicKey).toBeTruthy();
    expect(pushSubscription.status).toBe(201);
    const pushRemoval = await fetch(`${status.url}/api/push/subscription`, {
      method: 'DELETE', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://push.example.test/device-1' }),
    });
    expect(pushRemoval.status).toBe(200);
    expect(await pushRemoval.json()).toEqual({ subscribed: false });
    expect(service.pushService.subscriptions).toHaveLength(0);
    const loginBody = await externalLogin.text();
    // The heading text is set at runtime by login.js per auth mode; assert on
    // stable markup instead (brand + the elements login.js drives).
    expect(loginBody).toContain("Acedia Remote");
    expect(loginBody).toContain('id="startLogin"');
    expect(loginBody).toContain('id="deviceCode"');
  });

  it("lists and reads sandboxed Markdown/HTML project documents", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-docs-"));
    roots.push(root);
    const projectRoot = path.join(root, "project");
    const otherProjectRoot = path.join(root, "other-project");
    fs.mkdirSync(path.join(projectRoot, "docs"), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, "assets"), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, "automation"), { recursive: true });
    fs.mkdirSync(otherProjectRoot, { recursive: true });
    fs.mkdirSync(path.join(projectRoot, "node_modules"), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, ".build-tools", "android-sdk"), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, ".codex"), { recursive: true });
    const markdownSource = "# Remote 문서\n\n[다음](../docs/README.md)\n\n![이미지](/docs/preview.png)\n\n<script>alert(1)</script>\n";
    fs.writeFileSync(path.join(projectRoot, "docs", "README.md"), markdownSource);
    fs.writeFileSync(path.join(projectRoot, "docs", "preview.html"), '<link rel="stylesheet" href="preview.css"><link rel="stylesheet" href="/assets/root.css"><h1>Preview</h1><a href="/docs/README.md">Markdown</a><script src="preview.js"></script>');
    fs.writeFileSync(path.join(otherProjectRoot, "other.html"), "<h1>Other project</h1>");
    fs.writeFileSync(path.join(projectRoot, "docs", "preview.css"), "body { background: url(preview.png); }");
    fs.writeFileSync(path.join(projectRoot, "docs", "preview.js"), "document.body.dataset.preview = 'ready';");
    const imageBytes = Buffer.from("89504e470d0a1a0a00000000", "hex");
    fs.writeFileSync(path.join(projectRoot, "docs", "preview.png"), imageBytes);
    fs.writeFileSync(path.join(projectRoot, "assets", "root.css"), "body { color: cyan; }");
    fs.writeFileSync(
      path.join(projectRoot, "automation", "index.html"),
      '<!doctype html><title>Automation Test Results</title><script src="/bower_components/dustjs-linkedin/dist/dust-full.min.js"></script><div id="output"></div><script>$.getJSON("index.json", function () {});</script>',
    );
    fs.writeFileSync(path.join(projectRoot, "automation", "index.json"), `\uFEFF${JSON.stringify({
      title: "P54 Automation",
      reportCreatedOn: "2026.08.24-02.14.18",
      succeeded: 1,
      succeededWithWarnings: 0,
      failed: 0,
      notRun: 0,
      inProcess: 0,
      totalDuration: 0.25,
      devices: [{ platform: "WindowsEditor" }],
      tests: [{
        fullTestPath: "AX.PostProcess.CameraMotionBlur.Binding",
        state: "Success",
        duration: 0.012,
        warnings: 0,
        entries: [{ event: { type: "Warning", message: "<script>bad()</script>" } }],
        artifacts: [],
      }],
    })}`);
    fs.writeFileSync(path.join(projectRoot, "docs", "large.png"), "");
    fs.truncateSync(path.join(projectRoot, "docs", "large.png"), 25 * 1024 * 1024 + 1);
    fs.writeFileSync(path.join(projectRoot, "notes.txt"), "plain text");
    fs.writeFileSync(path.join(projectRoot, "docs", "blocked.bin"), "not allowed");
    fs.writeFileSync(path.join(projectRoot, "node_modules", "hidden.md"), "# hidden");
    fs.writeFileSync(path.join(projectRoot, ".build-tools", "android-sdk", "cmake.org.html"), "<h1>Build tool</h1>");
    fs.writeFileSync(path.join(projectRoot, ".codex", "instructions.md"), "# internal");
    fs.writeFileSync(path.join(root, "outside.md"), "# outside");
    fs.writeFileSync(path.join(projectRoot, "docs", "large.md"), Buffer.alloc(2 * 1024 * 1024 + 1, 65));

    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncView({
      projects: [
        { id: "local", name: "Local", folder: projectRoot },
        { id: "other", name: "Other", folder: otherProjectRoot },
        { id: "ssh", name: "SSH", folder: "/remote/project", sshHostId: "host-1" },
      ],
      agents: [
        { id: "agent-root", projectId: "local" },
        { id: "agent-local", projectId: "local", folder: path.join(projectRoot, "docs") },
        { id: "agent-outside", projectId: "local", folder: root },
      ],
      groups: [],
    });
    service.syncAgents([
      { id: "agent-root", name: "Root", status: "done", tool: "codex" },
      { id: "agent-local", name: "Docs", status: "done", tool: "codex" },
      { id: "agent-outside", name: "Outside", status: "done", tool: "codex" },
      { id: "agent-live-only", name: "Legacy", status: "done", tool: "codex" },
    ]);
    const status = await service.start();

    const listResponse = await fetch(`${status.url}/api/docs?projectId=local`);
    const list = await listResponse.json();
    const markdown = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "docs/README.md" })}`,
    ).then((response) => response.json());
    const html = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "docs/preview.html" })}`,
    ).then((response) => response.json());
    const absoluteMarkdown = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: path.join(projectRoot, "docs", "README.md") })}`,
    );
    const slashDriveMarkdown = process.platform === "win32"
      ? await fetch(`${status.url}/api/docs/read?${new URLSearchParams({
        projectId: "local",
        path: `/${path.join(projectRoot, "docs", "README.md").replaceAll("\\", "/")}`,
      })}`)
      : null;
    const otherProjectHtml = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({
        projectId: "local",
        agentId: "agent-local",
        path: path.join(otherProjectRoot, "other.html"),
      })}`,
    ).then((response) => response.json());
    const image = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local", path: "docs/preview.png" })}`,
    );
    const imageBody = Buffer.from(await image.arrayBuffer());
    const cwdMarkdown = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", agentId: "agent-local", path: "README.md" })}`,
    ).then((response) => response.json());
    const legacyAgentMarkdown = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", agentId: "agent-live-only", path: "docs/README.md" })}`,
    );
    const cwdImage = await fetch(
      `${status.url}/api/files/asset?${new URLSearchParams({ projectId: "local", agentId: "agent-local", path: "preview.png" })}`,
    );
    const projectRelativeImage = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local", agentId: "agent-root", path: "docs/preview.png" })}`,
    );
    const cwdCss = await fetch(
      `${status.url}/api/files/asset?${new URLSearchParams({ projectId: "local", agentId: "agent-local", path: "preview.css" })}`,
    );
    const outsideAgent = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", agentId: "agent-outside", path: "outside.md" })}`,
    );
    const imageTraversal = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local", path: "../outside.md" })}`,
    );
    const imageUnsupported = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local", path: "notes.txt" })}`,
    );
    const imageOversized = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local", path: "docs/large.png" })}`,
    );
    const traversal = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "../outside.md" })}`,
    );
    const absoluteOutside = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: path.join(root, "outside.md") })}`,
    );
    const unsupported = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "notes.txt" })}`,
    );
    const unsupportedBinary = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "docs/blocked.bin" })}`,
    );
    const oversized = await fetch(
      `${status.url}/api/docs/read?${new URLSearchParams({ projectId: "local", path: "docs/large.md" })}`,
    );
    const ssh = await fetch(`${status.url}/api/docs?projectId=ssh`);
    const previewIssueUrl = `${status.url}/api/docs/preview?${new URLSearchParams({
      projectId: "local",
      path: "docs/preview.html",
    })}`;
    const previewIssue = await fetch(previewIssueUrl, { redirect: "manual" });
    const nativePreviewIssue = await fetch(`${previewIssueUrl}&format=json`);
    const nativePreview = await nativePreviewIssue.json();
    const previewLocation = previewIssue.headers.get("location");
    const previewUrl = new URL(previewLocation, status.url);
    const previewToken = previewLocation.split("/")[2];
    const previewHtml = await fetch(previewUrl, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    const previewHtmlBody = await previewHtml.text();
    const previewCss = await fetch(new URL("preview.css", previewUrl));
    const previewScript = await fetch(new URL("preview.js", previewUrl));
    const previewImage = await fetch(new URL("preview.png", previewUrl));
    const previewRootCss = await fetch(`${status.url}/preview/${previewToken}/assets/root.css`);
    const previewMarkdown = await fetch(new URL("README.md", previewUrl));
    const previewMarkdownBody = await previewMarkdown.text();
    const previewMarkdownHead = await fetch(new URL("README.md", previewUrl), { method: "HEAD" });
    const previewUnsupported = await fetch(new URL("blocked.bin", previewUrl));
    const previewOversized = await fetch(new URL("large.md", previewUrl));
    const automationIssue = await fetch(`${status.url}/api/docs/preview?${new URLSearchParams({
      projectId: "local",
      path: "automation/index.html",
    })}`, { redirect: "manual" });
    const automationPreview = await fetch(new URL(automationIssue.headers.get("location"), status.url));
    const automationBody = await automationPreview.text();
    const unauthorizedPreviewIssue = await fetch(previewIssueUrl, {
      redirect: "manual",
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });

    expect(listResponse.status).toBe(200);
    expect(list.documents.map((document) => document.path)).toEqual([
      "automation/index.html",
      "docs/large.md",
      "docs/preview.html",
      "docs/README.md",
    ]);
    expect(list.documents.some((document) => document.path.includes("node_modules"))).toBe(false);
    expect(list.documents.some((document) => document.path.includes(".build-tools"))).toBe(false);
    expect(list.documents.some((document) => document.path.includes(".codex"))).toBe(false);
    expect(markdown).toMatchObject({ kind: "markdown", path: "docs/README.md", content: markdownSource });
    expect(html.kind).toBe("html");
    expect(html.content).toContain("<script");
    expect(absoluteMarkdown.status).toBe(200);
    if (slashDriveMarkdown) expect(slashDriveMarkdown.status).toBe(200);
    expect(otherProjectHtml).toMatchObject({
      project: { id: "other", name: "Other" },
      path: "other.html",
      basePath: "other.html",
    });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("x-content-type-options")).toBe("nosniff");
    expect(imageBody).toEqual(imageBytes);
    expect(cwdMarkdown).toMatchObject({ kind: "markdown", basePath: "README.md", path: "docs/README.md" });
    expect(legacyAgentMarkdown.status).toBe(200);
    expect(cwdImage.status).toBe(200);
    expect(cwdImage.headers.get("content-type")).toBe("image/png");
    expect(projectRelativeImage.status).toBe(200);
    expect(projectRelativeImage.headers.get("content-type")).toBe("image/png");
    expect(cwdCss.status).toBe(200);
    expect(cwdCss.headers.get("content-type")).toContain("text/css");
    expect(await cwdCss.text()).toContain("url(preview.png)");
    expect(outsideAgent.status).toBe(403);
    expect(imageTraversal.status).toBe(403);
    expect(imageUnsupported.status).toBe(415);
    expect(imageOversized.status).toBe(413);
    expect(traversal.status).toBe(403);
    expect(absoluteOutside.status).toBe(200); // Direct PC owner can open explicit result paths.
    expect(unsupported.status).toBe(200); // Explicit text-file links now open in the protected reader.
    expect((await unsupported.json()).kind).toBe('text');
    expect(unsupportedBinary.status).toBe(415);
    expect(oversized.status).toBe(413);
    expect(ssh.status).toBe(409);
    expect(previewIssue.status).toBe(302);
    expect(nativePreviewIssue.status).toBe(200);
    expect(nativePreview).toMatchObject({ expiresInSeconds: 900 });
    expect(nativePreview.url).toMatch(/^\/preview\/[A-Za-z0-9_-]{43}\/docs\/preview\.html$/);
    expect(previewLocation).toMatch(/^\/preview\/[A-Za-z0-9_-]{43}\/docs\/preview\.html$/);
    expect(previewHtml.status).toBe(200);
    expect(previewHtml.headers.get("content-type")).toContain("text/html");
    expect(previewHtml.headers.get("content-security-policy")).toContain("sandbox allow-scripts allow-downloads");
    expect(previewHtml.headers.get("content-security-policy")).not.toContain("allow-same-origin");
    expect(previewHtml.headers.get("referrer-policy")).toBe("no-referrer");
    expect(previewHtml.headers.get("access-control-allow-origin")).toBe("null");
    expect(previewHtmlBody).toContain('href="preview.css"');
    expect(previewHtmlBody).toContain(`href="/preview/${previewToken}/assets/root.css"`);
    expect(previewHtmlBody).toContain(`href="/preview/${previewToken}/docs/README.md"`);
    expect(previewCss.status).toBe(200);
    expect(await previewCss.text()).toContain("url(preview.png)");
    expect(previewScript.status).toBe(200);
    expect(previewScript.headers.get("content-type")).toContain("text/javascript");
    expect(previewImage.status).toBe(200);
    expect(previewRootCss.status).toBe(200);
    expect(await previewRootCss.text()).toContain("color: cyan");
    expect(previewMarkdown.status, previewMarkdown.status === 200 ? undefined : previewMarkdownBody).toBe(200);
    expect(previewMarkdown.headers.get("content-type")).toContain("text/html");
    expect(previewMarkdown.headers.get("content-security-policy")).toContain("script-src 'none'");
    expect(previewMarkdown.headers.get("content-security-policy")).not.toContain("allow-scripts");
    expect(previewMarkdownBody).toContain("<h1>Remote 문서</h1>");
    expect(previewMarkdownBody).toContain('href="../docs/README.md"');
    expect(previewMarkdownBody).toContain(`src="/preview/${previewToken}/docs/preview.png"`);
    expect(previewMarkdownBody).not.toContain("<script>alert(1)</script>");
    expect(previewMarkdownHead.status).toBe(200);
    expect(await previewMarkdownHead.text()).toBe("");
    expect(Number(previewMarkdownHead.headers.get("content-length"))).toBe(Buffer.byteLength(previewMarkdownBody));
    expect(previewUnsupported.status).toBe(415);
    expect(previewOversized.status).toBe(413);
    expect(unauthorizedPreviewIssue.status).toBe(401);
    expect(automationIssue.status).toBe(302);
    expect(automationPreview.status).toBe(200);
    expect(automationBody).toContain("P54 Automation");
    expect(automationBody).toContain("AX.PostProcess.CameraMotionBlur.Binding");
    expect(automationBody).toContain("테스트 이름 또는 상태 검색");
    expect(automationBody).toContain("&lt;script&gt;bad()&lt;/script&gt;");
    expect(automationBody).not.toContain("<script>bad()</script>");
    expect(automationBody).not.toContain("bower_components");

    service.htmlPreviews.get(previewToken).expiresAt = 0;
    const expiredPreview = await fetch(previewUrl);
    expect(expiredPreview.status).toBe(404);
  });

  it("accepts same-origin JSON input and blocks cross-origin commands", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-input-"));
    roots.push(root);
    const writes = [];
    const submissions = [];
    const activations = [];
    const cancellations = [];
    const creations = [];
    const renames = [];
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty(id, data) {
        writes.push({ id, data });
        return id === "agent-1";
      },
      async submitPty(id, message) {
        submissions.push({ id, message });
        return id === "agent-1";
      },
      restartSession(id) {
        activations.push(id);
        return true;
      },
      cancelSession(id) {
        cancellations.push(id);
        return id === "agent-1";
      },
      async createSession(payload) {
        creations.push(payload);
        await Promise.resolve();
        return { id: "agent-created" };
      },
      renameSession(payload) {
        renames.push(payload);
        return true;
      },
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([{ id: "agent-1", name: "Old name", project: "ProjectA" }]);
    service.syncView({
      projects: [{ id: "project-a", name: "ProjectA" }],
      agents: [{ id: "agent-1", projectId: "project-a" }],
      availableTools: [
        { id: "codex", label: "Codex", supportsDangerous: true },
        { id: "agy", label: "Antigravity CLI", supportsDangerous: true },
        { id: "none", label: "Shell only", supportsDangerous: false },
      ],
      groups: [],
    });
    const status = await service.start();

    const accepted = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-1", data: "계속 진행해줘\r" }),
    });
    const blocked = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.invalid", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ id: "agent-1", data: "malicious\r" }),
    });
    const requestId = `${Date.now()}-0123456789abcdef`;
    const submitOptions = {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-1", message: "한 번에 전송", requestId }),
    };
    const submitted = await fetch(`${status.url}/api/session/submit`, submitOptions);
    const replayed = await fetch(`${status.url}/api/session/submit`, submitOptions);
    expect(replayed.status).toBe(200);
    const blockedSubmit = await fetch(`${status.url}/api/session/submit`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://attacker.invalid", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ id: "agent-1", message: "malicious" }),
    });
    const activated = await fetch(`${status.url}/api/session/restart`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-offline" }),
    });
    const cancelled = await fetch(`${status.url}/api/session/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-1" }),
    });
    const inactiveCancel = await fetch(`${status.url}/api/session/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-offline" }),
    });
    const blockedCancel = await fetch(`${status.url}/api/session/cancel`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ id: "agent-1" }),
    });
    const created = await fetch(`${status.url}/api/session/create`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({
        projectId: "project-a",
        name: "Remote Codex",
        aiToolId: "codex",
        dangerous: true,
        codexPoolAccountId: "11111111-1111-4111-8111-111111111111",
      }),
    });
    const agyCreated = await fetch(`${status.url}/api/session/create`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ projectId: "project-a", name: "Remote Antigravity", aiToolId: "agy", dangerous: false }),
    });
    expect(agyCreated.status).toBe(201);
    const invalidRoutedAccount = await fetch(`${status.url}/api/session/create`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ projectId: "project-a", name: "Invalid routing", aiToolId: "codex", codexPoolAccountId: "../outside" }),
    });
    expect(invalidRoutedAccount.status).toBe(400);
    const unavailableTool = await fetch(`${status.url}/api/session/create`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({
        projectId: "project-a",
        name: "Blocked Claude",
        aiToolId: "claude",
      }),
    });
    const renamed = await fetch(`${status.url}/api/session/rename`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-1", name: "New name" }),
    });
    const blockedRename = await fetch(`${status.url}/api/session/rename`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ id: "agent-1", name: "Hacked" }),
    });

    expect(accepted.status).toBe(200);
    expect(writes).toEqual([{ id: "agent-1", data: "계속 진행해줘\r" }]);
    expect(blocked.status).toBe(403);
    expect(submitted.status).toBe(200);
    expect(blockedSubmit.status).toBe(403);
    expect(submissions).toEqual([{ id: "agent-1", message: "한 번에 전송" }]);
    expect(activated.status).toBe(200);
    expect(activations).toEqual(["agent-offline"]);
    expect(cancelled.status).toBe(200);
    await expect(cancelled.json()).resolves.toEqual({ ok: true, status: "idle" });
    expect(inactiveCancel.status).toBe(409);
    expect(blockedCancel.status).toBe(403);
    expect(cancellations).toEqual(["agent-1", "agent-offline"]);
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toEqual({ ok: true, id: "agent-created" });
    expect(creations).toEqual([{
      projectId: "project-a",
      name: "Remote Codex",
      aiToolId: "codex",
      dangerous: true,
      codexPoolAccountId: "11111111-1111-4111-8111-111111111111",
    }, { projectId: "project-a", name: "Remote Antigravity", aiToolId: "agy", dangerous: false }]);
    expect(unavailableTool.status).toBe(400);
    expect(renamed.status).toBe(202);
    expect(renames).toEqual([{ id: "agent-1", name: "New name" }]);
    expect(blockedRename.status).toBe(403);
  });

  it("authenticates browser and foreground-service monitoring and forwards hook events", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-push-api-"));
    roots.push(root);
    const calls = [];
    const pushService = {
      publicKey: () => "public-vapid",
      subscribe(login, value) {
        calls.push({ type: "subscribe", login, value });
        return { subscribed: true };
      },
      unsubscribe(login, endpoint) {
        calls.push({ type: "unsubscribe", login, endpoint });
        return { subscribed: false };
      },
      removeLogin: () => {},
      async notifyDone(value) {
        calls.push({ type: "notify-done", value });
        return { sent: 1 };
      },
      async notifyQuestion(value) {
        calls.push({ type: "notify-question", value });
        return { sent: 1 };
      },
    };
    const deviceMonitorService = {
      issue(login) {
        calls.push({ type: "issue-device", login });
        return { token: `ma1_${"A".repeat(43)}`, deviceId: "device-1", cursor: 100, expiresAt: 200 };
      },
      publish(value) {
        calls.push({ type: "publish-device", value });
      },
      removeLogin: () => {},
      close: () => {},
    };
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
      pushService,
      deviceMonitorService,
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([{ id: "agent-1", name: "Build", project: "ProjectA" }]);
    const status = await service.start();
    const value = {
      endpoint: "https://push.example.test/device-1",
      keys: { p256dh: "key", auth: "auth" },
    };

    const subscribed = await fetch(`${status.url}/api/push/subscription`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: JSON.stringify(value),
    });
    const blocked = await fetch(`${status.url}/api/push/subscription`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify(value),
    });
    const deviceIssued = await fetch(`${status.url}/api/monitor/device`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: "{}",
    });
    await service.notifyAgentDone({
      id: "agent-1",
      event: "done",
      session_id: "session-1",
    });
    await service.notifyAgentQuestion({
      id: "agent-1",
      event: "waiting",
      session_id: "session-1",
      interactive_question: true,
    });

    expect(subscribed.status).toBe(201);
    expect(deviceIssued.status).toBe(201);
    expect(blocked.status).toBe(403);
    expect(calls).toContainEqual({ type: "subscribe", login: "__local__", value });
    expect(calls).toContainEqual({ type: "issue-device", login: "__local__" });
    expect(calls).toContainEqual({
      type: "publish-device",
      value: {
        type: "agent-done",
        agentId: "agent-1",
        sessionId: "session-1",
        title: "ProjectA / Build",
      },
    });
    expect(calls).toContainEqual({
      type: "publish-device",
      value: {
        type: "agent-question",
        agentId: "agent-1",
        sessionId: "session-1",
        title: "ProjectA / Build",
      },
    });
    expect(calls).toContainEqual({
      type: "notify-done",
      value: {
        agentId: "agent-1",
        sessionId: "session-1",
        title: "ProjectA / Build",
      },
    });
    expect(calls).toContainEqual({
      type: "notify-question",
      value: {
        agentId: "agent-1",
        sessionId: "session-1",
        title: "ProjectA / Build",
      },
    });
  });

  it("issues revocable foreground-service tokens and long-polls privacy-safe events", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-monitor-api-"));
    roots.push(root);
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([{
      id: "agent-1",
      name: "Build",
      project: "ProjectA",
      tool: "codex",
      status: "working",
      output: "SECRET terminal output",
      hook: { prompt: "SECRET prompt" },
    }]);
    const status = await service.start();

    const blocked = await fetch(`${status.url}/api/monitor/device`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    const issuedResponse = await fetch(`${status.url}/api/monitor/device`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: "{}",
    });
    const issued = await issuedResponse.json();
    const mobileIssuedResponse = await fetch(`${status.url}/api/mobile/device`, {
      method: "POST",
      headers: { origin: status.url, "content-type": "application/json" },
      body: "{}",
    });
    const mobileIssued = await mobileIssuedResponse.json();
    const mobileSessionsResponse = await fetch(`${status.url}/api/mobile/sessions`, {
      headers: { authorization: `Bearer ${mobileIssued.token}` },
    });
    const mobileSessions = await mobileSessionsResponse.json();
    const mobileSessionsBlocked = await fetch(`${status.url}/api/mobile/sessions`, {
      headers: {
        authorization: `Bearer ${mobileIssued.token}`,
        origin: "https://evil.example",
      },
    });
    const mobileSessionsUnauthorized = await fetch(`${status.url}/api/mobile/sessions`);
    const polling = fetch(`${status.url}/api/monitor/device?cursor=${issued.cursor}`, {
      headers: { authorization: `Bearer ${issued.token}` },
    });
    await service.notifyAgentDone({
      id: "agent-1",
      event: "done",
      session_id: "session-1",
      terminal_output: "SECRET terminal output",
    });
    const eventResponse = await polling;
    const eventBody = await eventResponse.json();
    const mobileRevoked = await fetch(`${status.url}/api/mobile/device`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${mobileIssued.token}` },
    });
    const mobileRejected = await fetch(`${status.url}/api/mobile/sessions`, {
      headers: { authorization: `Bearer ${mobileIssued.token}` },
    });
    const revoked = await fetch(`${status.url}/api/monitor/device`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${issued.token}` },
    });
    const rejected = await fetch(`${status.url}/api/monitor/device?cursor=${eventBody.cursor}`, {
      headers: { authorization: `Bearer ${issued.token}` },
    });

    expect(blocked.status).toBe(403);
    expect(issuedResponse.status).toBe(201);
    expect(issued.token).toMatch(/^ma1_[A-Za-z0-9_-]{43}$/);
    expect(mobileIssuedResponse.status).toBe(201);
    expect(mobileIssued.token).toMatch(/^ma1_[A-Za-z0-9_-]{43}$/);
    expect(mobileSessionsResponse.status).toBe(200);
    expect(mobileSessions.sessions).toEqual([{
      id: "agent-1",
      name: "Build",
      projectId: "",
      project: "ProjectA",
      tool: "codex",
      status: "working",
      active: true,
    }]);
    expect(JSON.stringify(mobileSessions)).not.toContain("SECRET");
    expect(mobileSessionsBlocked.status).toBe(403);
    expect(mobileSessionsUnauthorized.status).toBe(401);
    expect(eventResponse.status).toBe(200);
    expect(eventBody.events).toEqual([expect.objectContaining({
      type: "agent-done",
      agentId: "agent-1",
      title: "ProjectA / Build",
      body: "작업이 완료되었습니다.",
    })]);
    expect(JSON.stringify(eventBody)).not.toContain("SECRET");
    expect(mobileRevoked.status).toBe(200);
    expect(mobileRejected.status).toBe(401);
    expect(revoked.status).toBe(200);
    expect(rejected.status).toBe(401);
  });

  it("delivers async questions to the phone once while preserving working state and notification settings", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-native-async-api-"));
    roots.push(root);
    const agent = { id: 'agent-1', name: 'Build', project: 'ProjectA', status: 'working', hook: { event: 'working' } };
    let allowed = true;
    const browserNotifications = [];
    const service = new RemoteDashboardService({ baseDir: root, stateProvider: () => ({ agents: [agent] }),
      writePty: () => false, notificationAllowed: (id, kind) => id === agent.id && kind === 'question' && allowed,
      pushService: { async notifyQuestion(value) { browserNotifications.push(value); return { sent: 0 }; } } });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([agent]);
    const status = await service.start();
    const issued = await fetch(`${status.url}/api/monitor/device`, {
      method: 'POST', headers: { origin: status.url, 'content-type': 'application/json' }, body: '{}',
    }).then(r => r.json());
    const notifier = new AsyncQuestionNotifier(payload => service.notifyAgentQuestion(payload));
    const result = { sessionId: 'session-1', question: { async: true, id: 'call-1',
      toolName: 'functions.request_user_input_async', question: '{"questions":[{"title":"SECRET prompt?","options":["Yes","No"]}]}' } };
    await notifier.publish(agent.id, result);
    await notifier.publish(agent.id, { ...result, question: { ...result.question, answeredIndices: [0] } });
    const events = await fetch(`${status.url}/api/monitor/device?cursor=${issued.cursor}`, {
      headers: { authorization: `Bearer ${issued.token}` },
    }).then(r => r.json());
    expect(events.events).toHaveLength(1);
    expect(events.events[0]).toMatchObject({ type: 'agent-question', agentId: agent.id,
      title: 'ProjectA / Build', body: '응답이 필요합니다.' });
    expect(JSON.stringify(events)).not.toContain('SECRET');
    expect(browserNotifications).toHaveLength(1);
    expect(browserNotifications[0].questionId).toBe('call-1');
    const state = await fetch(`${status.url}/api/state`).then(r => r.json());
    expect(state.agents[0]).toMatchObject({ status: 'working', hook: { event: 'working' } });
    allowed = false;
    await notifier.publish(agent.id, { ...result, question: { ...result.question, id: 'call-muted' } });
    expect(service.deviceMonitorService.eventsAfter(events.cursor).events).toEqual([]);
    expect(browserNotifications).toHaveLength(1);
  });

  it("delivers hook and matching-session reply previews through the native monitor API", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-native-reply-api-"));
    roots.push(root);
    const browserNotifications = [];
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
      chatProvider: () => ({
        sessionId: "session-2",
        blocks: [
          { role: "user", kind: "text", text: "확인해 줘" },
          { role: "tool", kind: "tool-result", output: "SECRET terminal output" },
          { role: "assistant", kind: "text", text: "최종 답변을 알림에 표시합니다." },
        ],
      }),
      pushService: {
        async notifyDone(value) { browserNotifications.push(value); return { sent: 0 }; },
      },
    });
    services.push(service);
    service.config.server_port = 0;
    service.syncAgents([{ id: "agent-1", name: "Build", project: "ProjectA" }]);
    const status = await service.start();
    const issuedResponse = await fetch(`${status.url}/api/monitor/device`, {
      method: "POST", headers: { origin: status.url, "content-type": "application/json" }, body: "{}",
    });
    const issued = await issuedResponse.json();
    await service.notifyAgentDone({
      id: "agent-1", event: "done", session_id: "session-1",
      assistant_message: "**작업을 마쳤습니다.**\n[결과](/docs/result.md)를 확인하세요.",
      terminal_output: "SECRET terminal output",
    });
    await service.notifyAgentDone({ id: "agent-1", event: "done", session_id: "session-2" });
    const polled = await fetch(`${status.url}/api/monitor/device?cursor=${issued.cursor}`, {
      headers: { authorization: `Bearer ${issued.token}` },
    });
    const result = await polled.json();
    expect(polled.status).toBe(200);
    expect(result.events.map((event) => event.body)).toEqual([
      "작업을 마쳤습니다.\n결과를 확인하세요.", "최종 답변을 알림에 표시합니다.",
    ]);
    expect(result.events[0].title).toBe("ProjectA / Build");
    expect(JSON.stringify(result)).not.toContain("SECRET");
    expect(browserNotifications).toEqual([
      { agentId: "agent-1", sessionId: "session-1", title: "ProjectA / Build" },
      { agentId: "agent-1", sessionId: "session-2", title: "ProjectA / Build" },
    ]);
  });

  it("stores bounded same-origin image attachments and rejects spoofed or cross-origin files", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-attachment-"));
    roots.push(root);
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => true,
    });
    services.push(service);
    service.config.server_port = 0;
    const status = await service.start();
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const requestBody = {
      id: "agent-1",
      name: "phone capture.png",
      type: "image/png",
      data: `data:image/png;base64,${png.toString("base64")}`,
    };

    const accepted = await fetch(`${status.url}/api/attachment`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify(requestBody),
    });
    const uploaded = await accepted.json();
    const spoofed = await fetch(`${status.url}/api/attachment`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ ...requestBody, data: `data:image/png;base64,${Buffer.from("not an image").toString("base64")}` }),
    });
    const blocked = await fetch(`${status.url}/api/attachment`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify(requestBody),
    });

    expect(accepted.status).toBe(201);
    expect(uploaded).toMatchObject({ name: "phone capture.png", type: "image/png", size: png.length });
    expect(path.dirname(uploaded.path)).toBe(path.join(root, "remote-attachments"));
    expect(fs.readFileSync(uploaded.path)).toEqual(png);
    expect(spoofed.status).toBe(415);
    expect(blocked.status).toBe(403);
  });

  it.each(["Remote", "Dashboard"])("%s transfers ZIP bytes, accepts browser MIME variants and enforces attachment boundaries", async (kind) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-zip-attachment-"));
    roots.push(root);
    const submissions = [];
    const submitPty = async (id, message) => { submissions.push({ id, message }); return true; };
    const service = kind === "Remote"
      ? new RemoteDashboardService({ baseDir: root, stateProvider: () => ({}), submitPty })
      : new LocalDashboardService({ baseDir: root, defaultPort: 0, configName: "zip-test.json", providers: { submitPty } });
    if (kind === "Remote") { service.config.server_port = 0; service.config.owner = "zip-fixture-owner"; }
    services.push(service);
    const { url } = await service.start();
    const remoteHeaders = kind === "Remote" ? { "cf-connecting-ip": "203.0.113.10", cookie: `multiagent_remote=${service.sign("zip-fixture-owner")}` } : {};
    const post = (route, body, origin = url) => fetch(url + route, { method: "POST",
      headers: { "content-type": "application/json", origin, ...remoteHeaders }, body: JSON.stringify(body) });
    const zip = Buffer.alloc(22); zip.writeUInt32LE(0x06054b50);
    const body = { id: "agent-1", name: "자료 묶음.ZIP", type: "application/zip",
      data: `data:application/zip;base64,${zip.toString("base64")}` };
    if (kind === "Remote") {
      const unauthorized = await fetch(url + "/api/attachment", { method: "POST",
        headers: { "content-type": "application/json", origin: url, "cf-connecting-ip": "203.0.113.10" }, body: JSON.stringify(body) });
      expect(unauthorized.status).toBe(401);
    }
    const paths = [];
    for (const type of ["application/zip", "application/x-zip-compressed", "application/x-zip", "application/octet-stream", ""]) {
      const response = await post("/api/attachment", { ...body, type, data: `data:${type};base64,${zip.toString("base64")}` });
      expect(response.status).toBe(201);
      const uploaded = await response.json();
      expect(uploaded).toMatchObject({ name: body.name, type: "application/zip", size: zip.length });
      expect(path.dirname(uploaded.path)).toBe(path.join(root, "remote-attachments"));
      expect(path.extname(uploaded.path)).toBe(".zip");
      expect(fs.readFileSync(uploaded.path)).toEqual(zip);
      paths.push(uploaded.path);
    }
    expect(new Set(paths).size).toBe(5);
    const modules = await fetch(url + "/pwa/attachments.js");
    expect(modules.status).toBe(200);
    expect(modules.headers.get("content-type")).toContain("javascript");
    for (const bad of [Buffer.from("not a ZIP"), zip.subarray(0, 4), Buffer.from("89504e470d0a1a0a", "hex")]) {
      expect((await post("/api/attachment", { ...body, data: `data:application/zip;base64,${bad.toString("base64")}` })).status).toBe(415);
    }
    expect((await post("/api/attachment", { ...body, name: "payload.exe", type: "application/octet-stream",
      data: `data:application/octet-stream;base64,${Buffer.from("MZ executable").toString("base64")}` })).status).toBe(415);
    expect((await post("/api/attachment", body, "https://attacker.invalid")).status).toBe(403);
    expect((await post("/api/attachment", null)).status).toBe(400);
    const image = Buffer.alloc(8 * 1024 * 1024 + 1); Buffer.from("89504e470d0a1a0a", "hex").copy(image);
    expect((await post("/api/attachment", { ...body, name: "large.png", type: "image/png",
      data: `data:image/png;base64,${image.toString("base64")}` })).status).toBe(413);
    const oversized = Buffer.alloc(32 * 1024 * 1024 + 1); zip.copy(oversized);
    expect((await post("/api/attachment", { ...body, data: `data:application/zip;base64,${oversized.toString("base64")}` })).status).toBe(413);
    expect(fs.readdirSync(path.join(root, "remote-attachments"))).toHaveLength(5);
    const message = `첨부 파일:\n"${paths[0]}"`;
    const request = { id: body.id, requestId: `${Date.now()}-0123456789abcdef`, message };
    expect((await post("/api/session/submit", request)).status).toBe(200);
    expect((await post("/api/session/submit", request)).status).toBe(200);
    expect(submissions).toEqual([{ id: body.id, message }]);
  }, 30000);

  it.each(["Remote", "Dashboard"])("%s forwards a boolean draft replacement only on the authorized submission", async (kind) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-draft-submit-"));
    roots.push(root);
    const submitPty = vi.fn(async () => true);
    const service = kind === "Remote"
      ? new RemoteDashboardService({ baseDir: root, submitPty })
      : new LocalDashboardService({ baseDir: root, defaultPort: 0, configName: "draft-submit-test.json", providers: { submitPty } });
    if (kind === "Remote") service.config.server_port = 0;
    services.push(service);
    const { url } = await service.start();
    const send = replaceDraft => fetch(url + "/api/session/submit", {
      method: "POST",
      headers: { "content-type": "application/json", origin: new URL(url).origin },
      body: JSON.stringify({ id: "agent", message: "채팅 메시지", sessionId: "session",
        requestId: `${Date.now()}-0123456789abcdef`, replaceDraft }),
    });
    expect((await send("true")).status).toBe(400);
    expect((await send(true)).status).toBe(200);
    expect(submitPty).toHaveBeenCalledExactlyOnceWith("agent", "채팅 메시지", {
      sessionId: "session", steering: false, replaceDraft: true,
    });
  });

  it("serves the full Remote PWA + chat/input from the local Dashboard when providers are given", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-dash-pwa-"));
    roots.push(root);
    fs.mkdirSync(path.join(root, "docs"));
    fs.writeFileSync(path.join(root, "docs", "local.md"), "# Local dashboard");
    fs.writeFileSync(path.join(root, "docs", "local.html"), '<h1>Local HTML</h1><img src="local.png">');
    fs.writeFileSync(path.join(root, "docs", "local.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    const writes = [];
    const submissions = [];
    const chatRequests = [];
    const cancellations = [];
    const creations = [];
    const service = new LocalDashboardService({
      title: "Monitor",
      defaultPort: 0,
      baseDir: root,
      configName: "monitor.json",
      stateProvider: () => ({
        pwa: true,
        agents: [],
        view: {
          projects: [{ id: "local-project", name: "Local", folder: root }],
          agents: [],
          availableTools: [{ id: "codex", label: "Codex", supportsDangerous: true }],
          groups: [],
        },
      }),
      providers: {
        usageProvider: async () => ({
          updatedAt: 0,
          limits: [],
          tokens: { events: 2, inputTokens: 20, outputTokens: 5, totalTokens: 25 },
        }),
        writePty: (id, data) => {
          if (id === "agent-offline") return false;
          writes.push({ id, data });
          return true;
        },
        submitPty: async (id, message) => {
          if (id === "agent-offline") return false;
          submissions.push({ id, message });
          return true;
        },
        chatProvider: (id, options) => {
          chatRequests.push({ id, options });
          return { blocks: [{ role: "user", kind: "text", text: `hi ${id}` }], missing: false };
        },
        terminalSnapshot: () => null,
        subscribeTerminal: () => null,
        terminalSize: () => null,
        restartSession: async (id) => {
          if (id === "agent-missing") {
            const error = new Error("session not found");
            error.statusCode = 404;
            throw error;
          }
          return { id, active: true, restarted: true };
        },
        cancelSession: (id) => {
          cancellations.push(id);
          return id === "agent-9";
        },
        createSession: async (payload) => {
          creations.push(payload);
          await Promise.resolve();
          return { id: "local-agent-created" };
        },
      },
    });
    services.push(service);
    const status = await service.start();

    const page = await fetch(status.url).then((r) => r.text());
    expect(page).toContain("Remote Monitor");
    const state = await fetch(`${status.url}/api/state`).then((r) => r.json());
    expect(state.pwa).toBe(true);
    service.sync({ language: "es" });
    expect((await fetch(`${status.url}/api/state`).then(r => r.json())).language).toBe("es");
    const usage = await fetch(`${status.url}/api/usage?refresh=1`).then((r) => r.json());
    expect(usage.tokens).toMatchObject({ events: 2, totalTokens: 25 });
    const chat = await fetch(`${status.url}/api/chat?id=agent-9&before=450&limit=75`).then((r) => r.json());
    expect(chat.blocks[0].text).toBe("hi agent-9");
    expect(chatRequests).toEqual([{
      id: "agent-9",
      options: { beforeSequence: 450, limit: 75 },
    }]);
    const docs = await fetch(`${status.url}/api/docs?projectId=local-project`).then((r) => r.json());
    expect(docs.documents).toContainEqual({ name: "local.md", path: "docs/local.md", kind: "markdown" });
    const image = await fetch(
      `${status.url}/api/files/image?${new URLSearchParams({ projectId: "local-project", path: "docs/local.png" })}`,
    );
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    const previewIssue = await fetch(
      `${status.url}/api/docs/preview?${new URLSearchParams({ projectId: "local-project", path: "docs/local.html" })}`,
      { redirect: "manual" },
    );
    const preview = await fetch(new URL(previewIssue.headers.get("location"), status.url));
    expect(previewIssue.status).toBe(302);
    expect(preview.status).toBe(200);
    expect(await preview.text()).toContain("Local HTML");
    const input = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-9", data: "go\r" }),
    });
    expect(input.status).toBe(200);
    expect(writes).toEqual([{ id: "agent-9", data: "go\r" }]);
    const requestId = `${Date.now()}-0123456789abcdef`;
    const submitOptions = {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-9", message: "submit once", requestId }),
    };
    const submitted = await fetch(`${status.url}/api/session/submit`, submitOptions);
    const replayed = await fetch(`${status.url}/api/session/submit`, submitOptions);
    expect(replayed.status).toBe(200);
    expect(submitted.status).toBe(200);
    expect(submissions).toEqual([{ id: "agent-9", message: "submit once" }]);
    const cancelled = await fetch(`${status.url}/api/session/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-9" }),
    });
    expect(cancelled.status).toBe(200);
    expect(cancellations).toEqual(["agent-9"]);
    const restarted = await fetch(`${status.url}/api/session/restart`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-offline" }),
    });
    expect(restarted.status).toBe(200);
    await expect(restarted.json()).resolves.toEqual({
      ok: true,
      id: "agent-offline",
      active: true,
      restarted: true,
    });
    const missingRestart = await fetch(`${status.url}/api/session/restart`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-missing" }),
    });
    expect(missingRestart.status).toBe(404);
    await expect(missingRestart.json()).resolves.toEqual({ error: "session not found" });
    const created = await fetch(`${status.url}/api/session/create`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({
        projectId: "local-project",
        name: "Local Codex",
        aiToolId: "codex",
        dangerous: true,
      }),
    });
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toEqual({ ok: true, id: "local-agent-created" });
    expect(creations).toEqual([{
      projectId: "local-project",
      name: "Local Codex",
      aiToolId: "codex",
      dangerous: true,
    }]);

    const lanHost = `192.168.10.25:${new URL(status.url).port}`;
    expect(service.isLocalOrigin({
      headers: { host: lanHost, origin: `http://${lanHost}` },
    })).toBe(true);
    expect(service.isLocalOrigin({
      headers: {
        host: lanHost,
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
      },
    })).toBe(false);
    const lanInput = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-host": lanHost,
        origin: `http://${lanHost}`,
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ id: "agent-9", data: "lan\r" }),
    });
    const crossSiteInput = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-host": lanHost,
        origin: "https://attacker.invalid",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ id: "agent-9", data: "blocked\r" }),
    });
    // A forwarded Host must not grant LAN writes through the local owner path.
    expect(lanInput.status).toBe(403);
    expect(crossSiteInput.status).toBe(403);
    const inactiveInput = await fetch(`${status.url}/api/input`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ id: "agent-offline", data: "hello\r" }),
    });
    expect(inactiveInput.status).toBe(409);
    await expect(inactiveInput.json()).resolves.toEqual({ error: "session is not active" });
    expect(writes).toEqual([
      { id: "agent-9", data: "go\r" },
    ]);
  });

  it("streams raw terminal output over SSE with backfill, live deltas, and exit", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-stream-"));
    roots.push(root);
    let listener = null;
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => true,
      terminalSnapshot: (id) => (id === "agent-1" ? { data: "backfill\r\n", sequenceEnd: 10 } : null),
      subscribeTerminal: (id, candidate) => {
        if (id !== "agent-1") return null;
        listener = candidate;
        return () => { listener = null; };
      },
      terminalSize: () => ({ cols: 100, rows: 24 }),
    });
    services.push(service);
    service.config.server_port = 0;
    const status = await service.start();

    const missing = await fetch(`${status.url}/api/stream?id=ghost`);
    expect(missing.status).toBe(404);

    const controller = new AbortController();
    const streamed = await fetch(`${status.url}/api/stream?id=agent-1`, { signal: controller.signal });
    expect(streamed.status).toBe(200);
    expect(streamed.headers.get("content-type")).toContain("text/event-stream");

    const reader = streamed.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const readUntil = async (predicate) => {
      for (let attempt = 0; attempt < 30 && !predicate(buffer); attempt += 1) {
        const { value, done } = await reader.read();
        if (value) buffer += decoder.decode(value, { stream: true });
        if (done) break;
      }
      if (!predicate(buffer)) throw new Error(`SSE timeout; got: ${buffer}`);
    };

    await readUntil((text) => text.includes('"cols":100'));
    expect(buffer).toContain("event: reset");
    expect(buffer).toContain("backfill");
    expect(typeof listener?.onData).toBe("function");

    listener.onData({ id: "agent-1", data: "live-delta\r\n" });
    await readUntil((text) => text.includes("live-delta"));

    listener.onExit({ id: "agent-1", exitCode: 0 });
    await readUntil((text) => text.includes("event: exit"));

    controller.abort();
  });

  it("supports an ephemeral Remote port and clears the login cookie on logout", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-remote-port-"));
    roots.push(root);
    const service = new RemoteDashboardService({ baseDir: root, stateProvider: () => ({}), writePty: () => false });
    services.push(service);
    service.config.server_port = 0;
    const status = await service.start();
    const logout = await fetch(`${status.url}/auth/logout`, { method: "POST", headers: { origin: status.url } });

    expect(status.port).toBeGreaterThan(0);
    expect(logout.status).toBe(204);
    expect(logout.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("completes GitHub Device Flow for quick-tunnel login", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-device-login-"));
    roots.push(root);
    const requests = [];
    const fetchImpl = async (url) => {
      requests.push(String(url));
      if (String(url).endsWith("/login/device/code")) {
        return new Response(JSON.stringify({
          device_code: "device-123",
          user_code: "ABCD-EFGH",
          verification_uri: "https://github.com/login/device",
          interval: 5,
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (String(url).endsWith("/login/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "token-123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (String(url).endsWith("/user")) {
        return new Response(JSON.stringify({ login: "owner-user" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
      fetchImpl,
    });
    services.push(service);
    service.config = { ...service.config, client_id: "client-123", owner: "owner-user", server_port: 0 };
    const status = await service.start();

    const mode = await fetch(`${status.url}/auth/mode`).then((response) => response.json());
    const start = await fetch(`${status.url}/auth/start`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: "{}",
    }).then((response) => response.json());
    const pollResponse = await fetch(`${status.url}/auth/poll`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: status.url },
      body: JSON.stringify({ device_code: start.device_code }),
    });
    const poll = await pollResponse.json();

    expect(mode).toEqual({ configured: true, web: false, language: "en" });
    expect(start.user_code).toBe("ABCD-EFGH");
    expect(poll).toEqual({ login: "owner-user", approved: true });
    expect(pollResponse.headers.get("set-cookie")).toContain("multiagent_remote=");
    expect(requests).toEqual([
      "https://github.com/login/device/code",
      "https://github.com/login/oauth/access_token",
      "https://api.github.com/user",
    ]);
  });

  it("returns mobile web OAuth through a single-use app ticket", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-mobile-oauth-"));
    roots.push(root);
    const requests = [];
    const tokenRequests = [];
    const fetchImpl = async (url, options = {}) => {
      requests.push(String(url));
      if (String(url).endsWith("/login/oauth/access_token")) {
        tokenRequests.push(JSON.parse(String(options.body || "{}")));
        return new Response(JSON.stringify({ access_token: "token-123" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (String(url).endsWith("/user")) {
        return new Response(JSON.stringify({ login: "owner-user" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      throw new Error(`unexpected fetch: ${url}`);
    };
    const service = new RemoteDashboardService({
      baseDir: root,
      stateProvider: () => ({}),
      writePty: () => false,
      fetchImpl,
    });
    services.push(service);
    service.config = {
      ...service.config,
      client_id: "client-123",
      client_secret: ["fixture", "value"].join("-"),
      owner: "owner-user",
      public_hostname: "agent.example.com",
      server_port: 0,
    };
    const status = await service.start();

    const start = await fetch(
      `${status.url}/auth/github?source=mobile-app&profile=pc-work`,
      { redirect: "manual" },
    );
    const githubUrl = new URL(start.headers.get("location"));
    const callback = await fetch(
      `${status.url}/auth/github/callback?code=code-123&state=${githubUrl.searchParams.get("state")}`,
      { redirect: "manual" },
    );
    const appUrl = new URL(callback.headers.get("location"));
    const ticket = appUrl.searchParams.get("ticket");
    const complete = await fetch(
      `${status.url}/auth/mobile/complete?ticket=${encodeURIComponent(ticket)}`,
      { redirect: "manual", headers: { "x-forwarded-proto": "https" } },
    );
    const replay = await fetch(
      `${status.url}/auth/mobile/complete?ticket=${encodeURIComponent(ticket)}`,
      { redirect: "manual" },
    );

    expect(start.status).toBe(302);
    expect(githubUrl.origin).toBe("https://github.com");
    expect(githubUrl.searchParams.get("redirect_uri")).toBe(
      "https://agent.example.com/auth/github/callback",
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get("set-cookie")).toBeNull();
    expect(appUrl.protocol).toBe("multiagent:");
    expect(appUrl.hostname).toBe("auth");
    expect(appUrl.pathname).toBe("/complete");
    expect(appUrl.searchParams.get("profile")).toBe("pc-work");
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(complete.status).toBe(302);
    expect(complete.headers.get("location")).toBe("/");
    expect(complete.headers.get("set-cookie")).toContain("multiagent_remote=");
    expect(complete.headers.get("set-cookie")).toContain("Secure");
    expect(replay.status).toBe(400);
    expect(requests).toEqual([
      "https://github.com/login/oauth/access_token",
      "https://api.github.com/user",
    ]);
    expect(tokenRequests).toEqual([{
      client_id: "client-123",
      client_secret: "fixture-value",
      code: "code-123",
      redirect_uri: "https://agent.example.com/auth/github/callback",
    }]);
  });

  it("waits for a quick tunnel URL before reporting the tunnel ready", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-tunnel-"));
    roots.push(root);
    fs.writeFileSync(path.join(root, process.platform === "win32" ? "cloudflared.exe" : "cloudflared"), "stub");
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killed = false;
    child.kill = () => { child.killed = true; child.emit("exit", 0); };
    let spawnedArgs = null;
    const service = new TunnelService({
      baseDir: root,
      getConfig: () => ({ client_id: "client", owner: "owner", tunnel_token: "  ", public_hostname: "" }),
      getLocalUrl: () => "http://127.0.0.1:18800",
      spawnImpl(_executable, args) {
        spawnedArgs = args;
        setTimeout(() => child.stderr.write("INF https://sample.trycloudflare.com ready\n"), 0);
        return child;
      },
    });

    const status = await service.start();
    expect(status).toEqual({ running: true, publicUrl: "https://sample.trycloudflare.com" });
    expect(spawnedArgs).toEqual(["tunnel", "--url", "http://127.0.0.1:18800", "--no-autoupdate"]);
    await service.stop();
  });

  it("does not download cloudflared when executable downloads are disabled", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-tunnel-store-"));
    roots.push(root);
    let fetched = false;
    const service = new TunnelService({
      baseDir: root,
      getConfig: () => ({ tunnel_token: "", public_hostname: "" }),
      getLocalUrl: () => "http://127.0.0.1:18800",
      allowDownload: false,
      executableSearchPath: "",
      fetchImpl() {
        fetched = true;
        throw new Error("fetch must not be called");
      },
    });

    await expect(service.ensureExecutable()).rejects.toThrow("자동으로 내려받지 않습니다");
    expect(fetched).toBe(false);
  });

  it("uses an installed cloudflared from PATH without downloading it", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-tunnel-path-"));
    const install = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-cloudflared-path-"));
    roots.push(root, install);
    const executable = path.join(install, process.platform === "win32" ? "cloudflared.exe" : "cloudflared");
    fs.writeFileSync(executable, "stub");
    const service = new TunnelService({
      baseDir: root,
      getConfig: () => ({ tunnel_token: "", public_hostname: "" }),
      getLocalUrl: () => "http://127.0.0.1:18800",
      allowDownload: false,
      executableSearchPath: install,
    });

    await expect(service.ensureExecutable()).resolves.toBe(executable);
  });
});
