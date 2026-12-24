import fs, { promises as fsPromises } from "node:fs";
import path from "node:path";
import os from "node:os";
import { asString, asPositiveInt } from "./value-coercion.mjs";
import { isGitRepository, runGit } from "./git-command.mjs";
import { gitWorkingStatus, gitLetterFromCode, parseNumstat } from "./git-changes.mjs";
import { isInside } from "./workspace-files.mjs";
import { shell } from "electron";
import { spawn } from "node:child_process";

// Git status for the file tree (M/A/U/D/R badges). Repository probing is
// separate so timeout/missing-git errors are not mislabeled as non-repo.
export async function gitStatusForTree(folder) {
  const root = fs.realpathSync(asString(folder));
  if (!(await isGitRepository(root))) {
    return { is_repo: false, entries: [] };
  }
  const stdout = await gitWorkingStatus(root);
  const entries = [];
  const tokens = stdout.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.length < 4 || token[2] !== " ") continue;
    const x = token[0];
    const y = token[1];
    const relative = token.slice(3).replace(/\\/g, "/");
    // Rename/copy entries are followed by the original path as its own token.
    if (x === "R" || x === "C") i += 1;
    let status;
    if (x === "?" || y === "?") status = "U";
    else if (x === "D" || y === "D") status = "D";
    else if (x === "R" || x === "C") status = "R";
    else if (x === "A") status = "A";
    else status = "M";
    entries.push({ relative_path: relative, status });
    if (entries.length >= 2000) break;
  }
  return { is_repo: true, entries };
}

// ---- Source control view: aggregated repo state + stage/commit ----

function assertGitPaths(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 500) {
    throw new Error("경로 목록이 잘못되었습니다.");
  }
  for (const p of paths) {
    if (typeof p !== "string" || !p.trim() || p.length > 4096) {
      throw new Error("경로 목록이 잘못되었습니다.");
    }
  }
  return paths;
}

export async function gitStage(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  await runGit(root, ["add", "--", ...assertGitPaths(paths)], 10000);
  return null;
}

export async function gitUnstage(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  await runGit(root, ["restore", "--staged", "--", ...assertGitPaths(paths)], 10000);
  return null;
}

export async function gitCommit(folder, message, paths) {
  const root = fs.realpathSync(asString(folder));
  const trimmed = asString(message).trim();
  if (!trimmed) throw new Error("커밋 메시지가 비어 있습니다.");
  const args = ["commit", "-m", trimmed];
  // Path-limited commit ("commit this file"): commits only the given paths'
  // current content, leaving any other staged changes untouched.
  if (Array.isArray(paths) && paths.length > 0) {
    args.push("--", ...assertGitPaths(paths));
  }
  await runGit(root, args, 20000);
  return null;
}

// Discard working-tree changes for the given paths (destructive; the renderer
// confirms first). Classified from a fresh porcelain scan:
//   untracked (??)         → move to the OS trash (recoverable)
//   staged-new  (X === A)  → unstage, then trash the file
//   tracked else           → git restore --source=HEAD --staged --worktree
export async function gitDiscard(folder, paths) {
  const root = fs.realpathSync(asString(folder));
  const requested = new Set(assertGitPaths(paths));
  const statusOut = await runGit(root, ["status", "--porcelain", "-z"]);
  const codeByPath = new Map();
  const tokens = statusOut.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.length < 4 || token[2] !== " ") continue;
    const x = token[0];
    const relative = token.slice(3).replace(/\\/g, "/");
    if (x === "R" || x === "C") i += 1;
    codeByPath.set(relative, token.slice(0, 2));
  }

  const toRestore = [];
  const toTrash = [];
  const toUnstageThenTrash = [];
  for (const rel of requested) {
    const code = codeByPath.get(rel);
    if (!code) continue; // no longer changed
    if (code[0] === "?") toTrash.push(rel);
    else if (code[0] === "A") toUnstageThenTrash.push(rel);
    else toRestore.push(rel);
  }

  if (toRestore.length) {
    await runGit(
      root,
      ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...toRestore],
      15000
    );
  }
  if (toUnstageThenTrash.length) {
    await runGit(root, ["restore", "--staged", "--", ...toUnstageThenTrash], 15000);
    toTrash.push(...toUnstageThenTrash);
  }
  for (const rel of toTrash) {
    const joined = path.join(root, rel);
    if (!fs.existsSync(joined)) continue;
    const resolved = fs.realpathSync(joined);
    if (!isInside(root, resolved)) continue;
    await shell.trashItem(resolved).catch(() => {});
  }
  return null;
}

