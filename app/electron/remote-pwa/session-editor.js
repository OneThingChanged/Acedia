import { text, make } from './dom.js';
import { t } from './i18n.js';
import { requestJson } from './requests.js';
import { remotePath } from './base-path.js';
import { requestClaudeAccounts } from './claude-accounts.js';

export function createSessionEditor({
  ui, getState, allAgents, selectedAgent, agentMap, selectSession,
  showToast, fetchState, apiError, renderNavigation, renderSelection,
}) {
  const launchPreferenceKey = 'multiagent.remote.launchPreferences.v1';

  function launchPreferences() { try { const value = JSON.parse(localStorage.getItem(launchPreferenceKey) || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } }

  let sessionEditorMode = null;
  let sessionEditorAgentId = null;
  let sessionEditorPoolChoices = [];
  let sessionEditorPoolEnabled = false;
  let sessionEditorClaudeEnabled = false;
  let sessionEditorAccountRequest = 0;
  let sessionEditorPreviousFocus = null;

  function availableSessionTools() {
    const known = new Map([
      ["claude", { id: "claude", label: "Claude Code", supportsDangerous: true }],
      ["codex", { id: "codex", label: "Codex", supportsDangerous: true }],
      ["qwen", { id: "qwen", label: "Qwen", supportsDangerous: true }],
      ["agy", { id: "agy", label: "Antigravity CLI", supportsDangerous: true }],
      ["cline", { id: "cline", label: "Cline", supportsDangerous: false }],
      ["none", { id: "none", label: "Shell only", supportsDangerous: false }],
    ]);
    const configured = getState().view?.availableTools;
    if (!Array.isArray(configured)) return [...known.values()];
    return configured.flatMap((candidate) => {
      const tool = known.get(text(candidate?.id));
      if (!tool) return [];
      return [{
        ...tool,
        label: text(candidate?.label) || tool.label,
        supportsDangerous: tool.supportsDangerous && Boolean(candidate?.supportsDangerous),
        dangerousDefault: candidate?.dangerousDefault !== false,
      }];
    });
  }

  function nextRemoteSessionName(projectId) {
    const count = allAgents().filter((agent) => agent.projectId === projectId).length;
    return `Session ${count + 1}`;
  }

  function syncSessionEditorDangerous() {
    const tool = availableSessionTools().find((candidate) => candidate.id === ui.sessionEditorTool.value);
    const supported = Boolean(tool?.supportsDangerous);
    ui.sessionEditorDangerousField.hidden = !supported;
    if (!supported) ui.sessionEditorDangerous.checked = false;
  }

  function sessionEditorDangerousDefault(toolId) {
    const tool = availableSessionTools().find(candidate => candidate.id === toolId);
    return Boolean(tool?.supportsDangerous && tool.dangerousDefault !== false);
  }

  function syncSessionEditorAccounts() {
    const project = getState().view?.projects?.find(item => item.id === ui.sessionEditorProject.value);
    const localCreation = sessionEditorMode === "create" && project && !project.sshHostId;
    ui.sessionEditorPoolField.hidden = !localCreation || ui.sessionEditorTool.value !== "codex"
      || !sessionEditorPoolEnabled || sessionEditorPoolChoices.length === 0;
    ui.sessionEditorClaudeField.hidden = !localCreation || ui.sessionEditorTool.value !== "claude" || !sessionEditorClaudeEnabled;
  }

  function setSessionEditorBusy(busy) {
    for (const control of ui.sessionEditorForm.elements) control.disabled = busy;
    ui.sessionEditorSubmit.textContent = busy
      ? t("처리 중…")
      : sessionEditorMode === "rename" ? t("저장") : t("생성");
  }

  function closeSessionEditor() {
    if (ui.sessionEditorOverlay.hidden) return;
    ui.sessionEditorOverlay.hidden = true;
    sessionEditorMode = null;
    sessionEditorAgentId = null;
    ++sessionEditorAccountRequest;
    ui.sessionEditorMessage.hidden = true;
    setSessionEditorBusy(false);
    const previousFocus = sessionEditorPreviousFocus;
    sessionEditorPreviousFocus = null;
    previousFocus?.focus?.();
  }

  function openCreateSessionEditor() {
    const projects = Array.isArray(getState().view?.projects)
      ? getState().view.projects.filter((project) => text(project?.id))
      : [];
    const tools = availableSessionTools();
    if (projects.length === 0) {
      showToast(t("세션을 생성할 프로젝트가 없습니다."));
      return;
    }
    if (tools.length === 0) {
      showToast(t("설정에서 사용할 AI 도구를 먼저 활성화해 주세요."));
      return;
    }
    sessionEditorPreviousFocus = document.activeElement;
    sessionEditorMode = "create";
    sessionEditorAgentId = null;
    ui.sessionEditorTitle.textContent = t("새 세션");
    ui.sessionEditorProjectField.hidden = false;
    ui.sessionEditorToolField.hidden = false;
    ui.sessionEditorSubmit.textContent = t("생성");
    ui.sessionEditorMessage.hidden = true;

    const selectedProjectId = selectedAgent()?.projectId
      || text(getState().view?.activeProjectId)
      || projects[0].id;
    ui.sessionEditorProject.replaceChildren(...projects.map((project) => {
      const option = make("option", "", text(project.name) || project.id);
      option.value = project.id;
      return option;
    }));
    ui.sessionEditorProject.value = projects.some((project) => project.id === selectedProjectId)
      ? selectedProjectId
      : projects[0].id;
    ui.sessionEditorTool.replaceChildren(...tools.map((tool) => {
      const option = make("option", "", tool.label);
      option.value = tool.id;
      return option;
    }));
    const preferences = launchPreferences();
    ui.sessionEditorTool.value = tools.some(tool => tool.id === preferences.agent) ? preferences.agent : tools[0].id;
    sessionEditorPoolChoices = [];
    sessionEditorPoolEnabled = false;
    sessionEditorClaudeEnabled = false;
    ui.sessionEditorPool.value = "";
    syncSessionEditorAccounts();
    const accountRequest = ++sessionEditorAccountRequest;
    void requestJson("/api/account-pool", { cache: "no-store", credentials: "same-origin" }).then(({ response, data }) => {
      if (!response.ok || accountRequest !== sessionEditorAccountRequest || sessionEditorMode !== "create") return;
      sessionEditorPoolChoices = Array.isArray(data?.accounts) ? data.accounts : [];
      sessionEditorPoolEnabled = data?.enabled === true;
      const automatic = make("option", "", t("자동 배정")); automatic.value = "";
      ui.sessionEditorPool.replaceChildren(automatic, ...sessionEditorPoolChoices.map(account => {
        const option = make("option", "", account.label + (account.available ? "" : ` · ${t("사용 불가")}`));
        option.value = account.id; option.disabled = !account.available;
        return option;
      }));
      syncSessionEditorAccounts();
    }).catch(() => {});
    void requestClaudeAccounts().then(data => {
      if (accountRequest !== sessionEditorAccountRequest || sessionEditorMode !== "create" ||
          !data?.canManage || !data.enabled || !Array.isArray(data.accounts)) return;
      const fallback = make("option", "", t("새 세션 기본 계정"));
      fallback.value = "";
      const automatic = make("option", "", t("자동 배정"));
      automatic.value = "automatic";
      ui.sessionEditorClaude.replaceChildren(fallback, automatic, ...data.accounts.map(account => {
        const ready = account.id === "default" || account.state === "saved";
        const label = account.id === "default" ? t("기존 로그인") : account.label;
        const option = make("option", "", label + (ready ? "" : ` · ${t("로그인 필요")}`));
        option.value = account.id;
        option.disabled = !ready;
        return option;
      }));
      sessionEditorClaudeEnabled = true;
      syncSessionEditorAccounts();
    }).catch(() => {});
    ui.sessionEditorName.value = nextRemoteSessionName(ui.sessionEditorProject.value);
    ui.sessionEditorDangerous.checked = sessionEditorDangerousDefault(ui.sessionEditorTool.value);
    syncSessionEditorDangerous();
    ui.sessionEditorOverlay.hidden = false;
    ui.sessionEditorName.focus();
    ui.sessionEditorName.select();
  }

  function openRenameSessionEditor() {
    const agent = selectedAgent();
    if (!agent) return;
    sessionEditorPreviousFocus = document.activeElement;
    sessionEditorMode = "rename";
    sessionEditorAgentId = agent.id;
    ui.sessionEditorTitle.textContent = t("세션 이름 변경");
    ui.sessionEditorProjectField.hidden = true;
    ui.sessionEditorToolField.hidden = true;
    ui.sessionEditorPoolField.hidden = true;
    ui.sessionEditorClaudeField.hidden = true;
    ui.sessionEditorDangerousField.hidden = true;
    ui.sessionEditorSubmit.textContent = t("저장");
    ui.sessionEditorMessage.hidden = true;
    ui.sessionEditorName.value = text(agent.name || agent.id);
    ui.sessionEditorOverlay.hidden = false;
    ui.sessionEditorName.focus();
    ui.sessionEditorName.select();
  }

  async function waitForCreatedSession(id) {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 120 : 300));
      await fetchState({ quiet: true });
      if (agentMap().has(id)) {
        selectSession(id);
        return true;
      }
    }
    return false;
  }

  async function submitSessionEditor() {
    if (!sessionEditorMode) return;
    const name = ui.sessionEditorName.value.trim();
    if (!name) {
      ui.sessionEditorMessage.textContent = t("세션 이름을 입력해 주세요.");
      ui.sessionEditorMessage.hidden = false;
      ui.sessionEditorName.focus();
      return;
    }
    setSessionEditorBusy(true);
    ui.sessionEditorMessage.hidden = true;
    try {
      const creating = sessionEditorMode === "create";
      const body = creating
        ? {
            projectId: ui.sessionEditorProject.value,
            name,
            aiToolId: ui.sessionEditorTool.value,
            codexPoolAccountId: ui.sessionEditorPoolField.hidden ? undefined : ui.sessionEditorPool.value || undefined,
            claudeAccountId: ui.sessionEditorClaudeField.hidden ? undefined : ui.sessionEditorClaude.value || undefined,
            dangerous: ui.sessionEditorDangerous.checked,
          }
        : { id: sessionEditorAgentId, name };
      const response = await fetch(
        remotePath(creating ? "/api/session/create" : "/api/session/rename"),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) throw new Error(await apiError(response));
      const result = await response.json();
      if (creating) { try { localStorage.setItem(launchPreferenceKey, JSON.stringify({ agent: body.aiToolId })); } catch {} }
      if (!creating) {
        getState().agents = getState().agents.map((agent) => (
          agent.id === body.id ? { ...agent, name } : agent
        ));
        getState().view.agents = getState().view.agents.map((agent) => (
          agent.id === body.id ? { ...agent, name } : agent
        ));
        renderNavigation();
        renderSelection();
      }
      closeSessionEditor();
      showToast(creating ? t("새 세션을 생성했습니다.") : t("세션 이름을 변경했습니다."));
      if (creating && result.id) {
        if (!(await waitForCreatedSession(result.id))) {
          showToast(t("세션은 생성됐지만 목록 동기화가 지연되고 있습니다. 새로고침해 주세요."));
        }
      } else {
        setTimeout(() => { void fetchState({ quiet: true }); }, 250);
      }
    } catch (error) {
      setSessionEditorBusy(false);
      ui.sessionEditorMessage.textContent = error.message || String(error);
      ui.sessionEditorMessage.hidden = false;
    }
  }

  ui.newSessionButton.addEventListener("click", openCreateSessionEditor);
  ui.renameSessionButton.addEventListener("click", openRenameSessionEditor);
  ui.sessionEditorProject.addEventListener("change", () => {
    ui.sessionEditorName.value = nextRemoteSessionName(ui.sessionEditorProject.value);
    syncSessionEditorAccounts();
  });
  ui.sessionEditorTool.addEventListener("change", () => { ui.sessionEditorDangerous.checked = sessionEditorDangerousDefault(ui.sessionEditorTool.value); syncSessionEditorDangerous(); syncSessionEditorAccounts(); });
  ui.sessionEditorForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void submitSessionEditor();
  });
  ui.sessionEditorClose.addEventListener("click", closeSessionEditor);
  ui.sessionEditorCancel.addEventListener("click", closeSessionEditor);

  function translate() {
    if (!ui.sessionEditorOverlay.hidden) {
      ui.sessionEditorTitle.textContent = sessionEditorMode === "rename" ? t("세션 이름 변경") : t("새 세션");
      ui.sessionEditorSubmit.textContent = ui.sessionEditorSubmit.disabled
        ? t("처리 중…") : sessionEditorMode === "rename" ? t("저장") : t("생성");
    }
  }

  return { openRenameSessionEditor, closeSessionEditor, translate };
}
