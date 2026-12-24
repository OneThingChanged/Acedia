import path from "node:path";
import fs, { promises as fsPromises } from "node:fs";
import { asString } from "./value-coercion.mjs";
import { shell } from "electron";

const MAX_DOC_FILES = 500;
const MAX_DOC_BYTES = 2 * 1024 * 1024;

const DOC_EXTENSIONS = new Set([".md", ".markdown", ".html", ".htm"]);

const SKIPPED_DOC_DIRS = new Set([
  ".build-tools",
  ".claude",
  ".codex",
  ".git",
  ".qwen",
  ".gemini",
  ".tmp",
  "node_modules",
  "target",
  "dist",
  "build",
  ".next",
  ".cache",
]);
const SKIPPED_TREE_DIRS = new Set([
  ...SKIPPED_DOC_DIRS,
  ".venv",
  "__pycache__",
  "out",
]);
const MAX_TREE_ENTRIES_PER_DIR = 2000;

export function resolveExistingPath(folder, rawPath) {
  const cleaned = asString(rawPath)
    .trim()
    .replace(/^[`"'<]+|[`"'>]+$/g, "");
  if (!cleaned) throw new Error("경로가 비어 있습니다.");
  const candidates = path.isAbsolute(cleaned)
    ? [cleaned]
    : [path.resolve(folder || process.cwd(), cleaned)];
  const match = candidates.find((candidate) => fs.existsSync(candidate));
  if (!match) throw new Error(`경로를 찾을 수 없습니다: ${cleaned}`);
  return fs.realpathSync(match);
}

export function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function collectDocs(root, dir, output) {
  if (output.length >= MAX_DOC_FILES) return;
  const entries = await fsPromises.readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (output.length >= MAX_DOC_FILES) return;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DOC_DIRS.has(entry.name.toLowerCase())) {
        await collectDocs(root, absolute, output);
      }
    } else if (entry.isFile() && DOC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      output.push({
        name: entry.name,
        relative_path: path.relative(root, absolute).split(path.sep).join("/"),
      });
    }
  }
}

export async function listMarkdownFiles(folder) {
  const root = fs.realpathSync(asString(folder));
  const output = [];
  await collectDocs(root, root, output);
  return output;
}

export function resolveDocPath(folder, requested) {
  const raw = asString(requested).trim();
  if (!raw) throw new Error("문서 경로가 비어 있습니다.");
  const root = fs.realpathSync(asString(folder));
  const candidates = path.isAbsolute(raw)
    ? [raw]
    : [path.join(root, raw), path.join(root, "Docs", raw)];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const absolute = fs.realpathSync(candidate);
    if (!DOC_EXTENSIONS.has(path.extname(absolute).toLowerCase())) continue;
    return isInside(root, absolute)
      ? path.relative(root, absolute).split(path.sep).join("/")
      : absolute;
  }
  throw new Error(`문서를 찾을 수 없습니다: ${raw}`);
}

export async function readMarkdownFile(folder, requested) {
  const raw = asString(requested);
  const resolved = path.isAbsolute(raw)
    ? fs.realpathSync(raw)
    : fs.realpathSync(path.join(asString(folder), raw));
  if (!DOC_EXTENSIONS.has(path.extname(resolved).toLowerCase())) {
    throw new Error("지원하는 문서 파일이 아닙니다.");
  }
  const stats = await fsPromises.stat(resolved);
  if (stats.size > MAX_DOC_BYTES) throw new Error("문서 파일이 너무 큽니다.");
  return fsPromises.readFile(resolved, "utf8");
}

// File-tree browsing for the right sidebar. Unlike readMarkdownFile this is
// strictly sandboxed to the project root via isInside.
// Bounded recursive file search under a project folder for @file autocomplete.
// Ranks basename-prefix matches first; skips vendor/build dirs.
export async function searchFiles(folder, query, limit) {
  const rootRaw = asString(folder);
  if (!rootRaw || !fs.existsSync(rootRaw)) return [];
  const root = fs.realpathSync(rootRaw);
  const cap = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : 30;
  const q = asString(query).toLowerCase();
  const results = [];
  const stack = [root];
  let scanned = 0;
  while (stack.length && results.length < cap * 4 && scanned < 8000) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      scanned += 1;
      if (entry.isDirectory()) {
        const lower = entry.name.toLowerCase();
        if (!SKIPPED_TREE_DIRS.has(lower) && !entry.name.startsWith(".")) {
          stack.push(path.join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        const rel = path.relative(root, path.join(dir, entry.name)).split(path.sep).join("/");
        if (!q || rel.toLowerCase().includes(q)) results.push(rel);
      }
    }
  }
  const rank = (rel) => {
    const base = rel.split("/").pop().toLowerCase();
    if (!q) return 2;
    if (base.startsWith(q)) return 0;
    if (base.includes(q)) return 1;
    return 2;
  };
  results.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b));
  return results.slice(0, cap);
}

