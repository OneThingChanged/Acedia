import crypto from "node:crypto";
import fs from "node:fs";
import { promises as fsPromises } from "node:fs";
import http from "node:http";
import path from "node:path";
import { parse as parseToml } from "smol-toml";
import { checkProjectPath, makeWritable, projectManagementPlan } from "./project-managed-files.mjs";
import { AcediaSkills } from './acedia-skills.mjs';
import { MIRACONTROL_API_VERSION } from "./miracontrol-integration.mjs";
import { captureStartupHookProof, verifyNativeStartupHooks } from './startup-hook-proof.mjs';

const HOOK_MARKER = "multiagent";
const CODEX_EVENTS = [
  ["UserPromptSubmit", "working"],
  ["PreToolUse", "tool-start"],
  ["PermissionRequest", "waiting"],
  ["PostToolUse", "tool-end"],
  ["Stop", "done"],
  ["SessionStart", "session-start"],
];
const CLAUDE_EVENTS = [
  ...CODEX_EVENTS,
  ["PostToolUseFailure", "working"],
  ["StopFailure", "blocked"],
];
// Qwen Code (Gemini-CLI fork) supports the same event names + StopFailure and
// a Notification event; config lives in .qwen/settings.json (Claude-shaped).
const QWEN_EVENTS = [
  ...CODEX_EVENTS,
  ["StopFailure", "blocked"],
];
const CODEX_BEGIN = "# >>> multiagent electron hooks >>>";
const CODEX_END = "# <<< multiagent electron hooks <<<";
const CODEX_MCP_BEGIN = "# >>> multiagent browser mcp >>>";
const CODEX_MCP_END = "# <<< multiagent browser mcp <<<";
const BROWSER_MCP_NODE_ARGS = [
  "-e",
  "import(require('node:url').pathToFileURL(process.env.MULTIAGENT_MCP_SCRIPT))",
];
const BROWSER_MCP_ENV_VARS = [
  "MULTIAGENT_AGENT_ID",
  "MULTIAGENT_PORT",
  "MULTIAGENT_TOKEN",
  "MULTIAGENT_MCP_SCRIPT",
  "MULTIAGENT_RUNTIME_FILE",
  "MULTIAGENT_RUNTIME_ID",
];
const MAX_INTEGRATION_BODY_BYTES = 16 * 1024;

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  }).end(JSON.stringify(payload));
}

function bearerToken(request) {
  const match = String(request.headers.authorization || "").match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

function tokensEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

async function readIntegrationJson(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > MAX_INTEGRATION_BODY_BYTES) {
      const error = new Error("request too large");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) || '{}');
  } catch {
    const error = new Error('invalid JSON or UTF-8; send application/json; charset=utf-8 with UTF-8 bytes');
    error.status = 400;
    throw error;
  }
}

function integrationAgentId(pathname, action) {
  const match = pathname.match(
    new RegExp(`^/integration/v1/sessions/([^/]+)/${action}$`)
  );
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[1]).trim();
    return id && id.length <= 256 ? id : null;
  } catch {
    return null;
  }
}

function integrationBrowserRoute(pathname) {
  const match = pathname.match(/^\/integration\/v1\/browser\/([^/]+)(?:\/([^/]+))?$/);
  if (!match) return null;
  try {
    const agentId = decodeURIComponent(match[1]).trim();
    const action = match[2] ? decodeURIComponent(match[2]).trim() : "status";
    return agentId && agentId.length <= 256 && action.length <= 80
      ? { agentId, action }
      : null;
  } catch {
    return null;
  }
}

function actionPayload(result) {
  if (!result || typeof result !== "object") return { ok: result !== false };
  const { httpStatus: _httpStatus, ...payload } = result;
  return payload;
}

function limitedString(value, maxLength) {
  if (value == null) return null;
  let text;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    return null;
  }
  const trimmed = text.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

