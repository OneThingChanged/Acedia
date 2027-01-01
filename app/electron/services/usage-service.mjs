import fs from "node:fs";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import { readUsageBatches } from "./usage-transcript-reader.mjs";
import { readAntigravityQuota } from "./antigravity-usage.mjs";
import { baselineCost, PRICE_BASIS } from "../usage-collector/pricing.mjs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { codexUsageSnapshot } from "./codex-usage.mjs";
import { sessionUsageOwners, sessionUsageSummary } from './usage-session-summary.mjs';

const RATE_LIMIT_TAIL_BYTES = 1024 * 1024;
const RATE_LIMIT_TRANSCRIPT_LIMIT = 32;
const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const CLAUDE_USAGE_MIN_INTERVAL_MS = 60_000;
const CLAUDE_USAGE_TIMEOUT_MS = 10_000;
const FIVE_HOUR_MINUTES = 300;
const SEVEN_DAY_MINUTES = 10_080;
const USAGE_EVENT_PARSER_VERSION = 2;
const USAGE_EVENT_PARSER_VERSION_KEY = "usage_event_parser_version";
const TRANSCRIPT_REFRESH_INTERVAL_MS = 30_000;

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : 0;
}

function optionalNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function timestamp(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000);
}

function codexCumulativeFromSourceKey(sourceKey) {
  const value = String(sourceKey || "").split(":").at(-1);
  const cumulative = Number(value);
  return Number.isSafeInteger(cumulative) && cumulative > 0 ? cumulative : null;
}

function sameFolder(left, right) {
  if (!left || !right) return false;
  const normalize = (value) => String(value).replace(/[\\/]+$/, "").toLowerCase();
  return normalize(left) === normalize(right);
}

function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function normalizedTokenTotals(row = {}) {
  return {
    events: number(row.events),
    baselineUsd: Number(row.baselineUsd) || 0,
    pricedEvents: number(row.pricedEvents),
    unpricedEvents: number(row.unpricedEvents),
    inputTokens: number(row.inputTokens),
    outputTokens: number(row.outputTokens),
    cacheReadTokens: number(row.cacheReadTokens),
    cacheWriteTokens: number(row.cacheWriteTokens),
    reasoningOutputTokens: number(row.reasoningOutputTokens),
    totalTokens: number(row.totalTokens),
  };
}

const TOKEN_TOTAL_FIELDS = [
  "baselineUsd", "pricedEvents", "unpricedEvents",
  "events",
  "inputTokens",
  "outputTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "reasoningOutputTokens",
  "totalTokens",
];

function sumTokenTotals(rows = []) {
  const total = normalizedTokenTotals();
  for (const row of rows) {
    const normalized = normalizedTokenTotals(row);
    for (const field of TOKEN_TOTAL_FIELDS) total[field] += normalized[field];
  }
  return total;
}

function isoWeekStart(year, week) {
  const januaryFourth = new Date(year, 0, 4);
  januaryFourth.setHours(0, 0, 0, 0);
  const weekday = januaryFourth.getDay() || 7;
  const start = new Date(januaryFourth);
  start.setDate(start.getDate() - weekday + 1 + (week - 1) * 7);
  return start;
}

function isoWeekParts(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 4 - (date.getDay() || 7));
  const yearStart = new Date(date.getFullYear(), 0, 1);
  return {
    year: date.getFullYear(),
    week: Math.ceil((((date - yearStart) / 86_400_000) + 1) / 7),
  };
}

function isoWeekNumber(value) {
  return isoWeekParts(value).week;
}

function isoWeeksInYear(year) {
  return isoWeekNumber(new Date(year, 11, 28));
}

function usageHistorySelection(selection, now) {
  const current = new Date(now);
  if (!Number.isFinite(current.getTime())) throw new TypeError("usage history requires a valid date");
  const mode = ["week", "month", "year"].includes(selection?.mode)
    ? selection.mode
    : "month";
  const currentIsoWeek = isoWeekParts(current);
  const latestYear = mode === "week" ? currentIsoWeek.year : current.getFullYear();
  const year = Number.isInteger(Number(selection?.year))
    ? Number(selection.year)
    : latestYear;
  if (year < 2000 || year > latestYear) throw new RangeError("usage history year is out of range");
  const currentWeek = currentIsoWeek.week;
  const month = Number.isInteger(Number(selection?.month))
    ? Number(selection.month)
    : current.getMonth() + 1;
  // The first days of January can still be ISO week 53 of the previous year.
  // Only the implicit default may be clamped to the selected calendar year.
  const lastWeek = isoWeeksInYear(year);
  const week = Number.isInteger(Number(selection?.week))
    ? Number(selection.week)
    : Math.min(currentWeek, lastWeek);
  if (month < 1 || month > 12) throw new RangeError("usage history month is out of range");
  if (week < 1 || week > lastWeek) throw new RangeError("usage history week is out of range");
  if (year === current.getFullYear() && mode === "month" && month > current.getMonth() + 1) {
    throw new RangeError("usage history month is in the future");
  }
  if (year === currentIsoWeek.year && mode === "week" && week > currentWeek) {
    throw new RangeError("usage history week is in the future");
  }
  return { mode, year, month, week };
}

export class UsageService {
  constructor(databasePath, sessionService, options = {}) {
    this.antigravityQuotaFile = options.antigravityQuotaFile ?? null;
    this.antigravityQuotaUpdatedAt = 0;
    this.databasePath = databasePath;
    this.sessionService = sessionService;
    this.catalog = { projects: [], agents: [] };
    this.database = null;
    this.rateLimitRefresh = null;
    this.transcriptRefresh = null;
    this.transcriptUpdatedAt = 0;
    this.transcriptAttemptedAt = 0;
    this.transcriptRefreshFailed = false;
    this.fileIngests = new Map();
    this.closed = false;
    this.activeSessions = options.activeSessions ?? (() => this.catalog.agents.map(agent => ({
      aiToolId: agent.aiToolId, sessionId: agent.lastSessionId,
    })));
    this.accountRefresh = new Map();
    this.codexUsageFetcher = options.codexUsageFetcher ?? null;
    this.dailyRollupSync = false;
    // Claude has no rate-limit snapshot inside its transcript (unlike Codex's
    // token_count.rate_limits), so account limits are read live from the OAuth
    // usage endpoint using the local Claude Code credentials.
    this.claudeCredentialsPath = options.claudeCredentialsPath
      ?? path.join(os.homedir(), ".claude", ".credentials.json");
    // Injectable for tests: () => Promise<{ usage, subscriptionType } | null>.
    this.claudeUsageFetcher = options.claudeUsageFetcher ?? null;
    this.claudeRateLimitRefresh = null;
    this.claudeRateLimitFetchedAt = 0;
  }

