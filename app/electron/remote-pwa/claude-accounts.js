import { getLanguage, t } from "./i18n.js";
import { requestJson } from "./requests.js";

export async function requestClaudeAccounts(body) {
  const { response, data } = await requestJson("/api/claude-accounts", body ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function claudeSummary(accounts) {
  const measured = accounts.length > 0 && accounts.every(a => typeof a.available === "boolean");
  return {
    registered: accounts.filter(a => a.id !== "default").length,
    available: measured ? accounts.filter(a => a.available).length : null,
    active: measured ? accounts.reduce((n, a) => n + (Number.isSafeInteger(a.active) ? a.active : 0), 0) : null,
  };
}

export function claudeStatus(account) {
  if (account.state === "pending") return "로그인 대기";
  if (account.usage >= 100) return "한도 소진";
  if (account.available === true) return "자동 배정 가능";
  if (account.id === "default" || account.state === "saved") return account.available === false ? "자동 배정 제외" : "상태 확인 필요";
  return { empty: "로그인 필요", failed: "로그인 실패", timed_out: "로그인 시간이 초과되었습니다.", cancelled: "로그인 취소됨" }[account.state] || "확인 필요";
}

export function createClaudeAccountsView(root, appendSessions = () => {}) {
  const element = (tag, className) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  };
  const button = (action, parent) => {
    const node = element("button");
    node.type = "button";
    node.onclick = action;
    parent.append(node);
    return node;
  };
  const summary = element("div", "pool-routing-summary");
  const heading = element("strong", "pool-routing-heading");
  const metrics = element("div", "pool-routing-metrics");
  summary.append(heading, metrics);
  const toolbar = element("div", "pool-toolbar");
  const toggle = button(() => void run({ action: "configure", enabled: !data?.enabled }), toolbar);
  const refresh = button(() => void run(), toolbar);
  const form = element("form", "pool-toolbar");
  const name = element("label");
  const nameText = document.createTextNode("");
  const input = element("input");
  input.maxLength = 80;
  input.required = true;
  input.autocomplete = "off";
  name.append(nameText, input);
  const add = element("button");
  add.type = "submit";
  form.append(name, add);
  const editor = element("details", "pool-details pool-editor");
  const editorLabel = element("summary");
  editor.append(editorLabel, form);
  const hint = element("p", "pool-identity");
  const status = element("p", "pool-refresh-status");
  status.setAttribute("role", "status");
  const list = element("div", "pool-list");
  root.append(summary, toolbar, hint, editor, status, list);

  let data = null;
  let busy = false;
  let visible = false;
  let timer;
  let listKey;
  let revision = 0;
  let failed = false;
  function render() {
    const canManage = data?.canManage === true;
    const accounts = canManage ? data.accounts : [];
    const counts = claudeSummary(accounts);
    summary.hidden = !canManage;
    summary.dataset.state = failed ? "error" : data?.enabled ? "enabled" : "off";
    heading.textContent = t(data?.enabled ? "웹 계정 선택 켜짐" : "웹 계정 선택 꺼짐");
    metrics.replaceChildren();
    for (const [label, n] of [["추가 계정", counts.registered], ["자동 배정 가능", counts.available], ["실행·시작 중", counts.active]]) {
      const metric = element("div"), title = element("span"), value = element("b");
      title.textContent = t(label);
      value.textContent = n == null ? "—" : String(n);
      metric.append(title, value);
      metrics.append(metric);
    }
    toggle.hidden = !canManage;
    toggle.disabled = busy;
    toggle.setAttribute("aria-pressed", String(data?.enabled === true));
    toggle.textContent = t(data?.enabled ? "웹 계정 선택 끄기" : "웹 계정 선택 켜기");
    refresh.disabled = busy;
    refresh.textContent = t("목록 새로고침");
    editor.hidden = !canManage || !data.enabled;
    editorLabel.textContent = t("계정 추가");
    if (data?.enabled && !counts.registered) editor.open = true;
    input.disabled = add.disabled = busy;
    nameText.nodeValue = t("계정 이름");
    add.textContent = t("계정 추가");
    hint.textContent = canManage ? t(data.enabled
      ? "새 Claude 세션에서 자동 배정 또는 특정 계정을 선택하세요. 로그인은 호스트 PC에서 완료합니다."
      : "웹 계정 선택을 켜면 여기서 계정을 추가하고 새 세션에 지정할 수 있습니다. 실행 중인 세션은 유지됩니다.")
      : data ? t("계정 등록과 분산 설정은 소유자만 관리할 수 있습니다.") : "";
    const pending = accounts.some(account => account.state === "pending");
    const key = JSON.stringify([getLanguage(), accounts, data?.enabled, busy]);
    if (key === listKey) return;
    listKey = key;
    list.replaceChildren();
    for (const account of accounts) {
      const card = element("article", "pool-card");
      const title = element("h3");
      const header = element("div", "pool-card-header");
      const badges = element("div", "pool-account-badges");
      const state = element("span", "pool-account-badge" + (account.available ? " participating" : ""));
      title.textContent = account.id === "default" ? t("기존 로그인") : account.label;
      state.textContent = t(claudeStatus(account));
      badges.append(state);
      if (account.active > 0) {
        const active = element("span", "pool-account-badge working");
        active.textContent = t("실행·시작 중 {0}개", [account.active]);
        badges.append(active);
        card.dataset.routingActive = "true";
      }
      header.append(title, badges);
      card.append(header);
      if (account.state === "pending") {
        const instructions = element("p", "pool-login");
        instructions.textContent = t("호스트 PC의 브라우저에서 Claude 로그인을 완료하세요.");
        card.append(instructions);
      } else if (Number.isFinite(account.usage)) {
        const row = element("div", "pool-quota"), meter = element("meter");
        const label = element("span"), value = element("strong");
        row.dataset.state = "current";
        label.textContent = t("가장 적게 남은 공통 한도");
        meter.min = 0; meter.max = 100;
        meter.value = Math.max(0, Math.min(100, 100 - account.usage));
        meter.setAttribute("aria-label", label.textContent);
        value.textContent = t("남음") + " " + meter.value.toFixed(0) + "%";
        row.append(label, value, meter);
        card.append(row);
      } else if (account.available) {
        const note = element("small");
        note.textContent = t("한도 확인 전");
        card.append(note);
      }
      appendSessions(card, account);
      if (account.id !== "default" && (data.enabled || account.state === "pending")) {
        const actions = element("div", "pool-toolbar");
        const cancel = account.state === "pending";
        const action = button(() => void run({ action: cancel ? "cancel" : "login", id: account.id }), actions);
        action.textContent = t(cancel ? "로그인 취소" : account.state === "saved" ? "다시 로그인" : "호스트에서 로그인");
        action.disabled = busy || (!cancel && (pending || account.active > 0));
        card.append(actions);
      }
      list.append(card);
    }
  }

  async function run(body, quiet = false) {
    if (busy) return;
    const ticket = ++revision;
    clearTimeout(timer);
    if (!quiet) { busy = true; render(); }
    try {
      const result = await requestClaudeAccounts(body);
      if (ticket !== revision) return;
      data = result;
      failed = false;
      if (body?.action === "create") { input.value = ""; editor.open = false; }
      status.textContent = "";
    } catch (error) {
      if (ticket === revision) {
        failed = true;
        status.textContent = body ? t(error.message) : t("Claude 계정 목록을 불러오지 못했습니다.");
      }
    } finally {
      if (ticket === revision) {
        busy = false;
        render();
        if (visible && data?.canManage) {
          const pending = data.accounts.some(account => account.state === "pending");
          timer = setTimeout(() => void run(undefined, true), pending || body?.action === "login" ? 2000 : 15000);
        }
      }
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (input.value.trim()) void run({ action: "create", label: input.value.trim() });
  };
  render();
  return {
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      clearTimeout(timer);
      if (visible) void run();
    },
    translate: render,
  };
}