const HELPER_SCRIPT = `param([string]$Event, [string]$HookEventName)
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$logPath = Join-Path $base "hook.log"
$infoPath = Join-Path $base "hook-info.json"
$ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss.fff"
$sessionId = $null
$transcriptPath = $null
$cwd = $null
$prompt = $null
$toolName = $null
$toolInput = $null
$interactiveQuestion = $null
$assistantMessage = $null
function ConvertTo-CompactText($Value, [int]$MaxLength) {
  if ($null -eq $Value) { return $null }
  try {
    if ($Value -is [string]) { $text = [string]$Value }
    else { $text = $Value | ConvertTo-Json -Compress -Depth 12 }
    if ($text.Length -gt $MaxLength) { return $text.Substring(0, $MaxLength) }
    return $text
  } catch { return $null }
}
try {
  $stdinText = [Console]::In.ReadToEnd()
  if ($stdinText) {
    $payload = $stdinText | ConvertFrom-Json
    if ($payload.session_id) { $sessionId = [string]$payload.session_id }
    if ($payload.transcript_path) { $transcriptPath = [string]$payload.transcript_path }
    if ($payload.cwd) { $cwd = [string]$payload.cwd }
    if ($payload.prompt) { $prompt = [string]$payload.prompt }
    elseif ($payload.message) { $prompt = [string]$payload.message }
    if ($payload.hook_event_name) { $HookEventName = [string]$payload.hook_event_name }
    if ($payload.tool_name) { $toolName = [string]$payload.tool_name }
    if ($payload.tool_input) { $toolInput = ConvertTo-CompactText $payload.tool_input 4000 }
    if ($payload.interactive_question) { $interactiveQuestion = ConvertTo-CompactText $payload.interactive_question 8000 }
    elseif ($toolName -match '(?i)(^|[.:/])(AskUserQuestion|request_user_input)$' -and $payload.tool_input) { $interactiveQuestion = ConvertTo-CompactText $payload.tool_input 8000 }
    if ($payload.last_assistant_message) { $assistantMessage = ConvertTo-CompactText $payload.last_assistant_message 4000 }
    elseif ($payload.assistant_message) { $assistantMessage = ConvertTo-CompactText $payload.assistant_message 4000 }
    elseif ($payload.response) { $assistantMessage = ConvertTo-CompactText $payload.response 4000 }
  }
} catch {}
$effectiveEvent = $Event
if ($toolName -match '(?i)(^|[.:/])(AskUserQuestion|request_user_input)$' -and ($Event -eq "tool-start" -or $HookEventName -eq "PreToolUse")) { $effectiveEvent = "waiting" }
if ($effectiveEvent -ne "waiting") { $interactiveQuestion = $null }
$port = $env:MULTIAGENT_PORT
$token = $env:MULTIAGENT_TOKEN
# A resumed process can retain a dead host's environment. The helper's own
# profile file is authoritative; select its port/token together before sending.
if (Test-Path -LiteralPath $infoPath) {
  try {
    $info = Get-Content -LiteralPath $infoPath -Raw | ConvertFrom-Json
    $runtimePort = 0
    if ([int]::TryParse([string]$info.port, [ref]$runtimePort) -and $runtimePort -gt 0 -and $runtimePort -le 65535 -and -not [string]::IsNullOrWhiteSpace([string]$info.token)) {
      $port = [string]$runtimePort
      $token = [string]$info.token
    }
  } catch {}
}
"$ts | event=$effectiveEvent | hook=$HookEventName | agent=$($env:MULTIAGENT_AGENT_ID) | session=$sessionId | transcript=$transcriptPath | port=$port" | Out-File -FilePath $logPath -Append -Encoding utf8
if (-not $port -or -not $token) { "$ts |   ! no port/token" | Out-File -FilePath $logPath -Append -Encoding utf8; exit 0 }
function Send-MultiAgentHook([string]$targetPort, [string]$targetToken) {
  $bodyMap = @{ id = $env:MULTIAGENT_AGENT_ID; event = $effectiveEvent; token = $targetToken }
  if ($sessionId) { $bodyMap.session_id = $sessionId }
  if ($transcriptPath) { $bodyMap.transcript_path = $transcriptPath }
  if ($cwd) { $bodyMap.cwd = $cwd }
  if ($HookEventName) { $bodyMap.hook_event_name = $HookEventName }
  if ($prompt) {
    if ($prompt.Length -gt 500) { $prompt = $prompt.Substring(0, 500) }
    $bodyMap.prompt = $prompt
  }
  if ($toolName) { $bodyMap.tool_name = $toolName }
  if ($toolInput) { $bodyMap.tool_input = $toolInput }
  if ($interactiveQuestion) { $bodyMap.interactive_question = $interactiveQuestion }
  if ($assistantMessage) { $bodyMap.assistant_message = $assistantMessage }
  $body = $bodyMap | ConvertTo-Json -Compress
  $bodyBytes = [System.Text.Encoding]::UTF8.GetBytes($body)
  $response = Invoke-RestMethod -Method POST -Uri "http://127.0.0.1:$targetPort/event" -Body $bodyBytes -ContentType 'application/json; charset=utf-8' -TimeoutSec 2 -UseBasicParsing
  # The host may answer with hook output for the CLI. It is ASCII-only JSON,
  # so the console code page cannot alter it.
  if ($response -is [System.Management.Automation.PSCustomObject] -and $response.stdout -is [string] -and $response.stdout) { $script:hookStdout = $response.stdout }
}
try {
  Send-MultiAgentHook $port $token
  "$ts |   posted ok port=$port" | Out-File -FilePath $logPath -Append -Encoding utf8
} catch {
  $primaryError = $_
  $recovered = $false
  if (Test-Path $infoPath) {
    try {
      $latest = Get-Content $infoPath -Raw | ConvertFrom-Json
      $latestPort = [string]$latest.port
      $latestToken = [string]$latest.token
      if ($latestPort -and $latestToken -and ($latestPort -ne $port -or $latestToken -ne $token)) {
        Send-MultiAgentHook $latestPort $latestToken
        "$ts |   recovered via hook-info port=$latestPort" | Out-File -FilePath $logPath -Append -Encoding utf8
        $recovered = $true
      }
    } catch { "$ts |   fallback error: $_" | Out-File -FilePath $logPath -Append -Encoding utf8 }
  }
  if (-not $recovered) { "$ts |   error: $primaryError" | Out-File -FilePath $logPath -Append -Encoding utf8 }
}
if ($hookStdout) { [Console]::Out.Write($hookStdout) }
`;

/** Hook stdout that adds text to the model's context for this event. Claude
 * Code and Codex share this schema. Non-ASCII is escaped so that neither the
 * helper's console code page nor a pipe can corrupt it. */
export function hookContextOutput(hookEventName, additionalContext) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } })
    .replace(/[\u007f-￿]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}
const MAX_HOOK_OUTPUT_CHARS = 256 * 1024;