  db() {
    if (this.database) return this.database;
    this.database = new DatabaseSync(this.databasePath);
    this.database.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS usage_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source_key TEXT NOT NULL UNIQUE,
        ts INTEGER NOT NULL, project_id TEXT, project_name TEXT, agent_id TEXT,
        agent_name TEXT, session_id TEXT, tool TEXT NOT NULL, model TEXT, cwd TEXT,
        source_path TEXT, source_offset INTEGER, input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0, cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0, reasoning_output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0, raw_kind TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS usage_sources (
        source_path TEXT PRIMARY KEY, tool TEXT NOT NULL, session_id TEXT,
        last_offset INTEGER NOT NULL DEFAULT 0, last_size INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_events_ts ON usage_events(ts);
      CREATE INDEX IF NOT EXISTS idx_usage_events_agent_ts ON usage_events(agent_id, ts);
      CREATE TABLE IF NOT EXISTS usage_rate_limits (
        limit_id TEXT PRIMARY KEY, limit_name TEXT, plan_type TEXT,
        primary_used_percent REAL, primary_window_minutes INTEGER, primary_resets_at INTEGER,
        secondary_used_percent REAL, secondary_window_minutes INTEGER, secondary_resets_at INTEGER,
        has_credits INTEGER NOT NULL DEFAULT 0, unlimited INTEGER NOT NULL DEFAULT 0,
        credit_balance TEXT, source_path TEXT, updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_usage_rate_limits_updated_at
        ON usage_rate_limits(updated_at);
      CREATE TABLE IF NOT EXISTS usage_profile_visibility (
        profile_key TEXT PRIMARY KEY, hidden INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS usage_daily (
        day TEXT PRIMARY KEY,
        events INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        reasoning_output_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS usage_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.ensureUsageSourceStateColumns(this.database);
    const eventColumns = new Set(this.database.prepare('PRAGMA table_info(usage_events)').all().map(column => column.name));
    if (!eventColumns.has('owner_kind')) this.database.exec('ALTER TABLE usage_events ADD COLUMN owner_kind TEXT');
    this.migrateUsageEventParser(this.database);
    return this.database;
  }

  ensureUsageSourceStateColumns(database) {
    const columns = new Set(database.prepare("PRAGMA table_info(usage_sources)").all()
      .map((column) => String(column.name)));
    if (!columns.has("last_cumulative")) {
      database.exec("ALTER TABLE usage_sources ADD COLUMN last_cumulative INTEGER");
    }
    if (!columns.has("cumulative_segment")) {
      database.exec("ALTER TABLE usage_sources ADD COLUMN cumulative_segment INTEGER NOT NULL DEFAULT 0");
    }
    if (!columns.has("model")) database.exec("ALTER TABLE usage_sources ADD COLUMN model TEXT");
    if (!columns.has("cwd")) database.exec("ALTER TABLE usage_sources ADD COLUMN cwd TEXT");
  }

  migrateUsageEventParser(database) {
    const versionRow = database.prepare("SELECT value FROM usage_meta WHERE key=?")
      .get(USAGE_EVENT_PARSER_VERSION_KEY);
    const currentVersion = number(versionRow?.value);
    if (currentVersion >= USAGE_EVENT_PARSER_VERSION) return;

    const rows = database.prepare(`SELECT id,source_path sourcePath,source_key sourceKey,source_offset sourceOffset
      FROM usage_events WHERE tool='codex' ORDER BY source_path,source_offset,id`).all();
    const remove = database.prepare("DELETE FROM usage_events WHERE id=?");
    const updateSource = database.prepare(`UPDATE usage_sources
      SET last_cumulative=?, cumulative_segment=? WHERE source_path=?`);
    const sourceStates = new Map();
    let sourcePath = null;
    let previousCumulative = null;
    let cumulativeSegment = 0;
    let removed = 0;

    database.exec("BEGIN IMMEDIATE");
    try {
      for (const row of rows) {
        const nextSourcePath = typeof row.sourcePath === "string" ? row.sourcePath : null;
        if (nextSourcePath !== sourcePath) {
          if (sourcePath) {
            sourceStates.set(sourcePath, {
              lastCumulative: previousCumulative,
              cumulativeSegment,
            });
          }
          sourcePath = nextSourcePath;
          previousCumulative = null;
          cumulativeSegment = 0;
        }
        const cumulative = codexCumulativeFromSourceKey(row.sourceKey);
        if (cumulative == null) continue;
        if (sourcePath && previousCumulative === cumulative) {
          remove.run(row.id);
          removed += 1;
          continue;
        }
        if (previousCumulative != null && cumulative < previousCumulative) {
          cumulativeSegment += 1;
        }
        previousCumulative = cumulative;
      }
      if (sourcePath) {
        sourceStates.set(sourcePath, {
          lastCumulative: previousCumulative,
          cumulativeSegment,
        });
      }

      // Codex reports cached_input_tokens as a subset of input_tokens and
      // reasoning_output_tokens as a subset of output_tokens. Older versions
      // added both subsets to total_tokens a second time. Convert the stored
      // columns to mutually exclusive categories while preserving the
      // provider-reported input + output total.
      database.exec(`UPDATE usage_events SET
        total_tokens=MAX(input_tokens,0)+MAX(output_tokens,0),
        input_tokens=MAX(input_tokens-MIN(MAX(cache_read_tokens,0),MAX(input_tokens,0)),0),
        output_tokens=MAX(output_tokens-MIN(MAX(reasoning_output_tokens,0),MAX(output_tokens,0)),0),
        cache_read_tokens=MIN(MAX(cache_read_tokens,0),MAX(input_tokens,0)),
        reasoning_output_tokens=MIN(MAX(reasoning_output_tokens,0),MAX(output_tokens,0)),
        raw_kind='codex_token_count_v2'
        WHERE tool='codex' AND raw_kind!='codex_token_count_v2'`);
      for (const [pathKey, state] of sourceStates) {
        updateSource.run(state.lastCumulative, state.cumulativeSegment, pathKey);
      }
      database.exec("DELETE FROM usage_daily");
      database.prepare("DELETE FROM usage_meta WHERE key=?").run("daily_rollup_event_id");
      database.prepare(`INSERT INTO usage_meta(key,value) VALUES(?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
        .run(USAGE_EVENT_PARSER_VERSION_KEY, String(USAGE_EVENT_PARSER_VERSION));
      database.exec("COMMIT");
      if (rows.length > 0) {
        console.info(`[electron] corrected ${rows.length - removed} Codex usage events; removed ${removed} repeats`);
      }
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  ensureDailyRollup() {
    if (this.dailyRollupSync) return;
    this.dailyRollupSync = true;
    const db = this.db();
    try {
      const marker = db.prepare("SELECT value FROM usage_meta WHERE key='daily_rollup_event_id'").get();
      const maximum = Number(db.prepare("SELECT COALESCE(MAX(id),0) id FROM usage_events").get()?.id) || 0;
      let previous = Number(marker?.value);
      if (!Number.isFinite(previous) || previous < 0 || previous > maximum) {
        previous = 0;
        db.exec("DELETE FROM usage_daily");
      }
      if (previous < maximum) {
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(`INSERT INTO usage_daily (
            day,events,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,
            reasoning_output_tokens,total_tokens
          ) SELECT
            strftime('%Y-%m-%d', ts, 'unixepoch', 'localtime'), COUNT(*),
            COALESCE(SUM(input_tokens),0), COALESCE(SUM(output_tokens),0),
            COALESCE(SUM(cache_read_tokens),0), COALESCE(SUM(cache_write_tokens),0),
            COALESCE(SUM(reasoning_output_tokens),0), COALESCE(SUM(total_tokens),0)
          FROM usage_events WHERE id > ? GROUP BY 1
          ON CONFLICT(day) DO UPDATE SET
            events=events+excluded.events,
            input_tokens=input_tokens+excluded.input_tokens,
            output_tokens=output_tokens+excluded.output_tokens,
            cache_read_tokens=cache_read_tokens+excluded.cache_read_tokens,
            cache_write_tokens=cache_write_tokens+excluded.cache_write_tokens,
            reasoning_output_tokens=reasoning_output_tokens+excluded.reasoning_output_tokens,
            total_tokens=total_tokens+excluded.total_tokens`).run(previous);
          db.prepare(`INSERT INTO usage_meta(key,value) VALUES('daily_rollup_event_id',?)
            ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(String(maximum));
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      } else if (!marker) {
        db.prepare("INSERT OR REPLACE INTO usage_meta(key,value) VALUES('daily_rollup_event_id',?)")
          .run(String(maximum));
      }
    } finally {
      this.dailyRollupSync = false;
    }
  }

  syncCatalog(projects, agents) {
    this.catalog = {
      projects: Array.isArray(projects) ? projects : [],
      agents: Array.isArray(agents) ? agents : [],
    };
    this.usageOwners = sessionUsageOwners(this.catalog.agents);
  }

  ownerFor(entry, tool) {
    const agents = this.catalog.agents.filter((agent) => agent.aiToolId === tool);
    const hookAgent = entry.agentId && (!entry.ownerSessionId || entry.ownerSessionId === entry.sessionId)
      && agents.find(candidate => candidate.id === entry.agentId);
    this.usageOwners ??= sessionUsageOwners(this.catalog.agents);
    const agent = hookAgent || this.usageOwners.get(JSON.stringify([tool, entry.sessionId]));
    const folderProjects = this.catalog.projects.filter(candidate => sameFolder(candidate.folder, entry.cwd));
    const project = agent
      ? this.catalog.projects.find((candidate) => candidate.id === agent.projectId)
      : folderProjects.length === 1 ? folderProjects[0] : null;
    return {
      agent: agent ?? {
        id: `${tool}:${entry.sessionId || entry.path}`,
        name: entry.sessionId || "Unknown session",
        folder: entry.cwd || "",
        aiToolId: tool,
      },
      project,
      ownerKind: hookAgent ? 'hook' : agent ? 'session' : 'unknown',
    };
  }

  eventFromItem(item, context, sourceOffset) {
    if (context.tool === "claude") {
      const usage = item?.message?.usage;
      if (!usage) return null;
      const input = number(usage.input_tokens);
      const output = number(usage.output_tokens);
      const cacheWrite = number(usage.cache_creation_input_tokens);
      const cacheRead = number(usage.cache_read_input_tokens);
      const total = input + output + cacheWrite + cacheRead;
      if (total <= 0) return null;
      const sessionId = item.sessionId || context.sessionId;
      const requestKey = item.requestId || item.message?.id || item.uuid || sourceOffset;
      return {
        sourceKey: `claude:${sessionId || "unknown"}:${requestKey}`,
        ts: timestamp(item.timestamp), sessionId, model: item.message?.model || null,
        cwd: item.cwd || context.cwd, input, output, cacheRead, cacheWrite,
        reasoning: 0, total, rawKind: "claude_message_usage",
      };
    }
    const payload = item?.payload;
    if (item?.type !== "event_msg" || payload?.type !== "token_count") return null;
    const usage = payload.info?.last_token_usage;
    if (!usage) return null;
    const rawInput = Math.max(0, number(usage.input_tokens));
    const rawOutput = Math.max(0, number(usage.output_tokens));
    const cacheRead = Math.min(rawInput, Math.max(0, number(usage.cached_input_tokens)));
    const reasoning = Math.min(rawOutput, Math.max(0, number(usage.reasoning_output_tokens)));
    const input = rawInput - cacheRead;
    const output = rawOutput - reasoning;
    const reported = number(usage.total_tokens);
    const total = reported > 0 ? reported : rawInput + rawOutput;
    if (total <= 0) return null;
    const ts = timestamp(item.timestamp);
    const cumulative = number(payload.info?.total_token_usage?.total_tokens);
    let sourceKey;
    if (cumulative > 0) {
      if (context.codexLastCumulative === cumulative) return null;
      if (context.codexLastCumulative != null && cumulative < context.codexLastCumulative) {
        context.codexCumulativeSegment += 1;
      }
      context.codexLastCumulative = cumulative;
      sourceKey = `codex:${context.sessionId || "unknown"}:${context.codexCumulativeSegment}:${cumulative}`;
    } else {
      sourceKey = `codex:${context.sessionId || "unknown"}:${ts}:${sourceOffset}`;
    }
    return {
      sourceKey,
      ts, sessionId: context.sessionId, model: context.model, cwd: context.cwd,
      input, output, cacheRead, cacheWrite: 0, reasoning, total,
      rawKind: "codex_token_count_v2",
    };
  }

  updateContext(item, context) {
    if (context.tool !== "codex") return;
    if (item?.type === "session_meta") {
      const nextSessionId = item.payload?.id || context.sessionId;
      if (nextSessionId && context.sessionId && nextSessionId !== context.sessionId) {
        context.codexCumulativeSegment += 1;
        context.codexLastCumulative = null;
      }
      context.sessionId = nextSessionId;
      context.cwd = item.payload?.cwd || context.cwd;
      context.model = item.payload?.model || context.model;
    } else if (item?.type === "turn_context") {
      context.model = item.payload?.model || context.model;
      context.cwd = item.payload?.cwd || context.cwd;
    }
  }

  rateLimitSnapshot(item, sourcePath = null) {
    const payload = item?.payload;
    const rateLimits = payload?.type === "token_count" ? payload.rate_limits : null;
    const limitId = typeof rateLimits?.limit_id === "string"
      ? rateLimits.limit_id.trim()
      : "";
    if (!limitId) return null;
    // Only surface the canonical Codex account limit; skip per-model weekly
    // ceilings (e.g. "GPT-5.3-Codex-Spark" reported as codex_<model>) as noise.
    if (limitId !== "codex" && limitId.toLowerCase().startsWith("codex")) return null;
    const window = (value) => value && typeof value === "object" ? {
      usedPercent: optionalNumber(value.used_percent),
      windowMinutes: optionalNumber(value.window_minutes),
      resetsAt: optionalNumber(value.resets_at),
    } : { usedPercent: null, windowMinutes: null, resetsAt: null };
    const primary = window(rateLimits.primary);
    const secondary = window(rateLimits.secondary);
    if (primary.usedPercent === null && secondary.usedPercent === null) return null;
    return {
      limitId,
      limitName: typeof rateLimits.limit_name === "string" && rateLimits.limit_name.trim()
        ? rateLimits.limit_name.trim()
        : null,
      planType: typeof rateLimits.plan_type === "string" && rateLimits.plan_type.trim()
        ? rateLimits.plan_type.trim()
        : null,
      primary,
      secondary,
      hasCredits: Boolean(rateLimits.credits?.has_credits),
      unlimited: Boolean(rateLimits.credits?.unlimited),
      creditBalance: rateLimits.credits?.balance == null
        ? null
        : String(rateLimits.credits.balance),
      sourcePath,
      updatedAt: timestamp(item.timestamp),
    };
  }

  writeRateLimitSnapshot(snapshot) {
    this.db().prepare(`INSERT INTO usage_rate_limits (
      limit_id,limit_name,plan_type,
      primary_used_percent,primary_window_minutes,primary_resets_at,
      secondary_used_percent,secondary_window_minutes,secondary_resets_at,
      has_credits,unlimited,credit_balance,source_path,updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(limit_id) DO UPDATE SET
      limit_name=excluded.limit_name,plan_type=excluded.plan_type,
      primary_used_percent=excluded.primary_used_percent,
      primary_window_minutes=excluded.primary_window_minutes,
      primary_resets_at=excluded.primary_resets_at,
      secondary_used_percent=excluded.secondary_used_percent,
      secondary_window_minutes=excluded.secondary_window_minutes,
      secondary_resets_at=excluded.secondary_resets_at,
      has_credits=excluded.has_credits,unlimited=excluded.unlimited,
      credit_balance=excluded.credit_balance,source_path=excluded.source_path,
      updated_at=excluded.updated_at
    WHERE excluded.updated_at >= usage_rate_limits.updated_at`).run(
      snapshot.limitId, snapshot.limitName, snapshot.planType,
      snapshot.primary?.usedPercent ?? null, snapshot.primary?.windowMinutes ?? null,
      snapshot.primary?.resetsAt ?? null,
      snapshot.secondary?.usedPercent ?? null, snapshot.secondary?.windowMinutes ?? null,
      snapshot.secondary?.resetsAt ?? null,
      snapshot.hasCredits ? 1 : 0, snapshot.unlimited ? 1 : 0,
      snapshot.creditBalance, snapshot.sourcePath, snapshot.updatedAt
    );
  }

  captureRateLimits(item, sourcePath = null) {
    const snapshot = this.rateLimitSnapshot(item, sourcePath);
    if (!snapshot) return false;
    const account = this.codexAccountForPath?.(sourcePath);
    if (snapshot.limitId === "codex" && account) {
      snapshot.limitId = `codex:${account.id}`;
      snapshot.limitName = `Codex · ${account.label}`;
    }
    this.writeRateLimitSnapshot(snapshot);
    return true;
  }

  ingestFile(entry, tool) {
    if (this.closed) return Promise.resolve(0);
    // Completion hooks, explicit imports and Dashboard refreshes share offsets.
    const key = process.platform === "win32" ? entry.path.toLowerCase() : entry.path;
    if (this.fileIngests.has(key)) return this.fileIngests.get(key);
    const operation = this.ingestFileNow(entry, tool).finally(() => this.fileIngests.delete(key));
    this.fileIngests.set(key, operation);
    return operation;
  }

  async ingestFileNow(entry, tool) {
    const stat = await fs.promises.stat(entry.path);
    if (this.closed || !stat.isFile()) return 0;
    const db = this.db();
    const source = db.prepare(`SELECT session_id sessionId,last_offset lastOffset,
      last_cumulative lastCumulative,cumulative_segment cumulativeSegment,model,cwd
      FROM usage_sources WHERE source_path=?`).get(entry.path);
    let start = Number(source?.lastOffset) || 0;
    let codexLastCumulative = source?.lastCumulative == null
      ? null
      : number(source.lastCumulative);
    let codexCumulativeSegment = Math.max(0, number(source?.cumulativeSegment));
    if (start > stat.size) {
      start = 0;
      codexLastCumulative = null;
      codexCumulativeSegment += 1;
    }
    if (start === stat.size) return 0;
    if (source?.sessionId && entry.sessionId && source.sessionId !== entry.sessionId) {
      codexLastCumulative = null;
      codexCumulativeSegment += 1;
    }
    const context = {
      tool,
      sessionId: entry.sessionId || source?.sessionId,
      cwd: (start > 0 && source?.cwd) || entry.cwd,
      model: start > 0 ? source?.model ?? null : null,
      codexLastCumulative,
      codexCumulativeSegment,
    };
    const insert = db.prepare(`INSERT OR IGNORE INTO usage_events (
      source_key,ts,project_id,project_name,agent_id,agent_name,session_id,tool,model,cwd,
      source_path,source_offset,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,
      reasoning_output_tokens,total_tokens,raw_kind,owner_kind
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const checkpoint = db.prepare(`INSERT INTO usage_sources(source_path,tool,session_id,last_offset,last_size,updated_at,
      last_cumulative,cumulative_segment,model,cwd)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source_path) DO UPDATE SET tool=excluded.tool,
      session_id=excluded.session_id,last_offset=excluded.last_offset,last_size=excluded.last_size,
      updated_at=excluded.updated_at,last_cumulative=excluded.last_cumulative,
      cumulative_segment=excluded.cumulative_segment,model=excluded.model,cwd=excluded.cwd`);
    let inserted = 0;
    for await (const batch of readUsageBatches(entry.path, start, stat.size, () => this.closed)) {
      if (this.closed) break;
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const { text, offset } of batch.records) {
          let item;
          try { item = JSON.parse(text); } catch { continue; }
          this.updateContext(item, context);
          this.captureRateLimits(item, entry.path);
          const event = this.eventFromItem(item, context, offset);
          if (!event) continue;
          const { agent, project, ownerKind } = this.ownerFor({ ...entry, sessionId: event.sessionId }, tool);
          const result = insert.run(
            event.sourceKey, event.ts, project?.id ?? null, project?.name ?? null,
            agent.id, agent.name, event.sessionId ?? null, tool, event.model ?? null,
            event.cwd ?? agent.folder ?? null, entry.path, offset, event.input, event.output,
            event.cacheRead, event.cacheWrite, event.reasoning, event.total, event.rawKind, ownerKind
          );
          inserted += Number(result.changes);
        }
        checkpoint.run(
          entry.path, tool, context.sessionId ?? null, batch.endOffset, stat.size, Date.now(),
          context.codexLastCumulative, context.codexCumulativeSegment, context.model, context.cwd ?? null
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      // Do not monopolize Electron's event loop while importing old history.
      // Transactions must be committed before yielding to other readers/hooks.
      await yieldToEventLoop();
    }
    return inserted;
  }

  ingestAll() {
    return this.refreshTranscriptUsage(true);
  }

  async collectTranscriptUsage() {
    const summary = { files: 0, events: 0, errors: [] };
    const candidates = [];
    for (const tool of ["codex", "claude"]) {
      if (this.closed) return summary;
      const entries = await this.sessionService.scan(tool, true);
      for (const entry of entries) candidates.push({ entry, tool });
    }
    const sessionKey = (tool, id) => `${tool}:${String(id || "").toLowerCase()}`;
    const active = new Set(this.activeSessions().filter(session => session.sessionId)
      .map(session => sessionKey(session.aiToolId, session.sessionId)));
    candidates.sort((a, b) =>
      Number(active.has(sessionKey(b.tool, b.entry.sessionId))) - Number(active.has(sessionKey(a.tool, a.entry.sessionId))) ||
      Number(b.entry.mtimeMs || 0) - Number(a.entry.mtimeMs || 0));
    for (const { entry, tool } of candidates) {
      if (this.closed) break;
      try {
        summary.events += await this.ingestFile(entry, tool);
        summary.files += 1;
      } catch (error) {
        summary.errors.push(`${entry.path}: ${String(error)}`);
      }
    }
    return summary;
  }

  refreshTranscriptUsage(force = false) {
    if (this.transcriptRefresh) return this.transcriptRefresh;
    if (this.closed) return Promise.resolve({ files: 0, events: 0, errors: [] });
    if (!force && this.transcriptAttemptedAt > 0 &&
      Date.now() - this.transcriptAttemptedAt < TRANSCRIPT_REFRESH_INTERVAL_MS) {
      return Promise.resolve();
    }
    this.transcriptRefreshFailed = false;
    this.transcriptRefresh = this.collectTranscriptUsage().then((summary) => {
      this.transcriptRefreshFailed = summary.errors.length > 0;
      if (!this.closed && !this.transcriptRefreshFailed) this.transcriptUpdatedAt = Date.now();
      return summary;
    }).catch((error) => {
      this.transcriptRefreshFailed = true;
      throw error;
    }).finally(() => {
      this.transcriptAttemptedAt = Date.now();
      this.transcriptRefresh = null;
    });
    return this.transcriptRefresh;
  }

  async browserSummary(refresh = false, historySelection = null, access = {}) {
    // Never put transcript discovery or a multi-GB backlog on the HTTP response
    // path. The client polls the stored aggregates while collection continues.
    void this.refreshTranscriptUsage(refresh).catch((error) => {
      console.warn("[electron] usage transcript refresh failed", error?.message || error);
    });
    if (refresh) {
      void this.refreshRateLimits().catch((error) => {
        console.warn("[electron] usage limit refresh failed", error?.message || error);
      });
    }
    return {
      ...this.rateLimitSummary(access),
      refreshPending: Boolean(this.rateLimitRefresh || this.codexUsageAccounts?.refreshing),
      tokensUpdatedAt: this.transcriptUpdatedAt,
      tokensRefreshPending: Boolean(this.transcriptRefresh),
      tokensRefreshFailed: this.transcriptRefreshFailed,
      tokens: this.dashboardSummary(),
      ...this.usageOverview(),
      history: this.usageHistory(historySelection),
    };
  }

  readLatestRateLimit(entry) {
    let fd;
    try {
      const stat = fs.statSync(entry.path);
      const start = Math.max(0, stat.size - RATE_LIMIT_TAIL_BYTES);
      const buffer = Buffer.alloc(stat.size - start);
      fd = fs.openSync(entry.path, "r");
      fs.readSync(fd, buffer, 0, buffer.length, start);
      let text = buffer.toString("utf8");
      if (start > 0) {
        const firstNewline = text.indexOf("\n");
        text = firstNewline >= 0 ? text.slice(firstNewline + 1) : "";
      }
      const lines = text.split(/\r?\n/);
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const line = lines[index].trim();
        if (!line || !line.includes('"rate_limits"')) continue;
        let item;
        try { item = JSON.parse(line); } catch { continue; }
        if (this.captureRateLimits(item, entry.path)) return true;
      }
    } catch {
      // A session may rotate while the latest usage snapshot is being read.
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch {}
      }
    }
    return false;
  }

  async refreshCodexRateLimits() {
    const entries = await this.sessionService.scan("codex");
    const activeSessionIds = new Set(
      this.catalog.agents
        .filter((agent) => agent.aiToolId === "codex" && agent.lastSessionId)
        .map((agent) => String(agent.lastSessionId).toLowerCase())
    );
    const prioritized = [...entries].sort((left, right) => {
      const leftActive = activeSessionIds.has(String(left.sessionId || "").toLowerCase());
      const rightActive = activeSessionIds.has(String(right.sessionId || "").toLowerCase());
      if (leftActive !== rightActive) return leftActive ? -1 : 1;
      return Number(right.mtimeMs || 0) - Number(left.mtimeMs || 0);
    });
    const selected = prioritized.slice(0, RATE_LIMIT_TRANSCRIPT_LIMIT);
    const accountKey = entry => this.codexAccountForPath?.(entry.path)?.id || "default";
    const covered = new Set(selected.map(accountKey));
    for (const entry of prioritized.slice(RATE_LIMIT_TRANSCRIPT_LIMIT)) {
      const key = accountKey(entry);
      if (covered.has(key)) continue;
      covered.add(key); selected.push(entry);
    }
    // A busy account must not occupy every scan slot and starve other accounts.
    for (const entry of selected) {
      this.readLatestRateLimit(entry);
    }
  }

  readClaudeCredentials(credentialsPath = this.claudeCredentialsPath) {
    try {
      const oauth = JSON.parse(fs.readFileSync(credentialsPath, "utf8"))?.claudeAiOauth;
      if (!oauth?.accessToken) return null;
      // Expired access tokens return 401; skip and keep the last known snapshot.
      if (Number.isFinite(oauth.expiresAt) && oauth.expiresAt <= Date.now()) return null;
      return { token: String(oauth.accessToken), subscriptionType: oauth.subscriptionType ?? null };
    } catch {
      return null;
    }
  }

  async fetchClaudeUsage(account) {
    if (this.claudeUsageFetcher) return this.claudeUsageFetcher(account);
    const creds = this.readClaudeCredentials(account?.credentialsPath);
    if (!creds) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLAUDE_USAGE_TIMEOUT_MS);
    try {
      const response = await fetch(CLAUDE_USAGE_URL, {
        headers: {
          Authorization: `Bearer ${creds.token}`,
          "anthropic-beta": "oauth-2025-04-20",
          "anthropic-version": "2023-06-01",
        },
        signal: controller.signal,
      });
      if (!response.ok) return { status: response.status === 401 ? "login_required" : "failed" };
      return { usage: await response.json(), subscriptionType: creds.subscriptionType };
    } catch {
      return { status: controller.signal.aborted ? "timeout" : "failed" };
    } finally {
      clearTimeout(timer);
    }
  }

  claudeRateLimitSnapshotChanges(usage, subscriptionType, updatedAt) {
    const snapshots = [], inactiveLimitIds = new Set();
    if (!usage || typeof usage !== "object") return { snapshots, inactiveLimitIds };
    const resets = (value) => {
      const parsed = value ? Math.floor(Date.parse(value) / 1000) : NaN;
      return Number.isFinite(parsed) ? parsed : null;
    };
    const window = (source, windowMinutes) => {
      const percent = source?.utilization ?? source?.percent;
      if (source?.is_active === false || percent == null
        || !["number", "string"].includes(typeof percent)
        || (typeof percent === "string" && !percent.trim())) return null;
      const usedPercent = optionalNumber(percent);
      if (usedPercent === null) return null;
      return { usedPercent, windowMinutes, resetsAt: resets(source?.resets_at) };
    };
    // The current limits[] response is authoritative, including an absent
    // session limit for verified Ultra accounts. Do not restore a removed
    // five-hour ceiling from legacy compatibility fields or infer it from a plan.
    const entries = Array.isArray(usage.limits) ? usage.limits : [];
    const accountEntries = entries.filter(entry => ["session", "weekly_all"].includes(entry?.kind) && !entry.scope?.model);
    const session = accountEntries.length ? accountEntries.find(entry => entry.kind === "session") : usage.five_hour;
    const weekly = accountEntries.length ? accountEntries.find(entry => entry.kind === "weekly_all") : usage.seven_day;
    const accountWindow = (source, legacy, windowMinutes) => {
      const result = window(source, windowMinutes);
      // Transitional responses can omit a reset on the structured entry while
      // still supplying it on the matching legacy window.
      if (result && result.resetsAt === null) result.resetsAt = resets(legacy?.resets_at);
      return result;
    };
    const primary = accountWindow(session, usage.five_hour, FIVE_HOUR_MINUTES);
    const secondary = accountWindow(weekly, usage.seven_day, SEVEN_DAY_MINUTES);
    if (primary || secondary) {
      snapshots.push({
        limitId: "claude",
        limitName: "Claude",
        planType: subscriptionType || null,
        primary,
        secondary,
        hasCredits: Boolean(usage.extra_usage?.is_enabled || usage.spend?.enabled),
        unlimited: false,
        creditBalance: usage.spend?.balance == null ? null : String(usage.spend.balance),
        sourcePath: CLAUDE_USAGE_URL,
        updatedAt,
      });
    } else if (session?.is_active === false || weekly?.is_active === false) {
      inactiveLimitIds.add("claude");
    }
    // Model-scoped weekly ceilings (e.g. Opus/Fable) surface as their own rows,
    // mirroring how Codex shows an extra row per model limit.
    for (const entry of entries) {
      const displayName = typeof entry?.scope?.model?.display_name === "string"
        ? entry.scope.model.display_name.trim()
        : "";
      if (!displayName) continue;
      const limitId = `claude:${entry.kind || entry.group || "scoped"}:${displayName.toLowerCase()}`;
      if (entry.is_active === false) {
        inactiveLimitIds.add(limitId);
        continue;
      }
      const windowMinutes = entry.group === "weekly"
        ? SEVEN_DAY_MINUTES
        : entry.group === "session" ? FIVE_HOUR_MINUTES : null;
      const primary = window(entry, windowMinutes);
      if (!primary) continue;
      snapshots.push({
        limitId,
        limitName: `Claude ${displayName}`,
        planType: subscriptionType || null,
        primary,
        secondary: null,
        hasCredits: false,
        unlimited: false,
        creditBalance: null,
        sourcePath: CLAUDE_USAGE_URL,
        updatedAt,
      });
    }
    return { snapshots, inactiveLimitIds };
  }

  async refreshClaudeRateLimits(force = false) {
    if (this.claudeRateLimitRefresh) return this.claudeRateLimitRefresh;
    if (!force && Date.now() - this.claudeRateLimitFetchedAt < CLAUDE_USAGE_MIN_INTERVAL_MS) {
      return false;
    }
    this.claudeRateLimitRefresh = (async () => {
      const accounts = this.claudeAccounts?.() ?? [{ id: "default" }];
      let updated = false;
      await this.refreshAccounts("claude", accounts, async account => {
        const result = await this.fetchClaudeUsage(account);
        if (!result?.usage) return result?.status || "login_required";
        const updatedAt = Math.floor(Date.now() / 1000);
        const { snapshots, inactiveLimitIds } = this.claudeRateLimitSnapshotChanges(result.usage, result.subscriptionType, updatedAt);
        if (!snapshots.length && !inactiveLimitIds.size) return "unavailable";

        const accountLimitId = id => account.id === "default" ? id : `claude:${account.id}${id.slice("claude".length)}`;
        const database = this.db();
        database.exec("SAVEPOINT claude_quota");
        try {
          if (inactiveLimitIds.size) {
            const remove = database.prepare("DELETE FROM usage_rate_limits WHERE limit_id=? AND updated_at<=?");
            for (const id of inactiveLimitIds) remove.run(accountLimitId(id), updatedAt);
          }
          for (const snapshot of snapshots) {
            this.writeRateLimitSnapshot({
              ...snapshot,
              limitId: accountLimitId(snapshot.limitId),
              limitName: account.id === "default" ? snapshot.limitName : `${snapshot.limitName} · ${account.label}`,
            });
          }
          database.exec("RELEASE claude_quota");
        } catch (error) {
          database.exec("ROLLBACK TO claude_quota; RELEASE claude_quota");
          throw error;
        }
        updated = true;
        return "success";
      });
      if (updated) this.claudeRateLimitFetchedAt = Date.now();
      return updated;
    })().finally(() => { this.claudeRateLimitRefresh = null; });
    return this.claudeRateLimitRefresh;
  }

  async refreshAccounts(provider, accounts, fetchAccount) {
    // Bound simultaneous helpers/requests, but a failed account never blocks the rest.
    let index = 0;
    await Promise.all(Array.from({ length: Math.min(2, accounts.length) }, async () => {
      while (index < accounts.length) {
        const account = accounts[index++];
        let status;
        try { status = await fetchAccount(account); } catch { status = "failed"; }
        this.accountRefresh.set(`${provider}:${account.id}`, { status, checkedAt: Date.now() });
      }
    }));
  }

  async refreshLiveCodexRateLimits() {
    if (!this.codexUsageFetcher) return;
    await this.refreshAccounts("codex", this.codexUsageAccounts?.localAccounts() ?? this.codexAccounts?.() ?? [{ id: "default" }], async account => {
      const result = await this.codexUsageFetcher(account);
      if (result?.status !== "success") return result?.status || "failed";
      const snapshot = codexUsageSnapshot(result.data, account);
      if (!snapshot) return "unavailable";
      this.writeRateLimitSnapshot(snapshot);
      return "success";
    });
  }

  async refreshRateLimits() {
    if (this.rateLimitRefresh) return this.rateLimitRefresh;
    this.rateLimitRefresh = (async () => {
      this.codexUsageAccounts?.refresh();
      await Promise.allSettled([
        // Cached transcripts remain a fallback even when the live request fails.
        this.refreshCodexRateLimits().catch(() => {}).then(() => this.refreshLiveCodexRateLimits()),
        this.refreshClaudeRateLimits(true),
      ]);
      return this.rateLimitSummary();
    })().finally(() => {
      this.rateLimitRefresh = null;
    });
    return this.rateLimitRefresh;
  }

  syncAntigravityQuota() {
    if (!this.antigravityQuotaFile) return;
    const result = readAntigravityQuota(this.antigravityQuotaFile);
    if (!result) {
      if (this.accountRefresh.has("agy:default")) this.accountRefresh.set("agy:default", { status: "unavailable", checkedAt: Date.now() });
      return;
    }
    this.accountRefresh.set("agy:default", { status: result.status, checkedAt: result.updatedAt });
    if (result.updatedAt === this.antigravityQuotaUpdatedAt) return;
    const db = this.db();
    db.exec("SAVEPOINT agy_quota");
    try {
      db.prepare("DELETE FROM usage_rate_limits WHERE limit_id LIKE 'agy:%'").run();
      for (const snapshot of result.snapshots) this.writeRateLimitSnapshot(snapshot);
      db.exec("RELEASE agy_quota");
      this.antigravityQuotaUpdatedAt = result.updatedAt;
    } catch (error) { db.exec("ROLLBACK TO agy_quota; RELEASE agy_quota"); throw error; }
  }

  usageProfile(limitId, codexRegistry = this.codexUsageAccounts?.snapshot(this.catalog.agents).accounts) {
    if (limitId === "agy" || limitId.startsWith("agy:")) return {
      key: "agy:default", provider: "agy", id: "default", label: "Antigravity", registered: true,
      current: true, archived: false, refresh: this.accountRefresh.get("agy:default"),
    };
    const match = /^(codex|claude)(?::([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))?(?::|$)/.exec(limitId);
    if (!match) return null;
    if (match[1] === "codex" && limitId !== "codex" && !match[2]) return null;
    const provider = match[1], id = match[2] || "default";
    const registry = provider === "codex" && codexRegistry ? codexRegistry : this.accountProfiles?.(provider);
    const account = registry?.find(account => account.id === id || account.aliases?.includes(`${provider}:${id}`));
    const accountId = account?.id ?? id;
    return {
      key: `${provider}:${accountId}`, provider, id: accountId,
      label: account?.label || (id === "default" ? provider === "codex" ? "Codex" : "Claude" : id),
      // Recognize the exact legacy path-shaped label as a reversible display
      // hint only, never as proof of duplicate credentials.
      archived: /^(?:[a-z]:[\\/]|\\\\).+\s+\(Company 이전\)$/i.test(account?.label || ""),
      registered: id === "default" || !registry || !!account,
      current: account?.current ?? (id === "default" || this.catalog.agents.some(agent => !agent.sshHostId && agent.aiToolId === provider && (agent[`${provider}AccountId`] || "default") === id)),
      refresh: account?.refresh ?? this.accountRefresh.get(`${provider}:${id}`),
      ...(account?.source ? { source: account.source, aliases: account.aliases || [], routing: account.routing } : {}),
    };
  }

  setProfileVisibility(profileKey, hidden, access = {}) {
    if (typeof profileKey !== "string" || !/^(codex|claude|agy):(default|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.test(profileKey) || typeof hidden !== "boolean") throw new TypeError("Invalid usage profile visibility");
    const [provider, accountId] = profileKey.split(":");
    if (provider === "agy" && accountId !== "default") throw new TypeError("Unknown usage profile");
    const profile = this.usageProfile(accountId === "default" ? provider : profileKey);
    const stored = this.db().prepare("SELECT source_path FROM usage_rate_limits WHERE limit_id=?").get(accountId === "default" ? provider : profileKey);
    if (access.canManageAccounts === false && (profile?.source === "pool" || stored?.source_path === "codex:account-pool")) {
      throw Object.assign(new Error("Account management permission required"), { status: 403 });
    }
    const known = accountId === "default" || (profile?.registered && (profile.source || this.accountProfiles?.(provider)?.some(account => account.id === accountId)))
      || this.db().prepare("SELECT limit_id FROM usage_rate_limits").all().some(row => this.usageProfile(row.limit_id)?.key === profileKey);
    if (!known) throw new TypeError("Unknown usage profile");
    this.db().prepare("INSERT INTO usage_profile_visibility(profile_key,hidden) VALUES(?,?) ON CONFLICT(profile_key) DO UPDATE SET hidden=excluded.hidden").run(profile?.key ?? profileKey, Number(hidden));
    return this.rateLimitSummary(access);
  }

  rateLimitSummary({ canManageAccounts = true } = {}) {
    this.syncAntigravityQuota();
    const codex = this.codexUsageAccounts?.snapshot(this.catalog.agents);
    // Keep the last pool quota for removed profiles, without rewriting SQLite
    // on every status-bar poll. Live pool data remains the authoritative source.
    this.codexPoolSnapshots ??= new Map();
    for (const snapshot of codex?.snapshots ?? []) {
      const signature = JSON.stringify(snapshot);
      if (this.codexPoolSnapshots.get(snapshot.limitId) === signature) continue;
      this.writeRateLimitSnapshot(snapshot);
      this.codexPoolSnapshots.set(snapshot.limitId, signature);
    }
    const visibility = new Map(this.db().prepare("SELECT profile_key, hidden FROM usage_profile_visibility").all().map(row => [row.profile_key, !!row.hidden]));
    const profileFor = (limitId, row = null) => {
      const profile = this.usageProfile(limitId, codex?.accounts);
      if (!profile) return null;
      if (!profile.registered && row?.source_path === "codex:account-pool") {
        profile.source = "pool";
        profile.label = row.limit_name?.replace(/^Codex · /, "") || profile.label;
      }
      const aliases = (profile.aliases || []).filter(key => visibility.has(key));
      if (!visibility.has(profile.key) && aliases.length) {
        const inherited = aliases.every(key => visibility.get(key));
        this.db().prepare("INSERT INTO usage_profile_visibility(profile_key,hidden) VALUES(?,?) ON CONFLICT(profile_key) DO NOTHING").run(profile.key, Number(inherited));
        visibility.set(profile.key, inherited);
      }
      const hidden = visibility.get(profile.key);
      return { ...profile, hidden: hidden === true, visible: hidden !== undefined ? !hidden : profile.registered && !profile.archived };
    };
    const freshAfter = Math.floor(Date.now() / 1000) - 30 * 24 * 60 * 60;
    const rows = this.db().prepare(`SELECT * FROM usage_rate_limits
      WHERE updated_at >= ? AND limit_id NOT LIKE 'codex\\_%' ESCAPE '\\'
      ORDER BY
      CASE limit_id WHEN 'codex' THEN 0 WHEN 'claude' THEN 1 WHEN 'agy:gemini' THEN 2 ELSE 3 END,
      updated_at DESC`).all(freshAfter);
    const rateWindow = (row, prefix) => row[`${prefix}_used_percent`] == null ? null : ({
      usedPercent: Number(row[`${prefix}_used_percent`]),
      windowMinutes: row[`${prefix}_window_minutes`] == null
        ? null
        : Number(row[`${prefix}_window_minutes`]),
      resetsAt: row[`${prefix}_resets_at`] == null
        ? null
        : Number(row[`${prefix}_resets_at`]),
    });
    const limits = rows.map((row) => ({
      limitId: row.limit_id,
      limitName: row.limit_name ?? null,
      planType: row.plan_type ?? null,
      primary: rateWindow(row, "primary"),
      secondary: rateWindow(row, "secondary"),
      credits: {
        hasCredits: Boolean(row.has_credits),
        unlimited: Boolean(row.unlimited),
        balance: row.credit_balance ?? null,
      },
      updatedAt: Number(row.updated_at) * 1000,
      profile: profileFor(row.limit_id, row),
    })).filter(limit => limit.profile?.source !== "pool" || !limit.profile.registered);
    // Aliased local snapshots may belong to an older login. Never transfer
    // those percentages to a registered pool account, even if they are newer.
    for (const snapshot of codex?.snapshots ?? []) limits.push({
      limitId: snapshot.limitId, limitName: snapshot.limitName, planType: snapshot.planType,
      primary: snapshot.primary, secondary: snapshot.secondary,
      credits: { hasCredits: snapshot.hasCredits, unlimited: snapshot.unlimited, balance: snapshot.creditBalance },
      updatedAt: snapshot.updatedAt * 1000, profile: profileFor(snapshot.limitId),
    });
    // Inventory is independent of snapshots: registering an account must not
    // require starting a paid model request just to appear in the UI.
    const profiles = new Map(limits.filter(limit => limit.profile).map(limit => [limit.profile.key, limit.profile]));
    for (const provider of ["codex", "claude"]) for (const account of (provider === "codex" ? codex?.accounts : null) ?? this.accountProfiles?.(provider) ?? []) {
      const profile = profileFor(account.id === "default" ? provider : `${provider}:${account.id}`);
      if (profile) profiles.set(profile.key, profile);
    }
    for (const provider of ["codex", "claude", "agy"]) {
      if (!this.accountRefresh.has(`${provider}:default`)) continue;
      const profile = profileFor(provider);
      profiles.set(profile.key, profile);
    }
    const visibleLimits = canManageAccounts ? limits : limits.filter(limit => limit.profile?.source !== "pool");
    return {
      updatedAt: visibleLimits.reduce((latest, limit) => Math.max(latest, limit.updatedAt), 0),
      limits: visibleLimits,
      profiles: [...profiles.values()].filter(profile => canManageAccounts || profile.source !== "pool"),
      refreshing: codex?.refreshing ?? false,
    };
  }

  async getRateLimits(refresh = false) {
    return refresh ? this.refreshRateLimits() : this.rateLimitSummary();
  }

  async ingestHook(agentId, transcriptPath, sessionId = null, cwd = null) {
    if (!transcriptPath || !fs.existsSync(transcriptPath)) return 0;
    const agent = this.catalog.agents.find((candidate) => candidate.id === agentId);
    const tool = agent?.aiToolId;
    if (tool !== "codex" && tool !== "claude") return 0;
    const ownerSessionId = sessionId || agent.lastSessionId || null;
    const inserted = await this.ingestFile(
      { path: transcriptPath, agentId, ownerSessionId, sessionId: ownerSessionId, cwd: cwd || agent.folder },
      tool
    );
    // A background scan may have indexed this file before the first hook arrived.
    // Persist the confirmed link without re-counting or moving trusted ownership.
    if (ownerSessionId) {
      const project = this.catalog.projects.find(candidate => candidate.id === agent.projectId);
      this.db().prepare(`UPDATE usage_events SET agent_id=?,agent_name=?,project_id=?,project_name=?,owner_kind='hook'
        WHERE tool=? AND session_id=? AND source_path=? AND (owner_kind IS NULL OR owner_kind='unknown')`)
        .run(agent.id, agent.name, project?.id ?? null, project?.name ?? null, tool, ownerSessionId, transcriptPath);
    }
    return inserted;
  }

  dashboardSummary() {
    return this.tokenTotals();
  }

  async browserSessionUsage(refresh = false, selection = {}) {
    // Reuse the bounded collector; never scan transcript files on the response path.
    void this.refreshTranscriptUsage(refresh).catch(() => {});
    this.sessionUsageCache ??= new Map();
    return { ...sessionUsageSummary(this.db(), this.catalog, selection, {
      cache: this.sessionUsageCache,
      activeIds: (this.activeSessions?.() || []).map(session => session.id).filter(Boolean),
    }), tokensUpdatedAt: this.transcriptUpdatedAt, tokensRefreshPending: Boolean(this.transcriptRefresh),
      tokensRefreshFailed: this.transcriptRefreshFailed };
  }

  poolTranscriptUsage(periods) {
    if (!Array.isArray(periods) || periods.length === 0) return null;
    const query = this.db().prepare(`SELECT COUNT(*) events,
      COALESCE(SUM(input_tokens + cache_read_tokens), 0) inputTokens,
      COALESCE(SUM(output_tokens + reasoning_output_tokens), 0) outputTokens,
      COALESCE(SUM(cache_read_tokens), 0) cachedTokens
      FROM usage_events WHERE tool='codex' AND raw_kind='codex_token_count_v2'
      AND agent_id=? AND ts>=? AND ts<?`);
    const result = { events: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
    for (const period of periods) {
      if (typeof period?.agentId !== 'string' || !Number.isFinite(period.startedAt)) continue;
      const start = Math.ceil(period.startedAt / 1000);
      const end = period.endedAt == null ? Math.floor(Date.now() / 1000) + 1 : Math.ceil(period.endedAt / 1000);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start) continue;
      const row = query.get(period.agentId, start, end);
      for (const key of Object.keys(result)) result[key] += Number(row[key]) || 0;
    }
    return result.events > 0 ? result : null;
  }

  costBuckets(startAt = null, endAt = null, bucket = "day") {
    const clauses = [], params = [];
    if (startAt != null) { clauses.push("ts >= ?"); params.push(startAt / 1000); }
    if (endAt != null) { clauses.push("ts < ?"); params.push(endAt / 1000); }
    const revision = this.db().prepare('SELECT total_changes() n').get().n;
    if (this.costRevision !== revision) { this.costRevision = revision; this.costCache = new Map(); }
    const cacheKey = JSON.stringify([startAt,endAt,bucket]);
    if (this.costCache.has(cacheKey)) return this.costCache.get(cacheKey);
    const rows = this.db().prepare(`SELECT strftime('${bucket === "month" ? "%Y-%m" : "%Y-%m-%d"}',ts,'unixepoch','localtime') bucketKey,
      tool,model,raw_kind,COUNT(*) events,SUM(input_tokens) input,SUM(cache_read_tokens) cacheRead,
      SUM(output_tokens) output,SUM(reasoning_output_tokens) reasoning
      FROM usage_events ${clauses.length ? 'WHERE '+clauses.join(' AND ') : ''} GROUP BY bucketKey,tool,model,raw_kind`).all(...params);
    const result = new Map();
    for (const row of rows) {
      const value = row.raw_kind === 'codex_token_count_v2' ? baselineCost({...row,provider:row.tool}) : null;
      const totals = result.get(row.bucketKey) || { baselineUsd:0, pricedEvents:0, unpricedEvents:0 };
      if (value == null) totals.unpricedEvents += row.events;
      else { totals.baselineUsd += value; totals.pricedEvents += row.events; }
      result.set(row.bucketKey,totals);
    }
    if (this.costCache.size >= 16) this.costCache.clear();
    this.costCache.set(cacheKey,result);
    return result;
  }

  tokenTotals(startAt = null, endAt = null) {
    this.ensureDailyRollup();
    const clauses = [];
    const params = [];
    if (startAt != null && Number.isFinite(Number(startAt))) {
      clauses.push("day >= ?");
      params.push(localDateKey(new Date(Number(startAt))));
    }
    if (endAt != null && Number.isFinite(Number(endAt))) {
      clauses.push("day < ?");
      params.push(localDateKey(new Date(Number(endAt))));
    }
    const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
    const totals = this.db().prepare(`SELECT COALESCE(SUM(events),0) events, COALESCE(SUM(input_tokens),0) inputTokens,
      COALESCE(SUM(output_tokens),0) outputTokens, COALESCE(SUM(cache_read_tokens),0) cacheReadTokens,
      COALESCE(SUM(cache_write_tokens),0) cacheWriteTokens,
      COALESCE(SUM(reasoning_output_tokens),0) reasoningOutputTokens,
      COALESCE(SUM(total_tokens),0) totalTokens FROM usage_daily${where}`).get(...params);
    const costs = [...this.costBuckets(startAt,endAt).values()];
    return normalizedTokenTotals({ ...totals, ...Object.fromEntries(["baselineUsd","pricedEvents","unpricedEvents"].map(field=>[field,costs.reduce((sum,row)=>sum+row[field],0)])) });
  }

  tokenBuckets(startAt, endAt, bucket = "day") {
    this.ensureDailyRollup();
    const bucketExpression = bucket === "month" ? "substr(day,1,7)" : "day";
    const rows = this.db().prepare(`SELECT
      ${bucketExpression} bucketKey,
      COALESCE(SUM(events),0) events,
      COALESCE(SUM(input_tokens),0) inputTokens,
      COALESCE(SUM(output_tokens),0) outputTokens,
      COALESCE(SUM(cache_read_tokens),0) cacheReadTokens,
      COALESCE(SUM(cache_write_tokens),0) cacheWriteTokens,
      COALESCE(SUM(reasoning_output_tokens),0) reasoningOutputTokens,
      COALESCE(SUM(total_tokens),0) totalTokens
      FROM usage_daily WHERE day >= ? AND day < ?
      GROUP BY bucketKey ORDER BY bucketKey`).all(
      localDateKey(new Date(Number(startAt))),
      localDateKey(new Date(Number(endAt))),
    );
    const costs = this.costBuckets(startAt,endAt,bucket);
    return new Map(rows.map((row) => [String(row.bucketKey), normalizedTokenTotals({...row,...costs.get(String(row.bucketKey))})]));
  }

  usageHistory(selection = null, now = Date.now()) {
    const current = new Date(now);
    const selected = usageHistorySelection(selection, current.getTime());
    const currentYear = current.getFullYear();
    const currentMonth = current.getMonth() + 1;
    const currentIsoWeek = isoWeekParts(current);
    const currentWeek = currentIsoWeek.week;

    const rangeFor = (period) => {
      if (period.mode === "year") {
        return {
          start: new Date(period.year, 0, 1),
          end: new Date(period.year + 1, 0, 1),
        };
      }
      if (period.mode === "week") {
        const start = isoWeekStart(period.year, period.week);
        const end = new Date(start);
        end.setDate(end.getDate() + 7);
        return { start, end };
      }
      return {
        start: new Date(period.year, period.month - 1, 1),
        end: new Date(period.year, period.month, 1),
      };
    };
    const adjacent = (period, direction) => {
      const result = { ...period };
      if (result.mode === "year") result.year += direction;
      if (result.mode === "month") {
        result.month += direction;
        if (result.month < 1) { result.month = 12; result.year -= 1; }
        if (result.month > 12) { result.month = 1; result.year += 1; }
      }
      if (result.mode === "week") {
        result.week += direction;
        if (result.week < 1) {
          result.year -= 1;
          result.week = isoWeeksInYear(result.year);
        } else if (result.week > isoWeeksInYear(result.year)) {
          result.year += 1;
          result.week = 1;
        }
      }
      return result;
    };
    const selectedRange = rangeFor(selected);
    const previous = adjacent(selected, -1);
    const previousRange = rangeFor(previous);
    const totals = this.tokenTotals(selectedRange.start.getTime(), selectedRange.end.getTime());
    const previousTotals = this.tokenTotals(previousRange.start.getTime(), previousRange.end.getTime());
    const buckets = [];

    if (selected.mode === "year") {
      const totalsByMonth = this.tokenBuckets(selectedRange.start.getTime(), selectedRange.end.getTime(), "month");
      for (let month = 1; month <= 12; month += 1) {
        const key = `${selected.year}-${String(month).padStart(2, "0")}`;
        buckets.push({ key, label: `${month}월`, ...normalizedTokenTotals(totalsByMonth.get(key)) });
      }
    } else {
      const totalsByDate = this.tokenBuckets(selectedRange.start.getTime(), selectedRange.end.getTime());
      for (let date = new Date(selectedRange.start); date < selectedRange.end; date.setDate(date.getDate() + 1)) {
        const key = localDateKey(date);
        buckets.push({ key, label: selected.mode === "week"
          ? `${date.getMonth() + 1}/${date.getDate()}`
          : `${date.getDate()}일`, ...normalizedTokenTotals(totalsByDate.get(key)) });
      }
    }

    const yearStart = new Date(selected.year, 0, 1);
    const yearEnd = new Date(selected.year + 1, 0, 1);
    const monthlyTotals = this.tokenBuckets(yearStart.getTime(), yearEnd.getTime(), "month");
    const quickBuckets = [];
    if (selected.mode === "week") {
      const firstWeekStart = isoWeekStart(selected.year, 1);
      const lastWeekEnd = isoWeekStart(selected.year, isoWeeksInYear(selected.year));
      lastWeekEnd.setDate(lastWeekEnd.getDate() + 7);
      const dailyTotals = this.tokenBuckets(firstWeekStart.getTime(), lastWeekEnd.getTime());
      for (let week = 1; week <= isoWeeksInYear(selected.year); week += 1) {
        const start = isoWeekStart(selected.year, week);
        const rows = [];
        for (let offset = 0; offset < 7; offset += 1) {
          const date = new Date(start);
          date.setDate(date.getDate() + offset);
          rows.push(dailyTotals.get(localDateKey(date)));
        }
        quickBuckets.push({ value: week, label: `${week}주`, ...sumTokenTotals(rows) });
      }
    } else {
      for (let month = 1; month <= 12; month += 1) {
        const key = `${selected.year}-${String(month).padStart(2, "0")}`;
        quickBuckets.push({ value: month, label: `${month}월`, ...normalizedTokenTotals(monthlyTotals.get(key)) });
      }
    }

    this.ensureDailyRollup();
    const earliestDay = this.db().prepare("SELECT MIN(day) earliest FROM usage_daily").get()?.earliest;
    const earliestYear = typeof earliestDay === "string"
      ? Number(earliestDay.slice(0, 4)) || currentYear
      : currentYear;
    const latestSelectionYear = selected.mode === "week" ? currentIsoWeek.year : currentYear;
    const endDisplay = new Date(selectedRange.end);
    endDisplay.setDate(endDisplay.getDate() - 1);
    const todayEnd = new Date(current);
    todayEnd.setHours(23, 59, 59, 999);
    const displayedEnd = endDisplay > todayEnd ? current : endDisplay;

    return {
      pricing: PRICE_BASIS,
      selection: selected,
      current: { year: currentYear, month: currentMonth, week: currentWeek, weekYear: currentIsoWeek.year },
      availableYears: Array.from(
        { length: Math.max(1, latestSelectionYear - Math.max(2000, earliestYear) + 1) },
        (_, index) => latestSelectionYear - index,
      ),
      range: {
        startAt: selectedRange.start.getTime(),
        endAt: selectedRange.end.getTime(),
        startDate: localDateKey(selectedRange.start),
        endDate: localDateKey(displayedEnd),
      },
      totals,
      previous: { selection: previous, totals: previousTotals },
      buckets,
      quickBuckets,
    };
  }

  usageOverview(now = Date.now()) {
    const current = new Date(now);
    if (!Number.isFinite(current.getTime())) throw new TypeError("usage overview requires a valid date");

    const dayStart = new Date(current);
    dayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(dayStart);
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const monthStart = new Date(dayStart.getFullYear(), dayStart.getMonth(), 1);
    const tomorrow = new Date(dayStart);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const timelineStart = new Date(dayStart);
    timelineStart.setDate(timelineStart.getDate() - 29);

    this.ensureDailyRollup();
    const rows = this.db().prepare(`SELECT day date, events,
      input_tokens inputTokens, output_tokens outputTokens,
      cache_read_tokens cacheReadTokens, cache_write_tokens cacheWriteTokens,
      reasoning_output_tokens reasoningOutputTokens, total_tokens totalTokens
      FROM usage_daily WHERE day >= ? AND day < ? ORDER BY day`).all(
      localDateKey(timelineStart),
      localDateKey(tomorrow),
    );
    const totalsByDate = new Map(rows.map((row) => [String(row.date), normalizedTokenTotals(row)]));
    const timeline = [];
    for (let offset = 0; offset < 30; offset += 1) {
      const date = new Date(timelineStart);
      date.setDate(date.getDate() + offset);
      const key = localDateKey(date);
      timeline.push({ date: key, ...normalizedTokenTotals(totalsByDate.get(key)) });
    }

    return {
      periods: {
        day: this.tokenTotals(dayStart.getTime(), tomorrow.getTime()),
        week: this.tokenTotals(weekStart.getTime(), tomorrow.getTime()),
        month: this.tokenTotals(monthStart.getTime(), tomorrow.getTime()),
      },
      timeline,
    };
  }

  close() {
    this.closed = true;
    this.database?.close();
    this.database = null;
  }
}
