import { describe, expect, it } from "vitest";
import {
  clampUsagePercent,
  formatResetRemaining,
  formatResetShort,
  formatUpdatedAgo,
  formatUsagePercent,
  formatUsageWindow,
  groupUsageProviders,
  groupUsageProfiles,
  primaryUsageWindow,
  statusBarUsage,
  usageLimitShortName,
  usageProviderKey,
  usageTone,
  type UsageRateLimit,
} from "./usageRateLimits";

function limitOf(limitId: string, limitName: string | null): UsageRateLimit {
  return {
    limitId,
    limitName,
    planType: null,
    primary: { usedPercent: 10, windowMinutes: 300, resetsAt: null },
    secondary: null,
    credits: { hasCredits: false, unlimited: false, balance: null },
    updatedAt: 0,
  };
}

describe("usage rate limit formatting", () => {
  it("shows Claude Fable weekly 99% when the saved account ceiling has expired", () => {
    const now = 1_800_000_000_000;
    const account = {
      ...limitOf("claude", "Claude"),
      primary: { usedPercent: 60, windowMinutes: 300, resetsAt: now / 1000 },
    };
    const fable = {
      ...limitOf("claude:weekly_scoped:fable", "Claude Fable"),
      primary: { usedPercent: 99, windowMinutes: 10_080, resetsAt: now / 1000 + 3600 },
    };
    const [group] = groupUsageProviders([account, fable]);
    expect(statusBarUsage(group, now - 1)?.window.usedPercent).toBe(60);
    expect(statusBarUsage(group, now)).toEqual({ limit: fable, window: fable.primary });
    expect(statusBarUsage(group, (now / 1000 + 3600) * 1000)).toBeNull();
    const [modelOnly] = groupUsageProviders([fable]);
    expect(statusBarUsage(modelOnly, now)?.window.usedPercent).toBe(99);
  });

  it("uses the weekly window when Claude does not report a session ceiling", () => {
    const limit = { ...limitOf("claude", "Claude"), planType: "ultra", primary: null,
      secondary: { usedPercent: 26, windowMinutes: 10_080, resetsAt: 1_799_000_000 } };
    expect(primaryUsageWindow(limit)).toBe(limit.secondary);
    expect(formatUsageWindow(primaryUsageWindow(limit)!.windowMinutes)).toBe("주간 한도");
  });
  it("uses the selected locale for usage units and relative time", () => {
    expect(formatUsageWindow(300, "es")).toBe("5 horas · Límite de uso");
    expect(formatUsageWindow(10080, "zh-TW")).toBe("每週額度");
    expect(formatResetRemaining(null, 0, "ja")).toBe("リセット時刻は不明です");
    expect(formatUpdatedAgo(1000, 121000, "es")).toBe("hace 2 minutos");
    expect(formatUpdatedAgo(1000, 1001, "zh-CN")).toBe("刚刚更新");
  });
  it("formats common rate-limit windows", () => {
    expect(formatUsageWindow(300)).toBe("5시간 한도");
    expect(formatUsageWindow(10_080)).toBe("주간 한도");
    expect(formatUsageWindow(null)).toBe("사용 한도");
  });

  it("formats reset as absolute local wall-clock time", () => {
    const ts = Math.floor(Date.parse("2026-07-21T18:53:00") / 1000);
    const d = new Date(ts * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(formatResetRemaining(ts)).toBe(
      `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(
        d.getMinutes()
      )} 초기화`
    );
    expect(formatResetRemaining(null)).toBe("초기화 시간 미확인");
  });

  it("clamps percentages and assigns warning levels", () => {
    expect(clampUsagePercent(108)).toBe(100);
    expect(formatUsagePercent(2.25)).toBe("2.3%");
    expect(usageTone(69)).toBe("normal");
    expect(usageTone(70)).toBe("warning");
    expect(usageTone(90)).toBe("danger");
  });

  it("formats relative refresh time", () => {
    const now = Date.UTC(2026, 6, 18, 0, 10, 0);
    expect(formatUpdatedAgo(now - 6 * 60_000, now)).toBe("6분 전 갱신");
  });

  it("formats compact absolute reset time for the status bar", () => {
    const ts = Math.floor(Date.parse("2026-07-21T18:53:00") / 1000);
    const d = new Date(ts * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(formatResetShort(ts)).toBe(
      `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(
        d.getMinutes()
      )}`
    );
    expect(formatResetShort(null)).toBe("");
  });
});

describe("usage provider grouping", () => {
  it("shows registered Codex and Claude inventories without fabricating usage or duplicating groups", () => {
    const profiles = ["codex", "claude"].flatMap(provider => ["a", "b"].map(id => ({key:`${provider}:${id}`,provider,id,label:id,registered:true,current:false,hidden:false,visible:true})));
    const snapshot = {...limitOf('claude:a','Claude · a'),profile:profiles[2]};
    const groups = groupUsageProfiles({ updatedAt:0,profiles,limits:[snapshot] });
    expect(groups.map(group=>group.key)).toEqual(['codex:a','codex:b','claude:a','claude:b']);
    expect(groups.map(group=>group.limits.length)).toEqual([0,0,1,0]);
    expect(groups[0].label).toBe('Codex · a');
    expect(groups[2].limits[0]).toBe(snapshot);
    profiles[2].visible=false;
    expect(groupUsageProfiles({updatedAt:0,profiles,limits:[snapshot]})[2].profile?.visible).toBe(false);
  });
  it("separates Claude profile ids and places account-wide quotas before model windows", () => {
    const accountLimit = (id: string, model = false) => ({ ...limitOf(`claude:${id}${model ? ':weekly:fable' : ''}`, 'Same label'), profile: {key:`claude:${id}`,provider:'claude',id,label:'Same label',registered:true,current:true,hidden:false,visible:true} });
    const groups = groupUsageProviders([accountLimit('a', true), accountLimit('b'), accountLimit('a')]);
    expect(groups.map(group=>group.key)).toEqual(['claude:a','claude:b']);
    expect(groups[0].limits.map(limit=>limit.limitId)).toEqual(['claude:a','claude:a:weekly:fable']);
    expect(groups.every(group=>group.icon==='✻')).toBe(true);
  });
  it("maps limit ids to provider keys", () => {
    expect(usageProviderKey(limitOf("codex", null))).toBe("codex");
    expect(usageProviderKey(limitOf("claude", "Claude"))).toBe("claude");
    expect(
      usageProviderKey(limitOf("claude:model:fable", "Claude Fable"))
    ).toBe("claude");
    expect(usageProviderKey(limitOf("gemini", "Gemini"))).toBe("gemini");
  });

  it("groups limits per provider preserving order", () => {
    const groups = groupUsageProviders([
      limitOf("codex", null),
      limitOf("claude", "Claude"),
      limitOf("claude:model:fable", "Claude Fable"),
    ]);
    expect(groups.map((group) => group.key)).toEqual(["codex", "claude"]);
    expect(groups[1].limits).toHaveLength(2);
    expect(groups[0].label).toBe("Codex");
    expect(groups[1].label).toBe("Claude");
  });

  it("derives short names inside a provider", () => {
    expect(
      usageLimitShortName(limitOf("claude", "Claude"), "Claude")
    ).toBe("");
    expect(
      usageLimitShortName(limitOf("claude:model:fable", "Claude Fable"), "Claude")
    ).toBe("Fable");
    expect(usageLimitShortName(limitOf("codex", null), "Codex")).toBe("");
  });
});


it("shows different Codex accounts as separate labeled provider groups", () => {
  const groups = groupUsageProviders([limitOf("codex", null), limitOf("codex:a", "Codex · Personal"), limitOf("codex:b", "Codex · Work")]);
  expect(groups.map((g) => g.label)).toEqual(["Codex", "Codex · Personal", "Codex · Work"]);
  expect(groups.every((g) => g.limits.length === 1)).toBe(true);
});