const NODE_HELPER_SCRIPT = `const chunks=[];
for await (const chunk of process.stdin) chunks.push(chunk);
let input={};
try { input=JSON.parse(Buffer.concat(chunks).toString("utf8")||"{}"); } catch {}
let event=process.argv[2]||"";
const hookEventName=process.argv[3]||input.hook_event_name||"";
const toolName=input.tool_name?String(input.tool_name):"";
const compact=(value,max)=>{if(value==null)return "";const text=typeof value==="string"?value:JSON.stringify(value);return text.slice(0,max)};
const toolInput=compact(input.tool_input,4000);
const questionTool=/(^|[.:/])(askuserquestion|ask_user_question|request_user_input)$/i.test(toolName);
if(questionTool&&(event==="tool-start"||hookEventName.toLowerCase()==="pretooluse"))event="waiting";
const payload={id:process.env.MULTIAGENT_AGENT_ID||"",event,token:process.env.MULTIAGENT_TOKEN||""};
if(input.session_id)payload.session_id=String(input.session_id);
if(input.transcript_path)payload.transcript_path=String(input.transcript_path);
if(input.cwd)payload.cwd=String(input.cwd);
const prompt=input.prompt||input.message;
if(prompt)payload.prompt=String(prompt).slice(0,500);
if(hookEventName)payload.hook_event_name=String(hookEventName).slice(0,200);
if(toolName)payload.tool_name=toolName.slice(0,200);
if(toolInput)payload.tool_input=toolInput;
const question=event==="waiting"?(compact(input.interactive_question,8000)||(questionTool?compact(input.tool_input,8000):"")):"";
if(question)payload.interactive_question=question;
const assistant=compact(input.last_assistant_message??input.assistant_message??input.response,4000);
if(assistant)payload.assistant_message=assistant;
const runtimeEndpoint=async()=>{if(typeof ACEDIA_HOOK_LOCAL_PROFILE==="undefined")return null;try{const fs=await import("node:fs/promises"),info=JSON.parse(await fs.readFile(new URL("./hook-info.json",import.meta.url),"utf8"));const port=Number(info.port);return Number.isInteger(port)&&port>0&&port<=65535&&typeof info.token==="string"&&info.token.trim()?{port:String(port),token:info.token}:null}catch{return null}};
const endpoint=await runtimeEndpoint()||{port:process.env.MULTIAGENT_PORT,token:payload.token};
const send=async target=>{const response=await fetch("http://127.0.0.1:"+target.port+"/event",{method:"POST",headers:{"content-type":"application/json; charset=utf-8"},body:JSON.stringify({...payload,token:target.token}),signal:AbortSignal.timeout(2000)});if(!response.ok)throw Error("hook unavailable")};
if(endpoint.port&&endpoint.token){try{await send(endpoint)}catch{const latest=await runtimeEndpoint();if(latest&&(latest.port!==endpoint.port||latest.token!==endpoint.token)){try{await send(latest)}catch{}}}}
`;

function remoteBootstrap(aiToolId) {
  const helperBase64 = Buffer.from(NODE_HELPER_SCRIPT, "utf8").toString("base64");
  const events = aiToolId === "claude" ? CLAUDE_EVENTS : CODEX_EVENTS;
  return `const fs=require("fs"),path=require("path"),os=require("os");
const dir=path.join(os.homedir(),".multiagent"),helper=path.join(dir,"notify.mjs"),root=process.cwd();
fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(helper,Buffer.from(${JSON.stringify(helperBase64)},"base64"));
const command=(event,hookName)=>"node "+JSON.stringify(helper)+" "+event+" "+hookName;
const events=${JSON.stringify(events)};
if(${JSON.stringify(aiToolId)}==="claude"){
 const target=path.join(root,".claude","settings.local.json");let settings={};try{settings=JSON.parse(fs.readFileSync(target,"utf8"))}catch{}
 if(!settings||Array.isArray(settings)||typeof settings!=="object")settings={};if(!settings.hooks||typeof settings.hooks!=="object")settings.hooks={};
 for(const [name,event] of events){const current=Array.isArray(settings.hooks[name])?settings.hooks[name]:[];settings.hooks[name]=[...current.filter(item=>item?.__source!=="multiagent"),{matcher:".*",__source:"multiagent",hooks:[{type:"command",command:command(event,name)}]}]}
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(settings,null,2)+"\\n");
}else if(${JSON.stringify(aiToolId)}==="codex"){
 const target=path.join(root,".codex","config.toml");let body="";try{body=fs.readFileSync(target,"utf8")}catch{}
 body=body.replace(/# >>> multiagent electron hooks >>>[\\s\\S]*?# <<< multiagent electron hooks <<</g,"").trimEnd();
 body=body.split(/(?=^\\[\\[hooks\\.[^\\].]+\\]\\]\\s*$)/gm).filter(block=>!/__source\\s*=\\s*["']multiagent["']/.test(block)).join("").trimEnd();
 const lines=["# >>> multiagent electron hooks >>>"];
 for(const [name,event] of events)lines.push("[[hooks."+name+"]]","matcher = \\\"\\\"","__source = \\\"multiagent\\\"","[[hooks."+name+".hooks]]","type = \\\"command\\\"","command = "+JSON.stringify(command(event,name)),"");
 lines.push("# <<< multiagent electron hooks <<<");fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,body+(body?"\\n\\n":"")+lines.join("\\n")+"\\n");
}`;
}

function commandFor(helperPath, event, hookEventName) {
  return `powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${helperPath}" ${event} ${hookEventName}`;
}

async function atomicWrite(filePath, body) {
  await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fsPromises.writeFile(temp, body, "utf8");
  try {
    await fsPromises.rename(temp, filePath);
  } catch {
    try {
      await fsPromises.writeFile(filePath, body, "utf8");
    } finally {
      await fsPromises.rm(temp).catch(() => {});
    }
  }
}

function parseJsonSettings(existing) {
  let settings;
  try {
    settings = existing.trim() ? JSON.parse(existing) : {};
  } catch {
    throw new Error("Cannot update agent settings: existing settings must be valid JSON.");
  }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Cannot update agent settings: existing settings must be a JSON object.");
  }
  return settings;
}

// Preserve other settings and replace only previously injected hook entries.
function mergeJsonSettingsHooks(existing, helperPath, events) {
  const settings = parseJsonSettings(existing);
  if (!settings.hooks || typeof settings.hooks !== "object" || Array.isArray(settings.hooks)) {
    settings.hooks = {};
  }
  for (const [eventName, event] of events) {
    const current = Array.isArray(settings.hooks[eventName]) ? settings.hooks[eventName] : [];
    settings.hooks[eventName] = [
      ...current.filter((entry) => entry?.__source !== HOOK_MARKER),
      {
        matcher: ".*",
        __source: HOOK_MARKER,
        hooks: [{ type: "command", command: commandFor(helperPath, event, eventName) }],
      },
    ];
  }
  return `${JSON.stringify(settings, null, 2)}\n`;
}

