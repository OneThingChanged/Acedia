import type { ChatBlock } from '../platform/ipcContract';

// Codex also prints "Viewed image" for nested calls inside functions.exec.
// Only recognize literal paths and stored directory + name + extension helpers.
// Treat the transcript as data. Never evaluate it or search other projects.
function execImagePaths(sources: string[], fileName: string, folder: string) {
  const key = (path: string) => path.replace(/\\/g, '/').toLowerCase();
  const root = key(folder).replace(/\/+$/, '') + '/';
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  const stem = fileName.slice(0, -extension.length).toLowerCase();
  if (!folder || !stem || /[\\/:\x00-\x1f]/.test(fileName)) return [];
  const invoked = new Set<string>();
  for (const source of sources) {
    if (!source.includes('load') || !source.toLowerCase().includes(stem)) continue;
    for (const call of source.matchAll(/\bload\(\s*['"]([\w.-]+)['"]\s*\)\s*\)\s*\(([^()]{1,4096})\)/g)) {
      if (call[2].split(',').some(arg => {
        const quoted = arg.trim().toLowerCase();
        return quoted === '"' + stem + '"' || quoted === "'" + stem + "'";
      })) invoked.add(call[1]);
    }
  }
  const candidates = [];
  for (const source of sources) {
    if (!source.includes('view_image')) continue;
    for (const match of source.matchAll(/\btools\.view_image\s*\(\s*\{\s*["']?path["']?\s*:\s*(["'])([^"'\r\n]{1,2048})\1\s*(?:\+\s*\w+\s*\+\s*["'](\.\w+)["']\s*)?[,}]/g)) {
      let path = match[2].replace(/\\+/g,'/');
      if (match[3]) {
        if (!path.endsWith('/') || match[3].toLowerCase() !== extension) continue;
        const prefix = source.slice(Math.max(0,match.index - 1024), match.index);
        const helper = /\bstore\(\s*['"]([\w.-]+)['"]\s*,\s*\x60[^\x60]*$/.exec(prefix);
        if (!helper || !invoked.has(helper[1])) continue;
        path += fileName;
      }
      if (key(path).split('/').pop() !== fileName.toLowerCase() || path.split('/').includes('..') || path.includes('${')) continue;
      if (!/^(?:[a-z]:|\/)/i.test(path)) path = folder.replace(/[\\/]+$/, '') + '/' + path.replace(/^\.\//, '');
      if (key(path).startsWith(root)) candidates.push(path);
    }
  }
  return candidates;
}

export function viewedImagePaths(blocks: ChatBlock[], fileName: string, folder = '') {
  const requested = fileName.split(/[\\/]/).pop()?.toLowerCase();
  const found = new Map<string, string>();
  const sources: string[] = [];
  for (const block of blocks) {
    if (block.kind !== 'tool-call' || block.role !== 'assistant') continue;
    if (/^(?:functions\.)?exec$/.test(block.name || '') && typeof block.input === 'string') sources.push(block.input);
    if (!/(?:^|[.:_])view_image$/.test(block.name || '')) continue;
    let input = block.input;
    if (typeof input === 'string') { try { input = JSON.parse(input); } catch { continue; } }
    const candidate = input && typeof input === 'object' && 'path' in input ? String(input.path || '').trim() : '';
    if (candidate.split(/[\\/]/).pop()?.toLowerCase() === requested && candidate) found.set(candidate.replace(/\\/g, '/').toLowerCase(), candidate);
  }
  if (requested && sources.length) {
    for (const path of execImagePaths(sources, fileName, folder)) {
      if (!found.has(path.toLowerCase())) found.set(path.toLowerCase(), path);
    }
  }
  return [...found.values()];
}