// Local branches (most-recent first) plus the current branch, for the Source
// Control branch switcher.
export async function gitBranches(folder) {
  const root = fs.realpathSync(asString(folder));
  let current = "";
  try {
    current = (await runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  } catch {
    current = "";
  }
  let branches = [];
  try {
    const out = await runGit(root, [
      "for-each-ref",
      "--format=%(refname:short)",
      "--sort=-committerdate",
      "refs/heads",
    ]);
    branches = out.split("\n").map((line) => line.trim()).filter(Boolean);
  } catch {
    branches = [];
  }
  return { current, branches };
}

export async function gitCheckout(folder, branch) {
  const root = fs.realpathSync(asString(folder));
  const name = asString(branch).trim();
  // Names come from the switcher (real refs), but validate defensively.
  if (!name || name.length > 255 || /[\s~^:?*[\\]/.test(name)) {
    throw new Error("잘못된 브랜치 이름입니다.");
  }
  await runGit(root, ["checkout", name], 30000);
  return null;
}

// Launch the user-configured external diff program comparing the file's HEAD
// (and, for staged rows, index) version against the working-tree version. The
// "before" side is materialized to a temp file so the tool has two real paths.
// $LOCAL / $REMOTE in the command are substituted; if neither is present the
// two paths are appended. Spawned detached so a GUI tool never blocks the app.
export async function gitDiffTool(folder, relativePath, staged, command, ref) {
  const root = fs.realpathSync(asString(folder));
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!rel || rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  const cmd = asString(command).trim();
  if (!cmd) {
    throw new Error("설정 → Version Control에서 외부 diff 프로그램을 먼저 지정하세요.");
  }
  const refStr = asString(ref).trim();
  if (refStr && !/^[\w./~^@{}-]{1,255}$/.test(refStr)) {
    throw new Error("잘못된 커밋 참조입니다.");
  }

  const gitPath = rel.split(path.sep).join("/");
  const workingAbs = path.join(root, rel);
  const ext = path.extname(rel);
  const base = path.basename(rel, ext) || "file";
  const tmpDir = path.join(os.tmpdir(), "multiagent-diff");
  await fsPromises.mkdir(tmpDir, { recursive: true });
  const stamp = Date.now();
  const writeTemp = async (label, content) => {
    const safe = String(label).replace(/[^\w.-]/g, "").slice(0, 16) || "ref";
    const target = path.join(tmpDir, `${base}~${safe}~${stamp}${ext}`);
    await fsPromises.writeFile(target, content ?? "");
    return target;
  };

  const workingSide = async () => {
    if (fs.existsSync(workingAbs)) {
      const resolved = fs.realpathSync(workingAbs);
      if (!isInside(root, resolved)) throw new Error("경로가 프로젝트 밖입니다.");
      return resolved;
    }
    return writeTemp("working", "");
  };

  let localPath;
  let remotePath;
  if (refStr) {
    // File History: compare the file at <ref> against the working tree.
    const refContent = await runGit(root, ["show", `${refStr}:${gitPath}`]).catch(() => "");
    localPath = await writeTemp(refStr.slice(0, 12), refContent);
    remotePath = await workingSide();
  } else {
    const headContent = await runGit(root, ["show", `HEAD:${gitPath}`]).catch(() => "");
    localPath = await writeTemp("HEAD", headContent);
    if (staged) {
      const indexContent = await runGit(root, ["show", `:${gitPath}`]).catch(() => "");
      remotePath = await writeTemp("staged", indexContent);
    } else {
      remotePath = await workingSide();
    }
  }

  const quote = (p) =>
    process.platform === "win32" ? `"${p}"` : `'${String(p).replace(/'/g, "'\\''")}'`;
  const hasLocal = /\$\{?LOCAL\}?/.test(cmd);
  const hasRemote = /\$\{?REMOTE\}?/.test(cmd);
  let finalCmd = cmd
    .replace(/\$\{?LOCAL\}?/g, quote(localPath))
    .replace(/\$\{?REMOTE\}?/g, quote(remotePath));
  if (!hasLocal && !hasRemote) {
    finalCmd = `${finalCmd} ${quote(localPath)} ${quote(remotePath)}`;
  }

  const child = spawn(finalCmd, {
    cwd: root,
    shell: true,
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.on("error", () => {});
  child.unref();
  return null;
}

// Commit history for a single file (follows renames), for the row's File
// History submenu. Each commit can then be diffed against the working tree.
export async function gitFileHistory(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!rel || rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  const gitPath = rel.split(path.sep).join("/");
  let out = "";
  try {
    out = await runGit(
      root,
      ["log", "--follow", "-n", "80", "--format=%H%x1f%s%x1f%cr%x1f%an", "--", gitPath],
      10000
    );
  } catch {
    out = "";
  }
  const commits = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const [hash, subject, date, author] = line.split("\x1f");
    if (hash) {
      commits.push({
        hash,
        subject: subject || "",
        date: date || "",
        author: author || "",
      });
    }
  }
  return { commits };
}

// ---- Git History view (main-pane tab): paginated log, per-commit changed
// files with +/- stats, and per-file unified diff parsed for inline render.

const GIT_HASH_RE = /^[0-9a-fA-F]{4,64}$/;

function assertGitHash(value) {
  const hash = asString(value).trim();
  if (!GIT_HASH_RE.test(hash)) throw new Error("잘못된 커밋 해시입니다.");
  return hash;
}

function gitPathArg(relativePath) {
  const rel = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (rel.length > 4096) throw new Error("경로가 잘못되었습니다.");
  return rel ? rel.split(path.sep).join("/") : "";
}

// Parse `git show -p` unified diff into { type, text }[] for the shared diff
// renderer. Bounded so a huge commit can't blow up the renderer; the chat-view
// parser caps at 160 lines for bubbles, but the history viewer wants the full
// file diff, so this uses a larger ceiling.
function gitDiffToLines(text, maxLines = 4000) {
  const rows = String(text ?? "").split(/\r?\n/);
  const lines = [];
  let truncated = false;
  for (const row of rows) {
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    if (
      row.startsWith("@@") ||
      row.startsWith("diff ") ||
      row.startsWith("index ") ||
      row.startsWith("--- ") ||
      row.startsWith("+++ ") ||
      row.startsWith("new file") ||
      row.startsWith("deleted file") ||
      row.startsWith("rename ") ||
      row.startsWith("similarity ")
    ) {
      lines.push({ type: "meta", text: row });
    } else if (row.startsWith("+")) {
      lines.push({ type: "add", text: row.slice(1) });
    } else if (row.startsWith("-")) {
      lines.push({ type: "del", text: row.slice(1) });
    } else {
      lines.push({ type: "context", text: row.startsWith(" ") ? row.slice(1) : row });
    }
  }
  if (truncated) lines.push({ type: "meta", text: "… (diff truncated)" });
  return lines;
}

export async function gitLog(folder, options = {}) {
  const root = fs.realpathSync(asString(folder));
  const skip = Math.max(0, asPositiveInt(options.skip, 0) ?? 0);
  const limit = Math.min(200, Math.max(1, asPositiveInt(options.limit, 50) ?? 50));
  const gitPath = gitPathArg(options.path);
  const search = asString(options.search).trim().slice(0, 200);
  // %x1f = per-field unit separator, %x1e = per-record separator (so multi-line
  // fields could never split a record — subjects are single-line but this keeps
  // parsing robust). Fetch limit+1 to detect whether an older page exists.
  const format =
    "%H%x1f%h%x1f%P%x1f%an%x1f%ad%x1f%cr%x1f%D%x1f%s%x1e";
  const args = [
    "log",
    `--skip=${skip}`,
    "-n",
    String(limit + 1),
    "--date=iso-strict",
    `--pretty=format:${format}`,
  ];
  if (search) args.push("-i", `--grep=${search}`);
  if (gitPath) args.push("--", gitPath);
  let out = "";
  try {
    out = await runGit(root, args, 10000);
  } catch {
    return { commits: [], hasMore: false };
  }
  const records = out.split("\x1e").map((r) => r.replace(/^\r?\n/, "")).filter((r) => r.trim());
  const hasMore = records.length > limit;
  const commits = records.slice(0, limit).map((record) => {
    const [hash, shortHash, parents, author, date, relDate, refs, subject] =
      record.split("\x1f");
    return {
      hash: hash ?? "",
      shortHash: shortHash ?? "",
      parents: (parents ?? "").trim() ? parents.trim().split(/\s+/) : [],
      author: author ?? "",
      date: date ?? "",
      relDate: relDate ?? "",
      refs: (refs ?? "")
        .split(",")
        .map((r) => r.trim())
        .filter(Boolean),
      subject: subject ?? "",
    };
  });
  return { commits, hasMore };
}

export async function gitCommitFiles(folder, hash) {
  const root = fs.realpathSync(asString(folder));
  const h = assertGitHash(hash);
  const metaOut = await runGit(
    root,
    [
      "show",
      "-s",
      "--date=iso-strict",
      "--pretty=format:%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%cr%x1f%B",
      h,
    ],
    10000
  );
  const [full, short, parents, author, email, date, relDate, ...bodyParts] =
    metaOut.split("\x1f");
  // numstat gives additions/deletions; name-status gives the A/M/D/R letter.
  const [numstatOut, nameStatusOut] = await Promise.all([
    runGit(root, ["show", "--numstat", "--format=", h], 10000).catch(() => ""),
    runGit(root, ["show", "--name-status", "--format=", h], 10000).catch(() => ""),
  ]);
  const stats = parseNumstat(numstatOut);
  const files = [];
  for (const line of nameStatusOut.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("\t");
    const code = parts[0]?.[0] ?? "M";
    // Renames/copies carry two paths ("R100\told\tnew"); show the new path.
    const rel = (parts.length >= 3 ? parts[2] : parts[1] ?? "").replace(/\\/g, "/");
    if (!rel) continue;
    const stat = stats.get(rel) ?? { additions: 0, deletions: 0 };
    files.push({
      relative_path: rel,
      status: gitLetterFromCode(code),
      additions: stat.additions,
      deletions: stat.deletions,
    });
    if (files.length >= 2000) break;
  }
  return {
    hash: full ?? h,
    shortHash: short ?? "",
    parents: (parents ?? "").trim() ? parents.trim().split(/\s+/) : [],
    author: author ?? "",
    email: email ?? "",
    date: date ?? "",
    relDate: relDate ?? "",
    message: bodyParts.join("\x1f").trim(),
    files,
  };
}

export async function gitCommitDiff(folder, hash, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const h = assertGitHash(hash);
  const gitPath = gitPathArg(relativePath);
  if (!gitPath) throw new Error("경로가 비어 있습니다.");
  let out = "";
  try {
    out = await runGit(root, ["show", "--format=", "-p", h, "--", gitPath], 10000);
  } catch {
    out = "";
  }
  return { diff: gitDiffToLines(out) };
}

// ---- File tree write operations (context menu). All sandboxed to the
// project root; delete moves to the OS recycle bin instead of erasing.
