import { getLanguage, t } from "./i18n.js";
import { requestJson } from "./requests.js";

export async function requestClaudeAccounts(body) {
  const { response, data } = await requestJson("/api/claude-accounts", body ? {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

export function createClaudeAccountsView(root) {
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
  const hint = element("p");
  const status = element("p", "pool-refresh-status");
  status.setAttribute("role", "status");
  const list = element("div", "pool-list");
  root.append(toolbar, hint, form, status, list);

  let data = null;
  let busy = false;
  let visible = false;
  let timer;
  let listKey;
  function render() {
    const canManage = data?.canManage === true;
    toggle.hidden = !canManage;
    toggle.disabled = busy;
    toggle.setAttribute("aria-pressed", String(data?.enabled === true));
    toggle.textContent = t(data?.enabled ? "Claude 멀티계정 끄기" : "Claude 멀티계정 켜기");
    refresh.disabled = busy;
    refresh.textContent = t("목록 새로고침");
    form.hidden = !canManage || !data.enabled;
    input.disabled = add.disabled = busy;
    nameText.nodeValue = t("계정 이름");
    add.textContent = t("계정 추가");
    hint.textContent = canManage ? t(data.enabled
      ? "등록한 Claude 계정은 웹에서 새 세션을 만들 때 선택할 수 있습니다."
      : "멀티계정을 켜면 웹에서 Claude 계정을 등록하고 새 세션에 지정할 수 있습니다.")
      : data ? t("계정 등록과 분산 설정은 소유자만 관리할 수 있습니다.") : "";
    const accounts = canManage ? data.accounts : [];
    const pending = accounts.some(account => account.state === "pending");
    const key = JSON.stringify([getLanguage(), accounts, data?.enabled, busy]);
    if (key === listKey) return;
    listKey = key;
    list.replaceChildren();
    for (const account of accounts) {
      const card = element("article", "pool-card");
      const title = element("h3");
      const state = element("p");
      title.textContent = account.id === "default" ? t("기존 로그인") : account.label;
      const labels = { saved: "인증 완료", empty: "로그인 필요",
        pending: "호스트 PC의 브라우저에서 Claude 로그인을 완료하세요.", failed: "로그인 실패",
        timed_out: "로그인 시간이 초과되었습니다.", cancelled: "로그인 취소됨" };
      state.textContent = t(labels[account.state] || "확인 필요");
      card.append(title);
      if (account.id !== "default") card.append(state);
      if (account.id !== "default" && (data.enabled || account.state === "pending")) {
        const actions = element("div", "pool-toolbar");
        const cancel = account.state === "pending";
        const action = button(() => void run({ action: cancel ? "cancel" : "login", id: account.id }), actions);
        action.textContent = t(cancel ? "로그인 취소" : account.state === "saved" ? "다시 로그인" : "호스트에서 로그인");
        action.disabled = busy || (!cancel && pending);
        card.append(actions);
      }
      list.append(card);
    }
  }

  async function run(body) {
    if (busy) return;
    clearTimeout(timer);
    busy = true;
    render();
    try {
      data = await requestClaudeAccounts(body);
      if (body?.action === "create") input.value = "";
      status.textContent = "";
    } catch (error) {
      status.textContent = body ? t(error.message) : t("Claude 계정 목록을 불러오지 못했습니다.");
    } finally {
      busy = false;
      render();
      if (visible && (data?.accounts?.some(account => account.state === "pending") || body?.action === "login")) {
        timer = setTimeout(() => void run(), 2000);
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