function mergeClaude(existing, helperPath) {
  return mergeJsonSettingsHooks(existing, helperPath, CLAUDE_EVENTS);
}

function mergeMcpJson(existing, command, scriptPath) {
  if (!command || !scriptPath) return existing;
  const settings = parseJsonSettings(existing);
  if (!settings.mcpServers || typeof settings.mcpServers !== "object" || Array.isArray(settings.mcpServers)) {
    settings.mcpServers = {};
  }
  settings.mcpServers["multiagent-browser"] = {
    type: "stdio",
    command,
    // Keep the machine-local install path out of project files. The Electron
    // PTY supplies MULTIAGENT_MCP_SCRIPT to the child process at runtime.
    args: [...BROWSER_MCP_NODE_ARGS],
  };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

function mergeClaudeMcp(existing, command, scriptPath) {
  return mergeMcpJson(existing, command, scriptPath);
}

function mergeQwen(existing, helperPath) {
  const settings = JSON.parse(mergeJsonSettingsHooks(existing, helperPath, QWEN_EVENTS));
  const quote = value => process.platform === 'win32' ? "'" + value.replaceAll("'", "''") + "'"
    : "'" + value.replaceAll("'", "'\\''") + "'";
  for (const [name, event] of QWEN_EVENTS) {
    const entry = settings.hooks[name].find(item => item.__source === HOOK_MARKER);
    // Qwen launches command hooks through a shell already. A second Windows
    // PowerShell invocation failed before notify.ps1 could report the session.
    entry.hooks = [{ type:'command', shell:process.platform === 'win32' ? 'powershell' : 'bash',
      command:`node ${quote(helperPath)} ${event} ${name}` }];
  }
  return JSON.stringify(settings, null, 2) + '\n';
}

function removeManagedCodexBlock(existing) {
  // Codex can move TOML tables while saving config, leaving an end marker
  // above the managed block. Strip marker lines individually; the owned hook
  // tables are removed separately so unrelated user tables remain intact.
  const lines = existing.split(/\r?\n/);
  const retained = [];
  for (let index = 0; index < lines.length; index++) {
    if (lines[index].trim() === CODEX_BEGIN || lines[index].trim() === CODEX_END) {
      if (lines[index + 1]?.trim() === "") index++;
      continue;
    }
    retained.push(lines[index]);
  }
  return retained.join("\n").trimEnd();
}

function removeLegacyManagedCodexEntries(existing) {
  const lines = existing.split(/\r?\n/);
  const retained = [];
  for (let index = 0; index < lines.length;) {
    const hook = lines[index].match(/^\s*\[\[hooks\.([^\].]+)\]\]\s*$/);
    if (!hook) { retained.push(lines[index++]); continue; }
    let end = index + 1;
    while (end < lines.length) {
      const header = lines[end].trim();
      if (header === CODEX_MCP_BEGIN) break;
      if (/^\[/.test(header) && !header.startsWith(`[[hooks.${hook[1]}.`)) break;
      end++;
    }
    const section = lines.slice(index, end);
    if (!section.some(line => /^\s*__source\s*=\s*["']multiagent["']\s*$/.test(line))) {
      retained.push(...section);
    }
    index = end;
  }
  return retained.join("\n").trimEnd();
}

function removeManagedCodexMcpBlock(existing) {
  const start = existing.indexOf(CODEX_MCP_BEGIN);
  const end = existing.indexOf(CODEX_MCP_END);
  if (start < 0 || end < start) return existing;
  // Codex's TOML editor can insert project trust, hook approvals and Windows
  // sandbox settings before our trailing comment. Comments are not ownership
  // boundaries: remove only the managed MCP table and retain other tables.
  const body = existing.slice(start + CODEX_MCP_BEGIN.length, end);
  const retained = body
    .split(/(?=^[ \t]*\[)/m)
    .filter(section => !/^[ \t]*\[mcp_servers\.multiagent_browser(?:\.[^\]]+)?\][ \t]*(?:#.*)?(?:\r?\n|$)/.test(section))
    .join("");
  return `${existing.slice(0, start)}${retained.trim() ? retained : ""}${existing.slice(end + CODEX_MCP_END.length)}`.trimEnd();
}

// Codex's TOML writer can move tables and discard our marker comments.
// Recognize only our exact transport, including already duplicated copies.
function removeOrphanedCodexMcp(existing) {
  const sections = [], starts = [0];
  let quote = "", depth = 0, offset = 0;
  for (const line of existing.match(/[^\n]*\n|[^\n]+$/g) || []) {
    if (!quote && !depth && /^[ \t]*\[\[?[^\r\n]+\]\]?[ \t]*(?:#.*)?\r?\n?$/.test(line)) {
      if (offset) starts.push(offset);
      offset += line.length; continue;
    }
    for (let i = 0; i < line.length; i++) {
      if (quote) {
        if (quote[0] === '"' && line[i] === '\\') { i++; continue; }
        if (line.startsWith(quote, i)) { i += quote.length - 1; quote = ""; }
      } else if (line[i] === '#') break;
      else if (line[i] === '"' || line[i] === "'") {
        quote = line.startsWith(line[i].repeat(3), i) ? line[i].repeat(3) : line[i];
        i += quote.length - 1;
      } else if (line[i] === '[') depth++;
      else if (line[i] === ']') depth--;
    }
    if (quote.length === 1) quote = "";
    offset += line.length;
  }
  starts.push(existing.length);
  for (let i = 0; i < starts.length - 1; i++) {
    const section = existing.slice(starts[i], starts[i + 1]);
    let owned = false;
    if (/^[ \t]*\[mcp_servers\.multiagent_browser\][ \t]*(?:#.*)?\r?\n/.test(section)) {
      try {
        const entry = parseToml(section).mcp_servers?.multiagent_browser;
        owned = entry?.command === 'node' && JSON.stringify(entry.args) === JSON.stringify(BROWSER_MCP_NODE_ARGS);
      } catch { /* Leave unrecognized or malformed user content intact. */ }
    }
    if (!owned) sections.push(section);
  }
  return sections.join('').trimEnd();
}

function validateCodexConfig(value) {
  try { parseToml(value); }
  catch { throw new Error('Codex 설정에 중복 항목 또는 TOML 문법 오류가 있습니다. config.toml을 확인하세요.'); }
  return value;
}

function codexMcpBlockLines() {
  return [
    CODEX_MCP_BEGIN,
    "[mcp_servers.multiagent_browser]",
    'command = "node"',
    `args = [${BROWSER_MCP_NODE_ARGS.map((arg) => JSON.stringify(arg)).join(", ")}]`,
    `env_vars = [${BROWSER_MCP_ENV_VARS.map((name) => JSON.stringify(name)).join(", ")}]`,
    // The config can also be loaded by Codex started outside Acedia, where the
    // MULTIAGENT_* runtime environment does not exist. Acedia enables this
    // complete transport definition for each local Codex launch.
    "enabled = false",
    CODEX_MCP_END,
  ];
}

function mergeCodexMcp(existing, mcpScriptPath = "") {
  const cleaned = removeOrphanedCodexMcp(removeManagedCodexMcpBlock(existing));
  if (!mcpScriptPath) return `${cleaned.trimEnd()}${cleaned.trim() ? "\n" : ""}`;
  return validateCodexConfig(`${cleaned.trimEnd()}${cleaned.trim() ? "\n\n" : ""}${codexMcpBlockLines().join("\n")}\n`);
}

function mergeCodex(existing, helperPath, mcpScriptPath = "") {
  let cleaned = removeLegacyManagedCodexEntries(removeManagedCodexBlock(existing));
  cleaned = removeOrphanedCodexMcp(removeManagedCodexMcpBlock(cleaned));
  const lines = [CODEX_BEGIN];
  for (const [eventName, event] of CODEX_EVENTS) {
    lines.push(
      `[[hooks.${eventName}]]`,
      `matcher = ""`,
      `__source = "${HOOK_MARKER}"`,
      `[[hooks.${eventName}.hooks]]`,
      `type = "command"`,
      `command = ${JSON.stringify(commandFor(helperPath, event, eventName))}`,
      ""
    );
  }
  lines.push(CODEX_END);
  if (mcpScriptPath) {
    lines.push("", ...codexMcpBlockLines());
  }
  return validateCodexConfig(`${cleaned.trimEnd()}${cleaned.trim() ? "\n\n" : ""}${lines.join("\n")}\n`);
}

export class HookService {
  constructor({
    baseDir,
    sendEvent,
    sessionService,
    onHook = null,
    validateAntigravitySession = () => false,
    integrationProvider = null,
    activateAgent = null,
    writeAgentInput = null,
    browserProvider = null,
    workspaceProvider = null,
    mcpScriptPath = "",
    hookOutput = null,
  }) {
    this.hookOutput = hookOutput;
    this.baseDir = baseDir;
    this.helperPath = path.join(baseDir, "notify.ps1");
    this.nodeHelperPath = path.join(baseDir, 'notify.mjs');
    this.infoPath = path.join(baseDir, "hook-info.json");
    this.sendEvent = sendEvent;
    this.sessionService = sessionService;
    this.onHook = onHook;
    this.validateAntigravitySession = validateAntigravitySession;
    this.antigravitySessions = new Map();
    this.integrationProvider = integrationProvider;
    this.activateAgent = activateAgent;
    this.writeAgentInput = writeAgentInput;
    this.browserProvider = browserProvider;
    this.workspaceProvider = workspaceProvider;
    this.mcpScriptPath = mcpScriptPath;
    this.server = null;
    this.port = 0;
    this.token = "";
    this.runtimeId = crypto.randomUUID();
    this.runtimeQueue = Promise.resolve();
    this.mergeQueue = Promise.resolve();
    this.recentEvents = [];
    this.lastRepairSummary = null;
    this.lastMaintenance = null;
    this.skills = new AcediaSkills();
  }

  #queueRuntime(operation) {
    const result = this.runtimeQueue.then(operation);
    this.runtimeQueue = result.catch(() => {});
    return result;
  }

  start() {
    return this.#queueRuntime(() => this.#start());
  }

  async #start() {
    if (this.server?.listening) return { port: this.port, token: this.token };
    this.token = crypto.randomUUID();
    const server = http.createServer((request, response) => this.handleRequest(request, response));
    this.server = server;
    try {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.off("error", reject);
          resolve();
        });
      });
      this.port = server.address().port;
      await this.writeRuntimeFiles();
    } catch (error) {
      await this.#stop();
      throw error;
    }
    return { port: this.port, token: this.token };
  }

  async writeRuntimeFiles() {
    await fsPromises.mkdir(this.baseDir, { recursive: true });
    await atomicWrite(this.helperPath, HELPER_SCRIPT);
    await atomicWrite(this.nodeHelperPath, 'const ACEDIA_HOOK_LOCAL_PROFILE = true;\n' + NODE_HELPER_SCRIPT);
    await atomicWrite(this.infoPath, JSON.stringify({
      port: this.port,
      token: this.token,
      pid: process.pid,
      runtimeId: this.runtimeId,
      integrationApiVersion: MIRACONTROL_API_VERSION,
    }));
  }

  integrationAuthorized(request) {
    return !request.headers.origin && tokensEqual(bearerToken(request), this.token);
  }

  async handleIntegrationRequest(request, response, url) {
    if (request.headers.origin) {
      sendJson(response, 403, { ok: false, error: "browser origin blocked" });
      return;
    }
    if (!this.integrationAuthorized(request)) {
      sendJson(response, 401, { ok: false, error: "unauthorized" });
      return;
    }
    if (request.method === "GET" && url.pathname === "/integration/v1/health") {
      sendJson(response, 200, {
        ok: true,
        apiVersion: MIRACONTROL_API_VERSION,
        pid: process.pid,
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/integration/v1/sessions") {
      const snapshot = await this.integrationProvider?.();
      if (!snapshot || typeof snapshot !== "object") {
        sendJson(response, 503, { ok: false, error: "session state unavailable" });
        return;
      }
      sendJson(response, 200, snapshot);
      return;
    }

    if (url.pathname.startsWith('/integration/v1/workspace/')) {
      const action = request.method === 'GET' && url.pathname === '/integration/v1/workspace/projects' ? 'list'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/list-sessions' ? 'list-sessions'
        : request.method === 'GET' && url.pathname === '/integration/v1/workspace/capabilities' ? 'capabilities'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/board' ? 'board'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/dashboard' ? 'dashboard'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/projects' ? 'create-project'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/sessions' ? 'create-session'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/session-settings' ? 'session-settings'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/session-routing' ? 'session-routing'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/start' ? 'start'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/restart-session' ? 'restart-session'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/session-status' ? 'session-status'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/run' ? 'run'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/run-status' ? 'run-status'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/stop' ? 'stop'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/delete-session' ? 'delete-session'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/organize-sessions' ? 'organize-sessions'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/relocate-sessions' ? 'relocate-sessions'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/send' ? 'send'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/delivery' ? 'delivery' : null;
      const messageAction = request.method === 'POST' && url.pathname === '/integration/v1/workspace/messages/send' ? 'message-send'
        : request.method === 'POST' && url.pathname === '/integration/v1/workspace/messages/receive' ? 'message-receive'
        : request.method === 'POST' && /^\/integration\/v1\/workspace\/messages\/(?:queue-(list|cancel|clear|retry)|inbox-(list|read-batch|ack-batch))$/.test(url.pathname) ? url.pathname.split('/').pop() : action;
      const workspaceAction = request.method === 'POST' && url.pathname === '/integration/v1/workspace/tasks' ? 'task' : messageAction;
      try {
        if (!workspaceAction) throw Object.assign(new Error('not found'), { statusCode: 404 });
        if (!this.workspaceProvider) throw Object.assign(new Error('workspace unavailable'), { statusCode: 503 });
        if (request.method === 'POST' && !String(request.headers['content-type']).startsWith('application/json')) throw Object.assign(new Error('application/json required'), { statusCode: 415 });
        const body = request.method === 'POST' ? await readIntegrationJson(request) : {};
        const result = await this.workspaceProvider({ action: workspaceAction, body, agentId: String(request.headers['x-acedia-agent-id'] || '') });
        sendJson(response, 200, result);
      } catch (error) { sendJson(response, error.statusCode || error.status || 500, { ok: false, error: error.message }); }
      return;
    }

    const browserRoute = integrationBrowserRoute(url.pathname);
    if (browserRoute && (request.method === "GET" || request.method === "POST")) {
      if (!this.browserProvider) {
        sendJson(response, 501, { ok: false, error: "browser integration unavailable" });
        return;
      }
      let body = {};
      if (request.method === "POST") {
        if (!String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
          sendJson(response, 415, { ok: false, error: "application/json required" });
          return;
        }
        try {
          body = await readIntegrationJson(request);
        } catch (error) {
          sendJson(response, Number(error?.status) || 400, { ok: false, error: error.message });
          return;
        }
      }
      const result = await this.browserProvider({
        agentId: browserRoute.agentId,
        action: browserRoute.action,
        body: body && typeof body === "object" ? body : {},
      });
      const status = Number(result?.httpStatus) || (result?.ok === false ? 409 : 200);
      sendJson(response, status, actionPayload(result));
      return;
    }

    const activateId = integrationAgentId(url.pathname, "activate");
    if (request.method === "POST" && activateId) {
      if (!this.activateAgent) {
        sendJson(response, 501, { ok: false, error: "activation unavailable" });
        return;
      }
      const result = await this.activateAgent(activateId);
      const status = Number(result?.httpStatus) || (result?.ok === false || result === false ? 409 : 202);
      sendJson(response, status, actionPayload(result));
      return;
    }

    const inputId = integrationAgentId(url.pathname, "input");
    if (request.method === "POST" && inputId) {
      if (!String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
        sendJson(response, 415, { ok: false, error: "application/json required" });
        return;
      }
      if (!this.writeAgentInput) {
        sendJson(response, 501, { ok: false, error: "input unavailable" });
        return;
      }
      let body;
      try {
        body = await readIntegrationJson(request);
      } catch (error) {
        sendJson(response, Number(error?.status) || 400, { ok: false, error: error.message });
        return;
      }
      const text = typeof body?.text === "string" ? body.text : "";
      const expectedSessionId =
        typeof body?.expectedSessionId === "string"
          ? body.expectedSessionId.trim()
          : "";
      if (
        !text.trim() ||
        text.includes("\0") ||
        Buffer.byteLength(text, "utf8") > 8 * 1024
      ) {
        sendJson(response, 400, { ok: false, error: "invalid input" });
        return;
      }
      const result = await this.writeAgentInput({
        agentId: inputId,
        text,
        submit: body?.submit !== false,
        expectedSessionId,
      });
      const status = Number(result?.httpStatus) || (result?.ok === false || result === false ? 409 : 200);
      sendJson(response, status, actionPayload(result));
      return;
    }

    sendJson(response, 404, { ok: false, error: "not found" });
  }

  handleRequest(request, response) {
    if (request.method === "GET" && request.url === "/health") {
      response.writeHead(200).end("ok");
      return;
    }
    const url = new URL(request.url || "/", "http://127.0.0.1");
    if (url.pathname.startsWith("/integration/v1/")) {
      void this.handleIntegrationRequest(request, response, url).catch((error) => {
        if (!response.headersSent) {
          sendJson(response, 500, { ok: false, error: "integration request failed" });
        } else if (!response.writableEnded) {
          response.end();
        }
        console.warn("[electron] MiraControl integration request failed", error);
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/remote-bootstrap") {
      const tool = url.searchParams.get("tool");
      if (url.searchParams.get("token") !== this.token) {
        response.writeHead(401).end();
      } else if (tool !== "codex" && tool !== "claude") {
        response.writeHead(400).end();
      } else {
        response.writeHead(200, {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-store",
        }).end(remoteBootstrap(tool));
      }
      return;
    }
    if (request.method !== "POST" || request.url !== "/event") {
      response.writeHead(404).end();
      return;
    }
    const chunks = [];
    let bytes = 0;
    request.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes <= 64 * 1024) chunks.push(chunk);
      else request.destroy();
    });
    request.on("end", async () => {
      let payload;
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        response.writeHead(400).end();
        return;
      }
      if (payload?.token !== this.token) {
        response.writeHead(401).end();
        return;
      }
      if (payload.hook_event_name === "AntigravitySession") {
        if (payload.event !== "session-start" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.session_id || "") ||
            !this.validateAntigravitySession(payload)) { response.writeHead(400).end(); return; }
        const key = `${payload.launch_id}:${payload.session_id}`;
        if (this.antigravitySessions.get(payload.id) === key) { response.writeHead(200).end("ok"); return; }
        this.antigravitySessions.set(payload.id, key);
        // This event links identity only; do not index Google transcripts as Codex.
        payload.transcript_path = null;
      }
      const event = {
        id: String(payload.id || ""),
        event: String(payload.event || ""),
        session_id: typeof payload.session_id === "string" ? payload.session_id : null,
        transcript_path: typeof payload.transcript_path === "string" ? payload.transcript_path : null,
        cwd: typeof payload.cwd === "string" ? payload.cwd : null,
        hook_event_name: limitedString(payload.hook_event_name, 200),
        received_at: Date.now(),
        prompt: limitedString(payload.prompt, 500),
        tool_name: limitedString(payload.tool_name, 200),
        tool_input: limitedString(payload.tool_input, 4_000),
        interactive_question: limitedString(payload.interactive_question, 8_000),
        assistant_message: limitedString(payload.assistant_message, 4_000),
      };
      if (event.id && event.event) {
        this.recentEvents.push({
          id: event.id,
          event: event.event,
          hookEventName: event.hook_event_name,
          toolName: event.tool_name,
          receivedAt: event.received_at,
          hasSessionId: Boolean(event.session_id),
        });
        this.recentEvents = this.recentEvents.slice(-50);
        await this.sessionService.noteHook(event).catch(() => {});
        await this.onHook?.(event);
        this.sendEvent("agent:hook-event", event);
        // Optional text for the CLI that ran this hook, such as a message
        // body attached to its prompt. A failure here must not fail the hook.
        let stdout = null;
        try { stdout = await this.hookOutput?.(event); } catch { stdout = null; }
        if (typeof stdout === "string" && stdout && stdout.length <= MAX_HOOK_OUTPUT_CHARS) {
          sendJson(response, 200, { ok: true, stdout });
          return;
        }
      }
      response.writeHead(200).end("ok");
    });
  }

  async health() {
    if (!this.server?.listening || !this.port) return false;
    try {
      const response = await fetch(`http://127.0.0.1:${this.port}/health`, {
        signal: AbortSignal.timeout(700),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  refresh() {
    return this.#queueRuntime(async () => {
      // A slow health response does not mean the owned listener has closed.
      if (this.server?.listening) {
        await this.writeRuntimeFiles();
        return false;
      }
      await this.#stop();
      await this.#start();
      return true;
    });
  }

  async setupProject(folder, aiToolId) {
    const root = path.resolve(String(folder || ""));
    if (!fs.existsSync(root)) throw new Error("프로젝트 폴더를 찾을 수 없습니다.");
    const updates = [];
    if (aiToolId === "claude") {
      updates.push({
        target: path.join(root, ".claude", "settings.local.json"),
        merge: before => mergeClaude(before, this.helperPath),
      });
      if (this.mcpScriptPath) updates.push({
        target: path.join(root, ".mcp.json"),
        merge: before => mergeClaudeMcp(before, "node", this.mcpScriptPath),
      });
    } else if (aiToolId === "codex") {
      updates.push({
        target: path.join(root, ".codex", "config.toml"),
        merge: before => mergeCodex(before, this.helperPath, this.mcpScriptPath),
      });
    } else if (aiToolId === "qwen") {
      updates.push({
        target: path.join(root, ".qwen", "settings.json"),
        merge: before => mergeQwen(before, this.nodeHelperPath),
      });
    }
    return this.#mergeSettings(updates, { root, aiToolId });
  }

  captureStartupHooks(options) {
    return captureStartupHookProof({ ...options, helperPath: this.helperPath, helperScript: HELPER_SCRIPT,
      commands: Object.fromEntries(CODEX_EVENTS.map(([name, event]) => [name, commandFor(this.helperPath, event, name)])) });
  }

  verifyStartupHooks(entry) {
    const proof = entry?.startupHookProof;
    if (!proof || entry.ssh || entry.aiToolId !== 'codex') return null;
    const current = this.captureStartupHooks({ cwd: entry.cwd, home: proof.home, nativeInventory: proof.nativeInventory });
    if (!current || current.fingerprint !== proof.fingerprint || current.cwd !== proof.cwd) return null;
    return proof.nativeInventory ? verifyNativeStartupHooks(entry.startupHookInventory?.(), current) : current;
  }

  async setupCodexHome(home) {
    const requested = String(home || "").trim();
    if (!requested || !path.isAbsolute(requested)) {
      throw new Error("Codex account home is unavailable.");
    }
    if (!this.mcpScriptPath) return false;
    const configChanged = await this.#mergeSettings([{
      target: path.join(path.resolve(requested), "config.toml"),
      merge: before => mergeCodexMcp(before, this.mcpScriptPath),
    }]);
    const installed = await this.skills.install(path.resolve(requested));
    return configChanged || installed.changed;
  }

  async setupClaudeHome(home) {
    if (!this.mcpScriptPath) return false;
    return (await this.skills.install(home)).changed;
  }

  #mergeSettings(updates, project = null) {
    const task = async () => {
      // Validate every input before writing any of this project's settings.
      // Missing files can be created; unreadable files must never be replaced.
      const changes = [];
      const managed = [];
      const writable = [];
      for (const { target, merge } of updates) {
        if (project) await checkProjectPath(project.root, target);
        const before = await fsPromises.readFile(target, "utf8").catch(error => {
          if (error.code === "ENOENT") return "";
          throw error;
        });
        let after;
        try {
          after = merge(before);
        } catch (error) {
          throw new Error(`Cannot update ${target}: ${error.message}`, { cause: error });
        }
        if (before !== after) changes.push({ target, after });
        if (project) {
          const source = `${project.aiToolId}-${path.basename(target)}`;
          managed.push({ tool: project.aiToolId, target, source, content: merge("") });
          // Existing user configurations are shared files. Only a verified
          // Acedia hook/MCP entry authorizes clearing their read-only attribute.
          let owned = false;
          if (project.aiToolId === "codex") {
            owned = before.includes(CODEX_BEGIN) || /^\s*__source\s*=\s*["']multiagent["']\s*$/m.test(before);
          } else if (before.trim()) {
            const settings = parseJsonSettings(before);
            owned = Object.values(settings.hooks || {}).some(entries =>
              Array.isArray(entries) && entries.some(entry => entry?.__source === HOOK_MARKER));
            const server = settings.mcpServers?.["multiagent-browser"];
            owned ||= Array.isArray(server?.args) && server.args.some(arg =>
              typeof arg === "string" && arg.includes("MULTIAGENT_MCP_SCRIPT"));
          }
          if (owned) writable.push(target);
        }
      }
      if (project && managed.length) changes.push(...await projectManagementPlan(project.root, managed));
      for (const target of writable) await makeWritable(target);
      for (const { target, after } of changes) await atomicWrite(target, after);
      return changes.length > 0;
    };
    const result = this.mergeQueue.then(task, task);
    this.mergeQueue = result.catch(() => {});
    return result;
  }

  async repair(entries) {
    const serverRestarted = await this.refresh();
    const summary = {
      activeSessions: entries.length,
      supportedSessions: 0,
      repaired: 0,
      alreadyHealthy: 0,
      skipped: 0,
      restartRequired: 0,
      serverRestarted,
      failures: [],
    };
    for (const entry of entries) {
      if (!entry.cwd && !entry.ssh || !["codex", "claude", "qwen"].includes(entry.aiToolId)) {
        summary.skipped += 1;
        continue;
      }
      summary.supportedSessions += 1;
      if (entry.ssh) {
        // Remote bootstrap runs before the CLI starts. An existing SSH process
        // cannot safely have its login command rewritten in place.
        summary.restartRequired += 1;
        continue;
      }
      try {
        const changed = await this.setupProject(entry.cwd, entry.aiToolId);
        if (changed) {
          summary.repaired += 1;
          summary.restartRequired += 1;
        } else {
          summary.alreadyHealthy += 1;
        }
      } catch (error) {
        summary.failures.push({
          agentId: entry.id,
          name: entry.name || entry.id,
          message: String(error),
        });
      }
    }
    this.lastRepairSummary = { ...summary, checkedAt: Date.now() };
    return summary;
  }

  async maintain(entries) {
    const startedAt = Date.now();
    const result = {
      checkedAt: startedAt,
      serverRestarted: false,
      checkedProjects: 0,
      repairedProjects: 0,
      failures: [],
    };
    try {
      result.serverRestarted = await this.refresh();
      for (const entry of entries) {
        if (
          entry.ssh ||
          !entry.cwd ||
          !["codex", "claude", "qwen"].includes(entry.aiToolId)
        ) {
          continue;
        }
        result.checkedProjects += 1;
        try {
          if (await this.setupProject(entry.cwd, entry.aiToolId)) {
            result.repairedProjects += 1;
          }
        } catch (error) {
          result.failures.push({ id: entry.id, message: String(error) });
        }
      }
    } catch (error) {
      result.failures.push({ id: "hook-server", message: String(error) });
    }
    this.lastMaintenance = result;
    return result;
  }

  async diagnostics() {
    return {
      listening: Boolean(this.server?.listening),
      healthy: await this.health(),
      port: this.port || null,
      helperPresent: fs.existsSync(this.helperPath),
      runtimeInfoPresent: fs.existsSync(this.infoPath),
      recentEvents: [...this.recentEvents],
      lastRepairSummary: this.lastRepairSummary,
      lastMaintenance: this.lastMaintenance,
    };
  }

  stop() {
    return this.#queueRuntime(() => this.#stop());
  }

  async #stop() {
    if (!this.server) return;
    const current = this.server;
    this.server = null;
    await new Promise((resolve) => current.close(() => resolve()));
    this.port = 0;
  }
}

export const hookInternals = {
  mergeClaude,
  mergeClaudeMcp,
  mergeCodexMcp,
  mergeMcpJson,
  mergeCodex,
  mergeQwen,
  removeManagedCodexBlock,
  remoteBootstrap,
};