export async function listDirectory(folder, relative) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relative ?? "").trim();
  const joined = requested ? path.join(root, requested) : root;
  if (!fs.existsSync(joined)) {
    throw new Error(`폴더를 찾을 수 없습니다: ${requested || "."}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved)) {
    throw new Error("프로젝트 폴더 밖은 조회할 수 없습니다.");
  }
  const entries = await fsPromises.readdir(resolved, { withFileTypes: true });
  const dirs = [];
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIPPED_TREE_DIRS.has(entry.name.toLowerCase())) continue;
      dirs.push(entry.name);
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      files.push(entry.name);
    }
    if (dirs.length + files.length >= MAX_TREE_ENTRIES_PER_DIR) break;
  }
  dirs.sort((a, b) => a.localeCompare(b));
  files.sort((a, b) => a.localeCompare(b));
  const toEntry = (name, isDir) => ({
    name,
    relative_path: (requested ? `${requested.split(path.sep).join("/")}/${name}` : name)
      .replace(/\\/g, "/"),
    is_dir: isDir,
  });
  return [
    ...dirs.map((name) => toEntry(name, true)),
    ...files.map((name) => toEntry(name, false)),
  ];
}

export async function readTextFile(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim();
  if (!requested) throw new Error("파일 경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  if (!fs.existsSync(joined)) {
    throw new Error(`파일을 찾을 수 없습니다: ${requested}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved)) {
    throw new Error("프로젝트 폴더 밖은 읽을 수 없습니다.");
  }
  const stats = await fsPromises.stat(resolved);
  if (!stats.isFile()) throw new Error("파일이 아닙니다.");
  if (stats.size > MAX_DOC_BYTES) {
    return { kind: "too_large", size: stats.size };
  }
  const data = await fsPromises.readFile(resolved);
  const probe = data.subarray(0, 8192);
  if (probe.includes(0)) return { kind: "binary" };
  return { kind: "text", content: data.toString("utf8") };
}

function assertValidEntryName(name) {
  const trimmed = asString(name).trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    /[\\/:*?"<>|]/.test(trimmed) ||
    trimmed.length > 255
  ) {
    throw new Error("사용할 수 없는 이름입니다.");
  }
  return trimmed;
}

function resolveTreeWriteTarget(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim().replace(/^[\\/]+/, "");
  if (!requested) throw new Error("경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  const parent = path.dirname(joined);
  if (!fs.existsSync(parent)) throw new Error("상위 폴더가 없습니다.");
  const parentReal = fs.realpathSync(parent);
  if (!isInside(root, parentReal)) {
    throw new Error("프로젝트 폴더 밖은 사용할 수 없습니다.");
  }
  assertValidEntryName(path.basename(joined));
  return path.join(parentReal, path.basename(joined));
}

function resolveTreeExistingTarget(folder, relativePath) {
  const root = fs.realpathSync(asString(folder));
  const requested = asString(relativePath).trim();
  if (!requested) throw new Error("경로가 비어 있습니다.");
  const joined = path.join(root, requested);
  if (!fs.existsSync(joined)) {
    throw new Error(`경로를 찾을 수 없습니다: ${requested}`);
  }
  const resolved = fs.realpathSync(joined);
  if (!isInside(root, resolved) || resolved === root) {
    throw new Error("프로젝트 폴더 밖은 사용할 수 없습니다.");
  }
  return { root, resolved };
}

function treeRelative(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join("/");
}

export async function createFileEntry(folder, relativePath) {
  const target = resolveTreeWriteTarget(folder, relativePath);
  await fsPromises.writeFile(target, "", { flag: "wx" });
  return null;
}

export async function createDirectoryEntry(folder, relativePath) {
  const target = resolveTreeWriteTarget(folder, relativePath);
  await fsPromises.mkdir(target);
  return null;
}

export async function renamePathEntry(folder, relativePath, newName) {
  const { root, resolved } = resolveTreeExistingTarget(folder, relativePath);
  const name = assertValidEntryName(newName);
  const target = path.join(path.dirname(resolved), name);
  if (target === resolved) return treeRelative(root, resolved);
  if (fs.existsSync(target)) throw new Error("같은 이름이 이미 있습니다.");
  await fsPromises.rename(resolved, target);
  return treeRelative(root, target);
}

export async function duplicatePathEntry(folder, relativePath) {
  const { root, resolved } = resolveTreeExistingTarget(folder, relativePath);
  const stats = await fsPromises.stat(resolved);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  const ext = stats.isDirectory() ? "" : path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let target = null;
  for (let n = 1; n < 100; n += 1) {
    const candidate = path.join(
      dir,
      `${stem} copy${n > 1 ? ` ${n}` : ""}${ext}`
    );
    if (!fs.existsSync(candidate)) {
      target = candidate;
      break;
    }
  }
  if (!target) throw new Error("복제본 이름을 만들 수 없습니다.");
  await fsPromises.cp(resolved, target, { recursive: true });
  return treeRelative(root, target);
}

export async function deletePathEntry(folder, relativePath) {
  const { resolved } = resolveTreeExistingTarget(folder, relativePath);
  await shell.trashItem(resolved);
  return null;
}
