import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_REGISTRATION_BYTES = 256 * 1024;
const MAX_MEDIA_FILES = 256;
const MAX_MEDIA_DIRECTORIES = 16;
const MAX_FILE_URL_LENGTH = 12 * 1024;
const VIDEO_EXTENSIONS = new Set([".mp4", ".webm"]);

export function isPreviewVideo(file) {
  return VIDEO_EXTENSIONS.has(path.extname(file).toLowerCase());
}

// This file lives in host-local app data. Neither documents nor workspace
// imports can add files to the allowlist.
export function loadPreviewMedia(file, root, document) {
  if (!file) return null;
  let scopes;
  try {
    if (fs.statSync(file).size > MAX_REGISTRATION_BYTES) return null;
    scopes = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch { return null; }
  if (!Array.isArray(scopes)) return null;
  const scope = scopes.find(scope => scope && typeof scope.folder === "string"
    && path.isAbsolute(scope.folder) && Array.isArray(scope.documents)
    && scope.documents.includes(document)
    && sameDirectory(scope.folder, root));
  if (!scope) return null;
  const files = registeredPaths(scope.files, MAX_MEDIA_FILES, (item, stats) => isPreviewVideo(item) && stats.isFile());
  const directories = registeredPaths(scope.directories, MAX_MEDIA_DIRECTORIES, (_item, stats) => stats.isDirectory());
  if (files.size === 0 && directories.size === 0) return null;

  return { files, directories, byUrl: new Map(), byId: new Map(), documents: new Set(scope.documents) };
}

function registeredPaths(items, limit, accepts) {
  const usable = new Set();
  if (!Array.isArray(items) || items.length > limit) return usable;
  for (const item of items) {
    if (typeof item !== "string" || !path.isAbsolute(item)) continue;
    try {
      const real = fs.realpathSync(item);
      if (accepts(real, fs.statSync(real))) usable.add(real);
    } catch {}
  }
  return usable;
}

function sameDirectory(folder, root) {
  try { return path.relative(root, fs.realpathSync(folder)) === ""; }
  catch { return false; }
}

function relatedMediaId(url, { files, directories, byUrl, byId }) {
  if (byUrl.has(url)) return byUrl.get(url);
  if (byId.size >= MAX_MEDIA_FILES || url.length > MAX_FILE_URL_LENGTH) return null;
  try {
    const input = fileURLToPath(url);
    const real = fs.realpathSync(input);
    if (!isPreviewVideo(input) || !isPreviewVideo(real)) return null;
    const insideDirectory = [...directories].some(directory => {
      const relative = path.relative(directory, real);
      return relative && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
    });
    if ((!files.has(real) && !insideDirectory) || !fs.statSync(real).isFile()) return null;
    const id = String(byId.size);
    byUrl.set(url, id);
    byId.set(id, { input, real });
    return id;
  } catch { return null; }
}

// Read as Latin-1 to preserve every input byte while matching ASCII file URLs.
// Keep a short suffix so a URL at a stream chunk boundary still gets rewritten.
export async function* rewritePreviewMedia(source, token, media) {
  const pattern = /file:\/\/\/[^?#"'<>\\\s]+\.(?:mp4|webm)(?=[?#"'<>\s)]|$)/gi;
  let pending = "";
  function replacePrefix(end) {
    const parts = [];
    let consumed = 0;
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(pending)) && match.index < end;) {
      const id = relatedMediaId(match[0], media);
      if (id === null) continue;
      parts.push(pending.slice(consumed, match.index), `/preview/${token}/.acedia-media/${id}`);
      consumed = pattern.lastIndex;
    }
    end = Math.max(consumed, end);
    parts.push(pending.slice(consumed, end));
    pending = pending.slice(end);
    return Buffer.from(parts.join(""), "latin1");
  }
  for await (const chunk of source) {
    pending += chunk.toString("latin1");
    if (pending.length > MAX_FILE_URL_LENGTH) yield replacePrefix(pending.length - MAX_FILE_URL_LENGTH);
  }
  if (pending) yield replacePrefix(pending.length);
}
