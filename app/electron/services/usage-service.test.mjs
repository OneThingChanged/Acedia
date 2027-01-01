import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UsageService } from "./usage-service.mjs";

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

describe("Electron usage index", () => {
  it("attributes only Codex transcript events inside recorded account assignment periods", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-pool-usage-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] });
    const insert = service.db().prepare(`INSERT INTO usage_events
      (source_key,ts,agent_id,tool,input_tokens,cache_read_tokens,output_tokens,reasoning_output_tokens,total_tokens,raw_kind)
      VALUES (?,?,?,'codex',?,?,?,?,?,'codex_token_count_v2')`);
    const base = Math.floor(Date.now() / 1000) - 100;
    insert.run('before', base + 10, 'agent-1', 5, 1, 2, 0, 8);
    insert.run('inside', base + 20, 'agent-1', 10, 3, 4, 2, 19);
    insert.run('other-agent', base + 20, 'agent-2', 100, 0, 100, 0, 200);
    insert.run('after', base + 40, 'agent-1', 7, 1, 3, 0, 11);
    expect(service.poolTranscriptUsage([{ agentId: 'agent-1', startedAt: (base + 15) * 1000,
      endedAt: (base + 30) * 1000 }])).toEqual({ events: 1, inputTokens: 13, outputTokens: 6, cachedTokens: 3 });
    expect(service.poolTranscriptUsage([{ agentId: 'agent-1', startedAt: (base + 50) * 1000 }])).toBeNull();
    service.close();
  });
  it("incrementally indexes Codex token events without duplicates", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-")); roots.push(root);
    const transcript = path.join(root, "session.jsonl");
    const record = { timestamp: new Date().toISOString(), type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { input_tokens: 10, output_tokens: 3, cached_input_tokens: 2, reasoning_output_tokens: 1, total_tokens: 13 }, total_token_usage: { total_tokens: 13 } }, rate_limits: { limit_id: "codex", limit_name: null, primary: { used_percent: 25, window_minutes: 10_080, resets_at: 1_784_928_404 }, secondary: null, credits: { has_credits: false, unlimited: false, balance: "0" }, plan_type: "pro" } } };
    fs.writeFileSync(transcript, `${JSON.stringify(record)}\n`);
    const sessionService = { scan: async () => [{ path: transcript, sessionId: "s1", cwd: root }] };
    const service = new UsageService(path.join(root, "usage.db"), sessionService);
    service.syncCatalog([{ id: "p", name: "P", folder: root }], [{ id: "a", projectId: "p", name: "A", folder: root, aiToolId: "codex", lastSessionId: "s1" }]);
    expect((await service.ingestAll()).events).toBe(1);
    expect((await service.ingestAll()).events).toBe(0);
    expect(service.dashboardSummary()).toMatchObject({
      events: 1,
      inputTokens: 8,
      outputTokens: 2,
      cacheReadTokens: 2,
      reasoningOutputTokens: 1,
      totalTokens: 13,
    });
    expect(service.rateLimitSummary()).toMatchObject({
      limits: [{
        limitId: "codex",
        planType: "pro",
        primary: { usedPercent: 25, windowMinutes: 10_080, resetsAt: 1_784_928_404 },
      }],
    });
    service.close();
  });

  it("skips repeated Codex cumulative snapshots across incremental reads and preserves resets", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-repeat-")); roots.push(root);
    const transcript = path.join(root, "session.jsonl");
    let sequence = 0;
    const record = (total, cumulative) => ({
      timestamp: new Date(Date.now() + sequence++ * 1_000).toISOString(),
      type: "event_msg",
      payload: {
        type: "token_count",
        info: {
          last_token_usage: {
            input_tokens: total - 1,
            output_tokens: 1,
            cached_input_tokens: Math.min(2, total - 1),
            total_tokens: total,
          },
          total_token_usage: { total_tokens: cumulative },
        },
      },
    });
    fs.writeFileSync(transcript, `${JSON.stringify(record(13, 13))}\n`);
    const service = new UsageService(path.join(root, "usage.db"), {
      scan: async () => [{ path: transcript, sessionId: "s1", cwd: root }],
    });

    expect((await service.ingestAll()).events).toBe(1);
    fs.appendFileSync(transcript, `${JSON.stringify(record(13, 13))}\n`);
    expect((await service.ingestAll()).events).toBe(0);
    fs.appendFileSync(transcript, `${JSON.stringify(record(7, 20))}\n`);
    expect((await service.ingestAll()).events).toBe(1);
    fs.appendFileSync(transcript, `${JSON.stringify(record(5, 5))}\n`);
    expect((await service.ingestAll()).events).toBe(1);
    fs.appendFileSync(transcript, `${JSON.stringify(record(5, 5))}\n`);
    expect((await service.ingestAll()).events).toBe(0);

    expect(service.dashboardSummary()).toMatchObject({ events: 3, totalTokens: 25 });
    expect(service.db().prepare(`SELECT last_cumulative lastCumulative,
      cumulative_segment cumulativeSegment FROM usage_sources`).get()).toMatchObject({
        lastCumulative: 5,
        cumulativeSegment: 1,
      });
    service.close();
  });

  it("corrects legacy Codex totals, removes repeated snapshots, and rebuilds daily rollups", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-migrate-")); roots.push(root);
    const databasePath = path.join(root, "usage.db");
    const transcript = path.join(root, "session.jsonl");
    let service = new UsageService(databasePath, { scan: async () => [] });
    const database = service.db();
    const insert = database.prepare(`INSERT INTO usage_events (
      source_key,ts,session_id,tool,source_path,source_offset,input_tokens,output_tokens,
      cache_read_tokens,reasoning_output_tokens,total_tokens,raw_kind
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    const ts = Math.floor(Date.now() / 1000);
    insert.run("codex:s1:1000:13", ts, "s1", "codex", transcript, 10, 10, 3, 2, 1, 16, "codex_token_count");
    insert.run("codex:s1:1001:13", ts + 1, "s1", "codex", transcript, 20, 10, 3, 2, 1, 16, "codex_token_count");
    database.prepare(`INSERT INTO usage_sources (
      source_path,tool,session_id,last_offset,last_size,updated_at
    ) VALUES (?,?,?,?,?,?)`).run(transcript, "codex", "s1", 20, 20, Date.now());
    database.prepare("INSERT OR REPLACE INTO usage_daily(day,events,total_tokens) VALUES(?,?,?)")
      .run("2020-01-01", 99, 9999);
    database.prepare("INSERT OR REPLACE INTO usage_meta(key,value) VALUES(?,?)")
      .run("usage_event_parser_version", "1");
    service.close();

    service = new UsageService(databasePath, { scan: async () => [] });
    expect(service.dashboardSummary()).toMatchObject({
      events: 1,
      inputTokens: 8,
      outputTokens: 2,
      cacheReadTokens: 2,
      reasoningOutputTokens: 1,
      totalTokens: 13,
    });
    expect(service.db().prepare("SELECT COUNT(*) count FROM usage_daily").get().count).toBe(1);
    expect(service.db().prepare("SELECT value FROM usage_meta WHERE key=?")
      .get("usage_event_parser_version").value).toBe("2");
    expect(service.db().prepare(`SELECT last_cumulative lastCumulative,
      cumulative_segment cumulativeSegment FROM usage_sources`).get()).toMatchObject({
        lastCumulative: 13,
        cumulativeSegment: 0,
      });
    service.close();
  });

  it("persists daily aggregates and rolls up only newly inserted events", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-rollup-")); roots.push(root);
    const databasePath = path.join(root, "usage.db");
    let service = new UsageService(databasePath, { scan: async () => [] });
    let insert = service.db().prepare(`INSERT INTO usage_events (
      source_key, ts, tool, input_tokens, output_tokens, total_tokens, raw_kind
    ) VALUES (?, ?, 'codex', ?, ?, ?, 'test')`);
    const ts = Math.floor(new Date(2026, 7, 8, 12, 0, 0).getTime() / 1000);
    insert.run("first", ts, 80, 20, 100);

    expect(service.dashboardSummary()).toMatchObject({ events: 1, totalTokens: 100 });
    const firstMarker = Number(service.db().prepare(
      "SELECT value FROM usage_meta WHERE key='daily_rollup_event_id'"
    ).get().value);
    service.close();

    service = new UsageService(databasePath, { scan: async () => [] });
    insert = service.db().prepare(`INSERT INTO usage_events (
      source_key, ts, tool, input_tokens, output_tokens, total_tokens, raw_kind
    ) VALUES (?, ?, 'codex', ?, ?, ?, 'test')`);
    insert.run("second", ts + 60, 150, 50, 200);

    expect(service.dashboardSummary()).toMatchObject({ events: 2, totalTokens: 300 });
    expect(Number(service.db().prepare(
      "SELECT value FROM usage_meta WHERE key='daily_rollup_event_id'"
    ).get().value)).toBeGreaterThan(firstMarker);
    expect(service.db().prepare("SELECT events, total_tokens totalTokens FROM usage_daily").get())
      .toMatchObject({ events: 2, totalTokens: 300 });
    service.close();
  });

  it("returns calendar day, week, month totals and a zero-filled 30-day timeline", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-periods-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] });
    const now = new Date(2026, 7, 8, 12, 0, 0);
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(dayStart);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const monthStart = new Date(dayStart.getFullYear(), dayStart.getMonth(), 1);
    const event = service.db().prepare(`INSERT INTO usage_events (
      source_key, ts, tool, input_tokens, total_tokens, raw_kind
    ) VALUES (?, ?, 'codex', ?, ?, 'test')`);
    const add = (key, date, tokens) => event.run(
      key,
      Math.floor(date.getTime() / 1000),
      tokens,
      tokens,
    );
    const today = new Date(dayStart); today.setHours(10);
    const thisWeek = new Date(weekStart); thisWeek.setDate(thisWeek.getDate() + 1); thisWeek.setHours(10);
    const thisMonth = new Date(monthStart); thisMonth.setHours(10);
    const previousMonth = new Date(monthStart); previousMonth.setDate(previousMonth.getDate() - 1); previousMonth.setHours(10);
    const old = new Date(dayStart); old.setDate(old.getDate() - 40); old.setHours(10);
    add("today", today, 100);
    add("week", thisWeek, 200);
    add("month", thisMonth, 300);
    add("previous-month", previousMonth, 400);
    add("old", old, 500);

    const overview = service.usageOverview(now.getTime());
    expect(overview.periods.day).toMatchObject({ events: 1, totalTokens: 100 });
    expect(overview.periods.week).toMatchObject({ events: 2, totalTokens: 300 });
    expect(overview.periods.month).toMatchObject({ events: 3, totalTokens: 600 });
    expect(overview.timeline).toHaveLength(30);
    expect(overview.timeline.reduce((sum, bucket) => sum + bucket.totalTokens, 0)).toBe(1_000);
    expect(overview.timeline.at(-1)).toMatchObject({ totalTokens: 100, events: 1 });
    expect(overview.timeline.some((bucket) => bucket.totalTokens === 0)).toBe(true);
    expect(service.dashboardSummary()).toMatchObject({ events: 5, totalTokens: 1_500 });
    service.close();
  });

  it("returns selectable week, month, and year history from the local database", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-history-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] });
    const event = service.db().prepare(`INSERT INTO usage_events (
      source_key, ts, tool, input_tokens, output_tokens, total_tokens, raw_kind
    ) VALUES (?, ?, 'codex', ?, ?, ?, 'test')`);
    const add = (key, year, month, day, tokens) => {
      const date = new Date(year, month - 1, day, 12, 0, 0);
      event.run(key, Math.floor(date.getTime() / 1000), tokens - 10, 10, tokens);
    };
    add("2025-jan", 2025, 1, 5, 100);
    add("2025-dec", 2025, 12, 20, 200);
    add("2026-jul", 2026, 7, 15, 300);
    add("2026-aug-mon", 2026, 8, 3, 400);
    add("2026-aug-tue", 2026, 8, 4, 500);
    add("2026-aug-sat", 2026, 8, 8, 600);
    const now = new Date(2026, 7, 8, 18, 0, 0).getTime();

    const month = service.usageHistory({ mode: "month", year: 2026, month: 8 }, now);
    expect(month.selection).toMatchObject({ mode: "month", year: 2026, month: 8 });
    expect(month.totals).toMatchObject({ events: 3, totalTokens: 1_500 });
    expect(month.previous.totals).toMatchObject({ events: 1, totalTokens: 300 });
    expect(month.buckets).toHaveLength(31);
    expect(month.buckets.find((bucket) => bucket.key === "2026-08-04")).toMatchObject({ totalTokens: 500 });
    expect(month.quickBuckets).toHaveLength(12);
    expect(month.quickBuckets[7]).toMatchObject({ value: 8, totalTokens: 1_500 });
    expect(month.availableYears).toEqual([2026, 2025]);

    const week = service.usageHistory({ mode: "week", year: 2026, week: 32 }, now);
    expect(week.totals).toMatchObject({ events: 3, totalTokens: 1_500 });
    expect(week.buckets).toHaveLength(7);
    expect(week.quickBuckets).toHaveLength(53);
    expect(week.quickBuckets[31]).toMatchObject({ value: 32, totalTokens: 1_500 });

    const year = service.usageHistory({ mode: "year", year: 2025 }, now);
    expect(year.totals).toMatchObject({ events: 2, totalTokens: 300 });
    expect(year.buckets).toHaveLength(12);
    expect(year.buckets[0]).toMatchObject({ label: "1월", totalTokens: 100 });
    expect(year.buckets[11]).toMatchObject({ label: "12월", totalTokens: 200 });
    expect(() => service.usageHistory({ mode: "month", year: 2026, month: 9 }, now)).toThrow(/future/);
    service.close();
  });

  it("uses the ISO week-year at calendar year boundaries", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-weekyear-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] });
    const now = new Date(2027, 0, 1, 12, 0, 0).getTime();

    const history = service.usageHistory({ mode: "week", year: 2026, week: 53 }, now);

    expect(history.current).toMatchObject({ year: 2027, weekYear: 2026, week: 53 });
    expect(history.selection).toMatchObject({ mode: "week", year: 2026, week: 53 });
    expect(history.availableYears[0]).toBe(2026);
    expect(() => service.usageHistory({ mode: "week", year: 2027, week: 1 }, now)).toThrow(/out of range/);
    const january = service.usageHistory(null, now);
    expect(january.selection).toMatchObject({ mode: "month", year: 2027, month: 1, week: 52 });
    expect(january.current).toMatchObject({ weekYear: 2026, week: 53 });
    expect(service.usageHistory({ mode: "year" }, now).selection.year).toBe(2027);
    expect(service.usageHistory({ mode: "week" }, now).selection).toMatchObject({ year: 2026, week: 53 });
    expect(() => service.usageHistory({ mode: "week", year: 2025, week: 53 }, now)).toThrow(/out of range/);
    service.close();
  });

  it("refreshes a current limit from the tail of a recent transcript", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-tail-")); roots.push(root);
    const transcript = path.join(root, "session.jsonl");
    const now = Date.now();
    const oldRecord = { timestamp: new Date(now - 60_000).toISOString(), type: "event_msg", payload: { type: "message", text: "old" } };
    const rateRecord = { timestamp: new Date(now).toISOString(), type: "event_msg", payload: { type: "token_count", rate_limits: { limit_id: "codex", primary: { used_percent: 42, window_minutes: 300, resets_at: 1_784_400_000 }, secondary: null, credits: { has_credits: false, unlimited: false } } } };
    fs.writeFileSync(transcript, `${JSON.stringify(oldRecord)}\n${JSON.stringify(rateRecord)}\n`);
    const sessionService = { scan: async () => [{ path: transcript, sessionId: "s1", mtimeMs: Date.now() }] };
    const service = new UsageService(path.join(root, "usage.db"), sessionService, {
      claudeCredentialsPath: path.join(root, "no-credentials.json"),
    });

    expect(await service.getRateLimits(true)).toMatchObject({
      limits: [{
        limitId: "codex",
        primary: { usedPercent: 42, windowMinutes: 300, resetsAt: 1_784_400_000 },
      }],
    });
    service.close();
  });

  it("keeps the canonical Codex limit but drops per-model codex ceilings", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-codexmodel-")); roots.push(root);
    const now = Date.now();
    const base = { timestamp: new Date(now).toISOString(), type: "event_msg", payload: { type: "token_count", rate_limits: { limit_id: "codex", primary: { used_percent: 6, window_minutes: 10_080, resets_at: 1 }, secondary: null, credits: {} } } };
    const model = { timestamp: new Date(now + 1_000).toISOString(), type: "event_msg", payload: { type: "token_count", rate_limits: { limit_id: "codex_bengalfox", limit_name: "GPT-5.3-Codex-Spark", primary: { used_percent: 0, window_minutes: 10_080, resets_at: 1 }, secondary: null, credits: {} } } };
    const transcript = path.join(root, "session.jsonl");
    fs.writeFileSync(transcript, `${JSON.stringify(base)}\n${JSON.stringify(model)}\n`);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [{ path: transcript, sessionId: "s1", mtimeMs: Date.now() }] }, {
      claudeCredentialsPath: path.join(root, "no-credentials.json"),
    });
    const ids = (await service.getRateLimits(true)).limits.map((limit) => limit.limitId);
    expect(ids).toContain("codex");
    expect(ids).not.toContain("codex_bengalfox");
    service.close();
  });

  it("maps the Claude OAuth usage endpoint into rate-limit rows", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-claude-")); roots.push(root);
    const usage = {
      five_hour: { utilization: 3, resets_at: "2026-07-18T02:10:00+00:00" },
      seven_day: { utilization: 25, resets_at: "2026-07-21T14:00:00+00:00" },
      extra_usage: { is_enabled: false },
      spend: { enabled: false, balance: null },
      limits: [
        { kind: "session", group: "session", percent: 3 },
        { kind: "weekly_all", group: "weekly", percent: 25 },
        {
          kind: "weekly_scoped", group: "weekly", percent: 42,
          resets_at: "2026-07-21T14:00:00+00:00",
          scope: { model: { id: null, display_name: "Fable" } },
        },
      ],
    };
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] }, {
      claudeUsageFetcher: async () => ({ usage, subscriptionType: "max" }),
    });

    const summary = await service.getRateLimits(true);
    const base = summary.limits.find((limit) => limit.limitId === "claude");
    expect(base).toMatchObject({
      limitName: "Claude",
      planType: "max",
      primary: { usedPercent: 3, windowMinutes: 300, resetsAt: Math.floor(Date.parse(usage.five_hour.resets_at) / 1000) },
      secondary: { usedPercent: 25, windowMinutes: 10_080 },
    });
    const scoped = summary.limits.find((limit) => limit.limitId === "claude:weekly_scoped:fable");
    expect(scoped).toMatchObject({
      limitName: "Claude Fable",
      primary: { usedPercent: 42, windowMinutes: 10_080 },
    });
    service.close();
  });

  it("skips Claude limits when no credentials are available", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-nocreds-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] }, {
      claudeCredentialsPath: path.join(root, "missing-credentials.json"),
    });
    expect(await service.fetchClaudeUsage()).toBeNull();
    expect((await service.getRateLimits(true)).limits).toEqual([]);
    service.close();
  });

  it.each([
    ["legacy weekly-only", {
      five_hour: null, seven_day: { utilization: 25, resets_at: "2026-11-06T14:00:00Z" },
    }],
    ["structured weekly-only", {
      limits: [{ kind: "weekly_all", group: "weekly", percent: 25, resets_at: "2026-11-06T14:00:00Z" }],
    }],
    ["removed structured session with an old compatibility field", {
      five_hour: { utilization: 99, resets_at: "2026-11-02T14:00:00Z" },
      limits: [{ kind: "weekly_all", group: "weekly", percent: 25, resets_at: "2026-11-06T14:00:00Z" }],
    }],
    ["inactive structured session", {
      limits: [
        { kind: "session", group: "session", percent: 99, is_active: false },
        { kind: "weekly_all", group: "weekly", percent: 25, resets_at: "2026-11-06T14:00:00Z" },
      ],
    }],
  ])("displays %s Claude usage without inventing a five-hour limit", async (_name, usage) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-ultra-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] }, {
      claudeUsageFetcher: async () => ({ usage, subscriptionType: "ultra" }),
    });
    try {
      const base = (await service.getRateLimits(true)).limits.find(limit => limit.limitId === "claude");
      expect(base).toMatchObject({
        planType: "ultra", primary: null,
        secondary: { usedPercent: 25, windowMinutes: 10_080, resetsAt: Date.parse("2026-11-06T14:00:00Z") / 1000 },
        credits: { unlimited: false },
      });
    } finally { service.close(); }
  });

  it.each(["pro", "max", "ultra"])("preserves a server-reported session limit for %s", async subscriptionType => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-session-limit-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] }, {
      claudeUsageFetcher: async () => ({ subscriptionType, usage: { limits: [
        { kind: "session", group: "session", percent: 0, resets_at: "2026-11-02T14:00:00Z" },
        { kind: "weekly_all", group: "weekly", percent: 11 },
        { kind: "weekly_scoped", group: "weekly", percent: 42, scope: { model: { display_name: "Fable" } } },
      ] } }),
    });
    try {
      const limits = (await service.getRateLimits(true)).limits;
      expect(limits.find(limit => limit.limitId === "claude")).toMatchObject({
        planType: subscriptionType,
        primary: { usedPercent: 0, windowMinutes: 300 }, secondary: { usedPercent: 11, windowMinutes: 10_080 },
      });
      expect(limits.find(limit => limit.limitId === "claude:weekly_scoped:fable")).toMatchObject({
        primary: { usedPercent: 42, windowMinutes: 10_080 },
      });
    } finally { service.close(); }
  });

  it("clears a previously stored Claude session ceiling when the same account becomes weekly-only", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-ultra-upgrade-")); roots.push(root);
    let usage = { five_hour: { utilization: 99 }, seven_day: { utilization: 12 } };
    const service = new UsageService(path.join(root, "usage.db"), { scan: async () => [] }, {
      claudeUsageFetcher: async () => ({ usage, subscriptionType: "max" }),
    });
    try {
      expect((await service.getRateLimits(true)).limits[0].primary.usedPercent).toBe(99);
      usage = { limits: [{ kind: "weekly_all", group: "weekly", percent: 26 }] };
      expect((await service.getRateLimits(true)).limits[0]).toMatchObject({
        primary: null, secondary: { usedPercent: 26, windowMinutes: 10_080 },
      });
      expect(service.rateLimitSummary().limits[0].primary).toBeNull();
      service.claudeUsageFetcher = async () => ({ status: "timeout" });
      expect((await service.getRateLimits(true)).limits[0]).toMatchObject({ primary: null, secondary: { usedPercent: 26 } });
    } finally { service.close(); }
  });

  it("removes explicitly inactive Claude ceilings on refresh, keeping the current Fable weekly limit for that account", async () => {
    const second = { id: "11111111-1111-4111-8111-111111111111", label: "Other account" };
    const fable = { kind: "weekly_scoped", group: "weekly", percent: 99, is_active: true, scope: { model: { display_name: "Fable" } } };
    const opus = { ...fable, percent: 75, scope: { model: { display_name: "Opus" } } };
    let usage = {
      five_hour: { utilization: 60, resets_at: "2026-12-02T17:59:59Z" },
      seven_day: { utilization: 82 },
      limits: [opus],
    };
    const service = new UsageService(":memory:", { scan: async () => [] }, {
      claudeUsageFetcher: async account => ({ usage: account.id === "default" ? usage : { seven_day: { utilization: 12 } } }),
    });
    service.claudeAccounts = () => [{ id: "default" }, second];
    try {
      const before = await service.refreshRateLimits();
      expect(before.limits.find(limit => limit.limitId === "claude")?.primary?.usedPercent).toBe(60);
      expect(before.limits.some(limit => limit.limitId === "claude:weekly_scoped:opus")).toBe(true);

      usage = { ...usage, limits: [
        { kind: "session", group: "session", percent: 60, is_active: false },
        { kind: "weekly_all", group: "weekly", percent: 82, is_active: false },
        { ...opus, is_active: false }, fable,
      ] };
      const summary = await service.refreshRateLimits();
      expect(summary.limits.map(limit => limit.limitId).sort()).toEqual([`claude:${second.id}`, "claude:weekly_scoped:fable"]);
      expect(summary.limits.find(limit => limit.limitId.endsWith(":fable"))?.primary).toMatchObject({ usedPercent: 99, windowMinutes: 10_080 });
      expect(summary.profiles.find(profile => profile.key === "claude:default")?.refresh?.status).toBe("success");

      usage = { ...usage, limits: usage.limits.map(entry => ({ ...entry, is_active: false })) };
      const inactive = await service.refreshRateLimits();
      expect(inactive.limits.map(limit => limit.limitId)).toEqual([`claude:${second.id}`]);
      expect(inactive.profiles.find(profile => profile.key === "claude:default")?.refresh?.status).toBe("success");
    } finally { service.close(); }
  });

  it.each([null, "", " ", false, {}, "not-a-number"])("does not render an unknown session percent as zero: %j", value => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "multiagent-usage-unknown-percent-")); roots.push(root);
    const service = new UsageService(path.join(root, "usage.db"), {});
    try {
      const { snapshots } = service.claudeRateLimitSnapshotChanges({ limits: [
        { kind: "session", percent: value }, { kind: "weekly_all", percent: 25 },
      ] }, "ultra", 1);
      expect(snapshots[0]).toMatchObject({ primary: null, secondary: { usedPercent: 25 } });
    } finally { service.close(); }
  });
});


it("shares baseline pricing across month, week, year and excludes unknown models", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "usage-price-")); roots.push(root);
  const service = new UsageService(path.join(root,"usage.db"),{});
  try {
    const insert = service.db().prepare("INSERT INTO usage_events(source_key,ts,tool,model,input_tokens,cache_read_tokens,output_tokens,reasoning_output_tokens,total_tokens,raw_kind) VALUES(?,?,'codex',?,1000,9000,80,20,10100,'codex_token_count_v2')");
    const now = new Date(2026,7,15,12).getTime();
    insert.run('a',new Date(2026,7,4,12).getTime()/1000,'gpt-6-astra');
    insert.run('b',new Date(2026,7,4,13).getTime()/1000,'gpt-5.6-luna');
    insert.run('c',new Date(2026,7,4,14).getTime()/1000,'unknown');
    for (const selection of [{mode:'month',year:2026,month:8},{mode:'week',year:2026,week:32},{mode:'year',year:2026}]) {
      const history = service.usageHistory(selection,now);
      expect(history.totals.baselineUsd).toBeCloseTo(0.0245);
      expect(history.totals).toMatchObject({pricedEvents:2,unpricedEvents:1});
      expect(history.buckets.reduce((s,r)=>s+r.baselineUsd,0)).toBeCloseTo(0.0245);
      expect(history.quickBuckets.reduce((s,r)=>s+r.baselineUsd,0)).toBeCloseTo(0.0245);
    }
    insert.run('d',new Date(2026,7,4,15).getTime()/1000,'gpt-6-astra');
    expect(service.usageHistory({mode:'month',year:2026,month:8},now).totals.baselineUsd).toBeCloseTo(0.0485);
  } finally { service.close(); }
});
