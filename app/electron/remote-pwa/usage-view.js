import { remotePath } from './base-path.js';
import { t, getLanguage, monthLabel, bucketLabel } from './i18n.js';
import { text, make } from './dom.js';

export function createUsageView({ ui, isSelected, isSessionsView, isPageActive }) {
  const $ = selector => document.querySelector(selector);
  let usageSummary = null;
  let usageLoading = false;
  let usageRefreshing = false;
  let usageError = "";
  let usageLoadedAt = 0;
  let usageLoadAttempted = false;
  const usageNow = new Date();
  let usageSelection = {
    mode: "month",
    year: usageNow.getFullYear(),
    month: usageNow.getMonth() + 1,
    week: null,
  };
  let usageRequestSerial = 0;
  let usageQuickRenderKey = "";
  let usageRefreshPollTimer = 0;

  function clampUsage(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.min(100, Math.max(0, number));
  }

  function usageRemaining(value) {
    return 100 - clampUsage(value);
  }

  function formatUsagePercent(value) {
    const percent = clampUsage(value);
    return `${percent >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10}%`;
  }

  function formatRemainingPercent(value) {
    const percent = usageRemaining(value);
    return `${percent >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10}%`;
  }

  function formatUsageWindow(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value) || value <= 0) return t("사용 한도");
    if (value === 10_080) return t("주간 한도");
    if (value % 1_440 === 0) return t("{0}일 한도", [value / 1_440]);
    if (value % 60 === 0) return t("{0}시간 한도", [value / 60]);
    return t("{0}분 한도", [value]);
  }

  function formatUsageReset(resetsAt) {
    const seconds = Number(resetsAt);
    if (!Number.isFinite(seconds) || seconds <= 0) return t("초기화 시간 미확인");
    const value = new Date(seconds * 1000);
    const date = new Intl.DateTimeFormat(getLanguage(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(value);
    return t("{0} 초기화", [date]);
  }

  function formatUsageUpdated(updatedAt) {
    const timestamp = Number(updatedAt);
    if (!Number.isFinite(timestamp) || timestamp <= 0) return t("아직 갱신되지 않음");
    const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
    if (elapsedMinutes < 1) return t("방금 갱신");
    if (elapsedMinutes < 60) return t("{0}분 전", [elapsedMinutes]);
    const hours = Math.floor(elapsedMinutes / 60);
    if (hours < 24) return t("{0}시간 전", [hours]);
    return t("{0}일 전", [Math.floor(hours / 24)]);
  }

  function tokenCount(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
  }

  function formatTokenCount(value) {
    return new Intl.NumberFormat(getLanguage()).format(tokenCount(value));
  }

  function formatCompactTokenCount(value) {
    return new Intl.NumberFormat(getLanguage(), {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(tokenCount(value));
  }

  function usagePeriodMeta(period) {
    return t("{0}개 기록", [formatTokenCount(period?.events)]);
  }

  function usageSvgNode(name, attributes = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  }

  let usageMeasure = "tokens";
  const usageAmount = row => usageMeasure === "usd" ? Number(row?.baselineUsd) || 0 : tokenCount(row?.totalTokens);
  const usageMoney = value => '$' + (Number(value) || 0).toLocaleString('en-US', {minimumFractionDigits:2,maximumFractionDigits:2});
  const usageFormat = value => usageMeasure === "usd" ? usageMoney(value) : formatTokenCount(value);
  const usageCompact = value => usageMeasure === "usd" ? usageMoney(value) : formatCompactTokenCount(value);
  $('#usageMeasure').addEventListener('click', event => {
    const measure = event.target.closest('[data-measure]')?.dataset.measure;
    if (!measure) return;
    usageMeasure = measure;
    renderUsageHistory();
  });
  function renderUsageChart() {
    const history = usageSummary?.history || {};
    const timeline = Array.isArray(history.buckets) ? history.buckets : [];
    const total = usageAmount(history.totals);
    const maximum = Math.max(0, ...timeline.map((bucket) => usageAmount(bucket)));
    ui.usageChartEmpty.hidden = maximum > 0;
    ui.usageChart.hidden = maximum <= 0;
    ui.usageChart.replaceChildren();
    if (maximum <= 0 || timeline.length === 0) return;

    const width = Math.max(240, Math.round(ui.usageChart.clientWidth || 920));
    const height = width < 600 ? 240 : 280;
    const margin = { top: 20, right: 18, bottom: 40, left: 66 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const slotWidth = plotWidth / timeline.length;
    const barWidth = Math.max(4, Math.min(24, slotWidth * 0.56));
    const labelEvery = Math.max(1, Math.ceil(timeline.length / Math.max(2, Math.floor(plotWidth / 70))));
    const currentKey = text(history?.range?.endDate);
    const svg = usageSvgNode("svg", {
      viewBox: `0 0 ${width} ${height}`,
      preserveAspectRatio: "xMidYMid meet",
      width: "100%",
      height,
      "aria-hidden": "true",
      focusable: "false",
    });

    for (let step = 0; step <= 4; step += 1) {
      const ratio = step / 4;
      const y = margin.top + plotHeight * ratio;
      const value = maximum * (1 - ratio);
      svg.appendChild(usageSvgNode("line", {
        class: "usage-chart-grid-line",
        x1: margin.left,
        x2: width - margin.right,
        y1: y,
        y2: y,
      }));
      const label = usageSvgNode("text", {
        class: "usage-chart-axis-label",
        x: margin.left - 8,
        y: y + 3,
        "text-anchor": "end",
      });
      label.textContent = usageCompact(value);
      svg.appendChild(label);
    }

    timeline.forEach((bucket, index) => {
      const value = usageAmount(bucket);
      const barHeight = value > 0 ? Math.max(2, (value / maximum) * plotHeight) : 0;
      const x = margin.left + index * slotWidth + (slotWidth - barWidth) / 2;
      const y = margin.top + plotHeight - barHeight;
      const bucketKey = text(bucket?.key || bucket?.date);
      const selectedCurrent = bucketKey === currentKey
        || (history?.selection?.mode === "year" && bucketKey === currentKey.slice(0, 7));
      const bar = usageSvgNode("rect", {
        class: `usage-chart-bar${selectedCurrent ? " today" : ""}`,
        x,
        y,
        width: barWidth,
        height: barHeight,
        rx: Math.min(4, barWidth / 2),
      });
      const title = usageSvgNode("title");
      title.textContent = t(usageMeasure === "usd" ? "{0} · {1} USD 기준 환산액 · {2}개 기록" : "{0} · {1} 토큰 · {2}개 기록", [bucketLabel(bucket, usageSelection.mode), usageFormat(value), formatTokenCount(bucket?.events)]);
      bar.appendChild(title);
      svg.appendChild(bar);

      if (index === 0 || index === timeline.length - 1 || (index % labelEvery === 0 && timeline.length - 1 - index >= labelEvery)) {
        const label = usageSvgNode("text", {
          class: "usage-chart-axis-label usage-chart-date-label",
          x: margin.left + index * slotWidth + slotWidth / 2,
          y: height - 9,
          "text-anchor": "middle",
        });
        label.textContent = bucketLabel(bucket, usageSelection.mode);
        svg.appendChild(label);
      }
    });

    ui.usageChart.setAttribute(
      "aria-label",
      t(usageMeasure === "usd" ? "USD 기준 환산액. 합계 {0}, 최고 구간 {1}" : "선택 기간 토큰 사용량 그래프. 합계 {0} 토큰, 최고 구간 {1} 토큰", [usageFormat(total), usageFormat(maximum)]),
    );
    ui.usageChart.appendChild(svg);
  }

  function usageProviderMeta(limit) {
    const id = text(limit?.limitId).toLowerCase();
    if (limit?.profile?.key) {
      const profile = limit.profile;
      const base = profile.provider === "agy" ? { label: "Antigravity", icon: "✦", color: "#a78bfa" } : profile.provider === "claude" ? { label: "Claude", icon: "✻", color: "#cc785c" } : { label: "Codex", icon: "⬢", color: "#10a37f" };
      return { ...base, key: profile.key, label: profile.id === "default" ? base.label : `${base.label} · ${profile.label}` };
    }
    if (id === "codex" || id.startsWith("codex")) {
      return { key: "codex", label: "Codex", icon: "⬢", color: "#10a37f" };
    }
    if (id === "claude" || id.startsWith("claude")) {
      return { key: "claude", label: "Claude", icon: "✻", color: "#cc785c" };
    }
    if (id === "gemini" || id.startsWith("gemini")) {
      return { key: "gemini", label: "Gemini", icon: "✦", color: "#4796e3" };
    }
    return {
      key: id || "unknown",
      label: text(limit?.limitName || limit?.limitId) || t("기타"),
      icon: "•",
      color: "#8b949e",
    };
  }

  function usageGroups() {
    const groups = [];
    const byKey = new Map();
    for (const limit of Array.isArray(usageSummary?.limits) ? usageSummary.limits : []) {
      const meta = usageProviderMeta(limit);
      let group = byKey.get(meta.key);
      if (!group) {
        group = { ...meta, limits: [], profile: limit.profile };
        byKey.set(meta.key, group);
        groups.push(group);
      }
      group.limits.push(limit);
    }
    for (const profile of Array.isArray(usageSummary?.profiles) ? usageSummary.profiles : []) {
      const meta = usageProviderMeta({ profile });
      const group = byKey.get(meta.key);
      if (group) { group.profile = profile; group.label = meta.label; }
      else { const next = { ...meta, profile, limits: [] }; groups.push(next); byKey.set(meta.key, next); }
    }
    for (const group of groups) group.limits.sort((a, b) => {
      const base = limit => limit.profile ? limit.limitId === (limit.profile.id === "default" ? limit.profile.provider : limit.profile.key) : false;
      return Number(base(b)) - Number(base(a));
    });
    const order = group => ({ codex: 0, claude: 1, gemini: 2 })[group.key.split(":")[0]] ?? 3;
    return groups.sort((a, b) => order(a) - order(b) || Number(b.profile?.id === "default") - Number(a.profile?.id === "default"));
  }

  let usageVisibilitySaving = false;
  async function changeUsageVisibility(profile) {
    if (usageVisibilitySaving) return;
    usageVisibilitySaving = true;
    ++usageRequestSerial;
    usageLoading = false; usageRefreshing = false;
    renderUsage();
    try {
      const response = await fetch(remotePath("/api/usage/profile-visibility"), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ profileKey: profile.key, hidden: profile.visible }) });
      const result = await response.json();
      if (!response.ok) throw new Error(text(result?.error) || `HTTP ${response.status}`);
      usageSummary = { ...usageSummary, limits: result.limits, profiles: result.profiles ?? usageSummary?.profiles, updatedAt: result.updatedAt };
      usageError = "";
    } catch (error) { usageError = error?.message || t("표시 설정을 저장하지 못했습니다."); }
    finally { usageVisibilitySaving = false; renderUsage(); }
  }

  function usageToneClass(remaining) {
    if (remaining <= 10) return "critical";
    if (remaining <= 30) return "warning";
    return "healthy";
  }

  function usageLimitName(limit, providerLabel) {
    const label = text(limit?.limitName || limit?.limitId);
    if (!label || label.toLowerCase() === providerLabel.toLowerCase()) return t("기본 한도");
    if (label.toLowerCase().startsWith(`${providerLabel.toLowerCase()} `)) {
      return label.slice(providerLabel.length + 1);
    }
    return label;
  }

  function usageWindowCard(window, index) {
    const remaining = usageRemaining(window.usedPercent);
    const tone = usageToneClass(remaining);
    const card = make("div", `usage-window usage-tone-${tone}`);
    const heading = make("div", "usage-window-heading");
    heading.append(
      make("span", "", formatUsageWindow(window.windowMinutes)),
      make("strong", "", t("{0} 남음", [formatRemainingPercent(window.usedPercent)])),
    );
    const progress = make("span", "usage-remaining-progress");
    const fill = make("span", "usage-remaining-fill");
    fill.style.width = `${remaining}%`;
    progress.appendChild(fill);
    const meta = make("div", "usage-window-meta");
    meta.append(
      make("span", "", t("{0} 사용", [formatUsagePercent(window.usedPercent)])),
      make("span", "", formatUsageReset(window.resetsAt)),
    );
    card.dataset.window = String(index);
    card.append(heading, progress, meta);
    return card;
  }

  function usageHistoryCopy(mode) {
    if (mode === "week") return {
      heading: t("주간 토큰 사용량"),
      description: t("연도와 주차를 선택하면 7일 사용량을 조회합니다."),
      unit: t("주"),
      previous: t("전주"),
      previousButton: t("이전 주"),
      currentButton: t("이번 주"),
      nextButton: t("다음 주"),
      average: t("하루"),
      peak: t("일"),
    };
    if (mode === "year") return {
      heading: t("연간 토큰 사용량"),
      description: t("연도를 선택하면 12개월 사용량을 비교합니다."),
      unit: t("연도"),
      previous: t("전년"),
      previousButton: t("이전 연도"),
      currentButton: t("올해"),
      nextButton: t("다음 연도"),
      average: t("월"),
      peak: t("월"),
    };
    return {
      heading: t("월간 토큰 사용량"),
      description: t("연도와 월을 선택하면 일별 사용량을 조회합니다."),
      unit: t("달"),
      previous: t("전월"),
      previousButton: t("이전 달"),
      currentButton: t("이번 달"),
      nextButton: t("다음 달"),
      average: t("하루"),
      peak: t("일"),
    };
  }

  function usageWeeksInYear(year) {
    const date = new Date(year, 11, 28);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + 4 - (date.getDay() || 7));
    const start = new Date(date.getFullYear(), 0, 1);
    return Math.ceil((((date - start) / 86_400_000) + 1) / 7);
  }

  function adjacentUsageSelection(direction, selection = usageSelection) {
    const next = { ...selection };
    if (next.mode === "year") next.year += direction;
    if (next.mode === "month") {
      next.month += direction;
      if (next.month < 1) { next.month = 12; next.year -= 1; }
      if (next.month > 12) { next.month = 1; next.year += 1; }
    }
    if (next.mode === "week") {
      next.week += direction;
      if (next.week < 1) {
        next.year -= 1;
        next.week = usageWeeksInYear(next.year);
      } else if (next.week > usageWeeksInYear(next.year)) {
        next.year += 1;
        next.week = 1;
      }
    }
    return next;
  }

  function canSelectUsagePeriod(selection, history = usageSummary?.history) {
    const current = history?.current || {};
    const availableYears = Array.isArray(history?.availableYears) ? history.availableYears : [];
    const latestYear = selection.mode === "week"
      ? Number(current.weekYear ?? current.year)
      : Number(current.year);
    const earliestYear = availableYears.length > 0 ? Math.min(...availableYears) : latestYear || usageNow.getFullYear();
    if (selection.year < earliestYear || selection.year > latestYear) return false;
    if (selection.year < latestYear) return true;
    if (selection.mode === "year") return true;
    if (selection.mode === "week") return selection.week <= Number(current.week);
    return selection.month <= Number(current.month);
  }

  function replaceSelectOptions(select, values, selectedValue, label) {
    const signature = JSON.stringify([getLanguage(), values]);
    if (select.dataset.options !== signature) {
      select.dataset.options = signature;
      select.replaceChildren(...values.map((value) => {
        const option = document.createElement("option");
        option.value = String(value);
        option.textContent = label(value);
        return option;
      }));
    }
    select.value = String(selectedValue);
  }

  function renderUsageHistory() {
    const history = usageSummary?.history;
    if (!history?.selection) return;
    const copy = usageHistoryCopy(usageSelection.mode);
    const totals = history.totals || {};
    const previousTotals = history.previous?.totals || {};
    const buckets = Array.isArray(history.buckets) ? history.buckets : [];
    const quickBuckets = Array.isArray(history.quickBuckets) ? history.quickBuckets : [];
    const total = usageAmount(totals);
    const previousTotal = usageAmount(previousTotals);
    const delta = previousTotal > 0 ? ((total - previousTotal) / previousTotal) * 100 : null;
    const visibleEnd = text(history.range?.endDate);
    const visibleBuckets = buckets.filter((bucket) => {
      const key = text(bucket?.key);
      return usageSelection.mode === "year" ? key <= visibleEnd.slice(0, 7) : key <= visibleEnd;
    });
    const averageDivisor = Math.max(1, visibleBuckets.length);
    const peak = visibleBuckets.reduce((best, bucket) => (
      usageAmount(bucket) > usageAmount(best) ? bucket : best
    ), null);

    ui.usageHistoryTitle.textContent = usageMeasure === "usd" ? t("API 기준 환산액 (USD)") : copy.heading;
    for (const button of $('#usageMeasure').querySelectorAll('button')) { button.classList.toggle('selected',button.dataset.measure===usageMeasure); button.setAttribute('aria-pressed',String(button.dataset.measure===usageMeasure)); }
    $('#usageCostNote').hidden = usageMeasure !== 'usd';
    $('#usageCostNote').textContent = t("표준·짧은 문맥 단가 기준. 실제 청구액·주간 한도가 아닙니다. Fast·긴 문맥·캐시 쓰기·도구 비용 제외. 환산 {0}건, 제외 {1}건. 단가 {2}.", [totals.pricedEvents || 0, totals.unpricedEvents || 0, history.pricing?.date || '—']);
    ui.usageHistoryDescription.textContent = copy.description;
    ui.usageHistoryRange.textContent = `${text(history.range?.startDate)} — ${visibleEnd}`;
    ui.usagePreviousPeriod.textContent = copy.previousButton;
    ui.usageCurrentPeriod.textContent = copy.currentButton;
    ui.usageNextPeriod.textContent = copy.nextButton;
    ui.usagePreviousPeriod.disabled = !canSelectUsagePeriod(adjacentUsageSelection(-1), history);
    ui.usageNextPeriod.disabled = !canSelectUsagePeriod(adjacentUsageSelection(1), history);
    for (const button of ui.usageHistoryMode.querySelectorAll("button")) {
      button.classList.toggle("selected", button.dataset.usagePeriod === usageSelection.mode);
    }

    const years = Array.isArray(history.availableYears) && history.availableYears.length > 0
      ? history.availableYears
      : [history.current?.year || usageSelection.year];
    replaceSelectOptions(ui.usageYearSelect, years, usageSelection.year, (value) => t("{0}년", [value]));
    replaceSelectOptions(ui.usageMonthSelect, Array.from({ length: 12 }, (_, index) => index + 1), usageSelection.month, (value) => monthLabel(value));
    replaceSelectOptions(ui.usageWeekSelect, Array.from({ length: usageWeeksInYear(usageSelection.year) }, (_, index) => index + 1), usageSelection.week, (value) => t("{0}주차", [value]));
    ui.usageMonthSelect.hidden = usageSelection.mode !== "month";
    ui.usageWeekSelect.hidden = usageSelection.mode !== "week";
    for (const option of ui.usageMonthSelect.options) {
      option.disabled = usageSelection.year === Number(history.current?.year) && Number(option.value) > Number(history.current?.month);
    }
    for (const option of ui.usageWeekSelect.options) {
      option.disabled = usageSelection.year === Number(history.current?.weekYear ?? history.current?.year)
        && Number(option.value) > Number(history.current?.week);
    }

    const quickRenderKey = JSON.stringify([
      getLanguage(), usageMeasure,
      usageSelection.mode,
      usageSelection.year,
      usageSelection.month,
      usageSelection.week,
      history.current,
      quickBuckets.map((bucket) => [bucket?.value, bucket?.totalTokens, bucket?.baselineUsd]),
    ]);
    if (quickRenderKey !== usageQuickRenderKey) {
      usageQuickRenderKey = quickRenderKey;
      const quickFragment = document.createDocumentFragment();
      for (const bucket of quickBuckets) {
        const value = Number(bucket?.value);
        const period = usageSelection.mode === "week"
          ? { ...usageSelection, week: value }
          : { ...usageSelection, mode: "month", month: value };
        const button = make("button");
        button.type = "button";
        button.dataset.value = String(value);
        button.disabled = !canSelectUsagePeriod(period, history);
        const selected = usageSelection.mode === "week"
          ? value === usageSelection.week
          : usageSelection.mode === "month" && value === usageSelection.month;
        button.classList.toggle("selected", selected);
        button.append(
          make("span", "", usageSelection.mode === "week" ? t("{0}주차", [value]) : monthLabel(value)),
          make("small", "", usageCompact(usageAmount(bucket))),
        );
        quickFragment.appendChild(button);
      }
      ui.usageHistoryQuick.replaceChildren(quickFragment);
      requestAnimationFrame(() => ui.usageHistoryQuick.querySelector(".selected")?.scrollIntoView({ block: "nearest", inline: "center" }));
    }

    ui.usageSelectedLabel.textContent = t("선택 {0}", [copy.unit]);
    ui.usageSelectedTotal.textContent = usageFormat(total);
    ui.usageSelectedMeta.textContent = usagePeriodMeta(totals);
    ui.usageComparisonLabel.textContent = t("{0} 대비", [copy.previous]);
    ui.usageComparisonValue.textContent = delta == null ? "—" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;
    ui.usageComparisonValue.className = delta == null ? "" : delta >= 0 ? "usage-summary-healthy" : "usage-summary-critical";
    ui.usageComparisonMeta.textContent = t("{0} 사용량 {1}", [copy.previous, usageFormat(previousTotal)]);
    ui.usageAverageLabel.textContent = t("{0} 평균", [copy.average]);
    ui.usageAverageValue.textContent = usageFormat(usageMeasure === "usd" ? total / averageDivisor : Math.round(total / averageDivisor));
    ui.usageAverageMeta.textContent = t("{0}{1} 집계", [visibleBuckets.length, usageSelection.mode === "year" ? t("개월") : t("일")]);
    ui.usagePeakLabel.textContent = t("최고 사용{0}", [copy.peak]);
    ui.usagePeakValue.textContent = usageFormat(usageAmount(peak));
    ui.usagePeakMeta.textContent = peak ? bucketLabel(peak, usageSelection.mode) : "—";
    ui.usageChartTitle.textContent = usageSelection.mode === "year"
      ? t("{0}년 월별 사용량", [usageSelection.year])
      : usageSelection.mode === "week"
        ? t("{0}년 {1}주차 일별 사용량", [usageSelection.year, usageSelection.week])
        : t("{0} · {1} 일별 사용량", [usageSelection.year, monthLabel(usageSelection.month, "long")]);
    ui.usageChartDescription.textContent = usageSelection.mode === "year"
      ? t("월별 장기 추세를 비교합니다.")
      : t("선택 기간 안의 일별 사용량 분포입니다.");
    ui.usageChartSummary.textContent = t("{0}{1} 합계 {2}", [visibleBuckets.length, usageSelection.mode === "year" ? t("개월") : t("일"), usageFormat(total)]);
    ui.usageBreakdownTitle.textContent = t("선택 {0} 토큰 상세", [copy.unit]);
    ui.usageTotalTokens.textContent = formatTokenCount(totals.totalTokens);
    ui.usageInputTokens.textContent = formatTokenCount(totals.inputTokens);
    ui.usageOutputTokens.textContent = formatTokenCount(totals.outputTokens);
    ui.usageCacheReadTokens.textContent = formatTokenCount(totals.cacheReadTokens);
    ui.usageCacheWriteTokens.textContent = formatTokenCount(totals.cacheWriteTokens);
    ui.usageReasoningTokens.textContent = formatTokenCount(totals.reasoningOutputTokens);
    renderUsageChart();
  }

  function renderUsage() {
    const allGroups = usageGroups();
    const current = group => group.profile?.visible !== false;
    const groups = allGroups.filter(current);
    const otherGroups = allGroups.filter(group => !current(group));
    const tokens = usageSummary?.tokens || {};
    const windows = groups.flatMap((group) => group.limits.flatMap((limit) => (
      [limit?.primary, limit?.secondary].filter((window) => (
        window && Number.isFinite(Number(window.usedPercent))
      ))
    )));
    const remaining = windows.length > 0
      ? Math.min(...windows.map((window) => usageRemaining(window.usedPercent)))
      : null;
    const updatedAt = Math.max(
      0,
      ...groups.flatMap((group) => group.limits.map((limit) => Number(limit?.updatedAt) || 0)),
    );
    ui.usageProviderCount.textContent = String(groups.length);
    ui.usageTokenEvents.textContent = t("{0}개 사용 기록 기준", [formatTokenCount(tokens.events)]);
    if (usageSummary?.tokensUpdatedAt) ui.usageTokenEvents.textContent += ` · ${formatUsageUpdated(usageSummary.tokensUpdatedAt)}`;
    if (usageSummary?.tokensRefreshPending) ui.usageTokenEvents.textContent += ` · ${t("사용 기록 집계 중…")}`;
    renderUsageHistory();
    ui.usageProviderSummary.textContent = String(groups.length);
    ui.usageRemainingSummary.textContent = remaining == null
      ? "—"
      : `${remaining >= 10 ? Math.round(remaining) : Math.round(remaining * 10) / 10}%`;
    ui.usageRemainingSummary.className = remaining == null
      ? ""
      : `usage-summary-${usageToneClass(remaining)}`;
    ui.usageUpdatedSummary.textContent = formatUsageUpdated(updatedAt);
    ui.refreshUsageButton.disabled = usageLoading || usageVisibilitySaving || usageSummary?.refreshPending === true;
    ui.refreshUsageButton.textContent = usageRefreshing || usageSummary?.refreshPending ? t("갱신 중…") : t("새로고침");

    if (usageError) {
      ui.usageMessage.hidden = false;
      ui.usageMessage.dataset.state = "error";
      ui.usageMessage.textContent = t("사용량을 불러오지 못했습니다: {0}", [usageError]);
    } else if (usageLoading && !usageSummary) {
      ui.usageMessage.hidden = false;
      ui.usageMessage.dataset.state = "loading";
      ui.usageMessage.textContent = t("Codex·Claude 사용량을 확인하고 있습니다.");
    } else if (usageSummary?.tokensRefreshFailed) {
      ui.usageMessage.hidden = false;
      ui.usageMessage.dataset.state = "error";
      ui.usageMessage.textContent = t("일부 사용 기록을 갱신하지 못했습니다. 저장된 집계를 표시합니다. 새로고침으로 다시 시도하세요.");
    } else if (groups.length === 0) {
      ui.usageMessage.hidden = false;
      ui.usageMessage.dataset.state = "empty";
      ui.usageMessage.textContent = otherGroups.length ? t("기본 화면에 표시 중인 계정이 없습니다. 이전·기타 프로필에서 다시 표시할 수 있습니다.") : t("사용량 정보가 아직 없습니다. Codex 또는 Claude 세션을 실행한 뒤 새로고침하세요.");
    } else {
      ui.usageMessage.hidden = true;
      delete ui.usageMessage.dataset.state;
    }

    const expanded = new Set([...ui.usageProviderGrid.querySelectorAll("details[open][data-usage-section]")].map(element => element.dataset.usageSection));
    const fragment = document.createDocumentFragment();
    const review = make("details", "usage-profile-review");
    review.dataset.usageSection = "profile-review";
    review.open = expanded.has("profile-review");
    review.append(make("summary", "", t("이전·기타 프로필 {0}개", [otherGroups.length])), make("p", "usage-profile-note", t("이전용 이름으로 보관된 프로필, 등록이 해제된 계정과 직접 숨긴 프로필입니다. 표시를 숨겨도 로그인·대화·사용량 기록은 유지됩니다. 이름이나 사용률만으로 같은 계정으로 합치지 않습니다.")));
    for (const provider of allGroups) {
      const card = make("section", "usage-provider-card");
      card.dataset.provider = provider.key;
      const header = make("div", "usage-provider-heading");
      const identity = make("div", "usage-provider-identity");
      const icon = make("span", "usage-provider-icon", provider.icon);
      icon.style.color = provider.color;
      const title = make("div");
      title.append(make("strong", "", provider.label));
      const plan = provider.limits.find((limit) => text(limit?.planType))?.planType;
      if (plan) title.append(make("span", "", text(plan)));
      identity.append(icon, title);
      const providerUpdated = Math.max(
        0,
        ...provider.limits.map((limit) => Number(limit?.updatedAt) || 0),
      );
      header.append(identity, make("span", "usage-provider-updated", formatUsageUpdated(providerUpdated)));
      const profile = provider.profile;
      if (profile) {
        const toggle = make("button", "usage-profile-toggle", profile.visible ? t("기본 표시에서 숨기기") : t("기본 화면에 표시"));
        toggle.type = "button"; toggle.disabled = usageVisibilitySaving;
        toggle.onclick = () => void changeUsageVisibility(profile);
        header.append(toggle);
      }

      const limitList = make("div", "usage-limit-list");
      if (profile?.routing) {
        const routing = make("p", "usage-profile-note", t(profile.routing.enabled ? "분산 참여" : "분산 제외 · 사용량 표시 유지"));
        routing.dataset.routing = profile.routing.enabled ? "included" : "excluded";
        limitList.append(routing);
        const status = profile.refresh?.status;
        if (status && status !== "success") limitList.append(make("p", "usage-profile-note", t(
          status === "refreshing" ? "최신 한도 조회 중…"
            : status === "login_required" ? "로그인이 필요합니다. 계정 관리·분산에서 다시 로그인하세요."
            : status === "unavailable" ? "한도를 아직 조회하지 않았습니다."
            : "한도 갱신에 실패했습니다. 이전 조회값을 유지합니다.")));
      }
      if (!provider.limits.length) limitList.append(make("p", "usage-profile-note", t("한도 확인 전입니다. 등록된 계정의 한도가 수집되면 표시됩니다.")));
      const extras = make("details", "usage-extra-limits");
      extras.dataset.usageSection = provider.key;
      extras.open = expanded.has(provider.key);
      extras.append(make("summary", "", t("추가 한도 {0}개", [Math.max(0, provider.limits.length - 1)])));
      for (const [limitIndex, limit] of provider.limits.entries()) {
        const limitCard = make("article", "usage-limit-card");
        limitCard.appendChild(make("strong", "usage-limit-name", usageLimitName(limit, provider.label)));
        limitCard.appendChild(make("small", "usage-provider-updated", formatUsageUpdated(Number(limit.updatedAt) || 0)));
        const limitWindows = [limit?.primary, limit?.secondary].filter((window) => (
          window && Number.isFinite(Number(window.usedPercent))
        ));
        const windowGrid = make("div", "usage-window-grid");
        limitWindows.forEach((window, index) => windowGrid.appendChild(usageWindowCard(window, index)));
        limitCard.appendChild(windowGrid);
        if (limit?.credits?.unlimited || limit?.credits?.hasCredits) {
          limitCard.appendChild(make(
            "p",
            "usage-credit",
            limit.credits.unlimited
              ? t("추가 사용량 무제한")
              : t("추가 사용량 {0}", [text(limit.credits.balance) || t("확인 가능")]),
          ));
        }
        (limitIndex === 0 ? limitList : extras).appendChild(limitCard);
      }
      if (provider.limits.length > 1) limitList.appendChild(extras);
      card.append(header, limitList);
      if (profile && !profile.registered) card.append(make("p", "usage-profile-note", t("등록된 계정이 없는 저장된 한도입니다.")));
      (current(provider) ? fragment : review).appendChild(card);
    }
    if (otherGroups.length) fragment.appendChild(review);
    ui.usageProviderGrid.replaceChildren(fragment);
  }

  function shouldPoll() {
    return isSelected() && !isSessionsView() && !document.hidden && isPageActive();
  }

  function scheduleUsageRefresh() {
    if (!shouldPoll()) {
      window.clearTimeout(usageRefreshPollTimer);
      usageRefreshPollTimer = 0;
      return;
    }
    if (usageRefreshPollTimer) return;
    usageRefreshPollTimer = window.setTimeout(() => {
      usageRefreshPollTimer = 0;
      if (shouldPoll() && !usageLoading && !usageVisibilitySaving) void loadUsage(false);
      else scheduleUsageRefresh();
    }, usageSummary?.refreshPending || usageSummary?.tokensRefreshPending ? 1_000 : 30_000);
  }

  async function loadUsage(refresh = false) {
    if (usageVisibilitySaving) return;
    const requestSerial = ++usageRequestSerial;
    // Keep the user's requested period stable while the previous history is
    // still rendered. renderUsage() must never be allowed to turn this request
    // back into the period from the last response.
    const requestedSelection = { ...usageSelection };
    usageLoadAttempted = true;
    usageLoading = true;
    usageRefreshing = refresh;
    usageError = "";
    renderUsage();
    try {
      const query = new URLSearchParams({
        period: requestedSelection.mode,
        year: String(requestedSelection.year),
      });
      if (requestedSelection.mode === "month") query.set("month", String(requestedSelection.month));
      if (requestedSelection.mode === "week" && requestedSelection.week != null) query.set("week", String(requestedSelection.week));
      if (refresh) query.set("refresh", "1");
      const response = await fetch(remotePath(`/api/usage?${query}`), {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (response.status === 401 || response.status === 403) {
        location.reload();
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(text(result?.error) || `HTTP ${response.status}`);
      if (requestSerial !== usageRequestSerial) return;
      usageSummary = {
        updatedAt: Number(result?.updatedAt) || 0,
        tokensUpdatedAt: Number(result?.tokensUpdatedAt) || 0,
        tokensRefreshPending: result?.tokensRefreshPending === true,
        tokensRefreshFailed: result?.tokensRefreshFailed === true,
        refreshPending: result?.refreshPending === true,
        limits: Array.isArray(result?.limits) ? result.limits : [],
        profiles: Array.isArray(result?.profiles) ? result.profiles : [],
        tokens: result?.tokens && typeof result.tokens === "object" ? result.tokens : {},
        periods: result?.periods && typeof result.periods === "object" ? result.periods : {},
        timeline: Array.isArray(result?.timeline) ? result.timeline : [],
        history: result?.history && typeof result.history === "object" ? result.history : null,
      };
      if (usageSummary.history?.selection) {
        usageSelection = { ...usageSelection, ...usageSummary.history.selection };
      }
      usageLoadedAt = Date.now();
    } catch (error) {
      if (requestSerial !== usageRequestSerial) return;
      usageError = error instanceof Error ? error.message : String(error);
    } finally {
      if (requestSerial !== usageRequestSerial) return;
      usageLoading = false;
      usageRefreshing = false;
      renderUsage();
      window.clearTimeout(usageRefreshPollTimer);
      usageRefreshPollTimer = 0;
      scheduleUsageRefresh();
    }
  }

  ui.refreshUsageButton.addEventListener("click", () => { void loadUsage(true); });
  ui.usageHistoryMode.addEventListener("click", (event) => {
    const mode = event.target.closest("button")?.dataset.usagePeriod;
    if (!["week", "month", "year"].includes(mode) || mode === usageSelection.mode) return;
    const current = usageSummary?.history?.current || {
      year: usageNow.getFullYear(),
      month: usageNow.getMonth() + 1,
      week: usageSelection.week || 1,
    };
    usageSelection = { ...usageSelection, mode };
    if (mode === "week") {
      const currentWeekYear = Number(current.weekYear ?? current.year);
      usageSelection.year = Math.min(usageSelection.year, currentWeekYear);
      usageSelection.week = usageSelection.year === currentWeekYear
        ? Number(current.week)
        : Math.min(Number(usageSelection.week) || 1, usageWeeksInYear(usageSelection.year));
    }
    if (mode !== "week") usageSelection.year = Math.min(usageSelection.year, Number(current.year));
    if (mode === "month" && usageSelection.year === Number(current.year)) usageSelection.month = Math.min(usageSelection.month, Number(current.month));
    void loadUsage();
  });
  ui.usageYearSelect.addEventListener("change", () => {
    const current = usageSummary?.history?.current || {};
    usageSelection.year = Number(ui.usageYearSelect.value);
    usageSelection.week = Math.min(Number(usageSelection.week) || 1, usageWeeksInYear(usageSelection.year));
    if (usageSelection.year === Number(current.year)) {
      usageSelection.month = Math.min(usageSelection.month, Number(current.month));
    }
    if (usageSelection.mode === "week" && usageSelection.year === Number(current.weekYear ?? current.year)) {
      usageSelection.week = Math.min(usageSelection.week || Number(current.week), Number(current.week));
    }
    void loadUsage();
  });
  ui.usageMonthSelect.addEventListener("change", () => {
    usageSelection.month = Number(ui.usageMonthSelect.value);
    void loadUsage();
  });
  ui.usageWeekSelect.addEventListener("change", () => {
    usageSelection.week = Number(ui.usageWeekSelect.value);
    void loadUsage();
  });
  ui.usagePreviousPeriod.addEventListener("click", () => {
    usageSelection = adjacentUsageSelection(-1);
    void loadUsage();
  });
  ui.usageNextPeriod.addEventListener("click", () => {
    const next = adjacentUsageSelection(1);
    if (!canSelectUsagePeriod(next)) return;
    usageSelection = next;
    void loadUsage();
  });
  ui.usageCurrentPeriod.addEventListener("click", () => {
    const current = usageSummary?.history?.current || {};
    usageSelection = {
      ...usageSelection,
      year: usageSelection.mode === "week"
        ? Number(current.weekYear ?? current.year) || usageNow.getFullYear()
        : Number(current.year) || usageNow.getFullYear(),
      month: Number(current.month) || usageNow.getMonth() + 1,
      week: Number(current.week) || usageSelection.week,
    };
    void loadUsage();
  });
  ui.usageHistoryQuick.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-value]");
    if (!button || button.disabled) return;
    const value = Number(button.dataset.value);
    if (usageSelection.mode === "week") usageSelection.week = value;
    else {
      usageSelection.mode = "month";
      usageSelection.month = value;
    }
    void loadUsage();
  });

  return {
    render() {
      renderUsage();
      if (!usageLoadAttempted && !isSessionsView()) void loadUsage(true);
    },
    refreshIfStale() {
      if (!usageLoading && (!usageSummary || Date.now() - usageLoadedAt >= 60_000)) void loadUsage(true);
    },
    refreshIfIdle() {
      if (isSelected() && !usageLoading) void loadUsage(false);
    },
    invalidateLabels() { usageQuickRenderKey = ""; },
    schedule: scheduleUsageRefresh,
    load: loadUsage,
  };
}
