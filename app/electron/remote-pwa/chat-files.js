import { remotePath } from './base-path.js';
import { t } from './i18n.js';
import { make } from './dom.js';
import { chatFileKind, cleanChatFilePath } from './chat-markup.js';
const key = value => String(value).replace(/\\/g, '/').toLowerCase();
const INLINE_FILES = 3;
const isOutput = file => file.usage === 'output' || Boolean(file.change);
export function filesForTurn(files, blocks) {
  const sequences = new Set(blocks.map(block => block.sequence));
  const unique = new Map();
  for (const file of files || []) {
    if (!sequences.has(file.sourceSequence)) continue;
    const previous = unique.get(key(file.path));
    if (previous?.usage === 'output' && file.usage !== 'output') continue;
    if (previous?.change && file.change) {
      const counted = previous.change.additions != null && file.change.additions != null;
      unique.set(key(file.path), { ...file, change: { ...file.change,
        additions: counted ? previous.change.additions + file.change.additions : undefined,
        deletions: counted ? previous.change.deletions + file.change.deletions : undefined,
        diff: [...previous.change.diff, { type: 'meta', text: '@@' }, ...file.change.diff].slice(0, 240) } });
    } else unique.set(key(file.path), previous?.change ? { ...file, change: previous.change } : file);
  }
  return [...unique.values()].sort((a, b) => Number(b.usage === 'output') - Number(a.usage === 'output'));
}
export function fileButton(file, agent) {
  const button = make('button', 'chat-file-link chat-file-card'); button.type = 'button';
  Object.assign(button.dataset, { chatFileAgent: agent?.id || '', chatFileProject: agent?.projectId || '', chatFilePath: file.path, chatFileKind: chatFileKind(file.path) || 'text' });
  const name = String(file.path).replace(/\\/g, '/').split('/').at(-1);
  button.title = file.path; button.append(make('strong', '', name));
  const change = file.change;
  if (change) {
    button.append(make('span', 'chat-file-diff-count', `+${change.additions ?? '?'} −${change.deletions ?? '?'}`));
    const details = make('details', 'chat-file-change'); const summary = make('summary', '', t('변경 보기'));
    details.append(summary);
    const pre = make('pre', ''); pre.textContent = (change.diff || []).map(line => `${line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}${line.text || ''}`).join('\n');
    details.append(pre);
    // Diff controls live beside, rather than inside, the file-open button.
    const wrapper = make('div', 'chat-file-entry'); wrapper.append(button, details); return wrapper;
  }
  if (chatFileKind(file.path) === 'image') {
    const image = document.createElement('img'); image.loading = 'lazy'; image.alt = name;
    image.src = remotePath(`/api/files/image?${new URLSearchParams({ projectId: agent?.projectId || '', agentId: agent?.id || '', path: cleanChatFilePath(file.path) })}`);
    image.dataset.imageKey = `${agent?.id}:${file.path}`; image.addEventListener('error', () => { image.hidden = true; }, { once: true }); button.prepend(image);
  }
  return button;
}
export function renderFiles(files, agent) {
  if (!files.length) return null;
  const outputs = files.filter(isOutput);
  const references = files.filter(file => !isOutput(file));
  const groups = make('section', 'chat-file-groups');
  const outputList = make('div', 'chat-related-files');
  if (outputs.length) {
    const label = t(outputs.some(file => file.change) ? '수정된 파일' : '생성·수정 파일');
    outputList.append(make('small', '', `${label} · ${outputs.length}`));
    outputs.slice(0, INLINE_FILES).forEach(file => outputList.append(fileButton(file, agent)));
    groups.append(outputList);
  }
  const referenceList = make('div', 'chat-related-files');
  if (references.length) {
    const disclosure = make('details', 'chat-related-files-disclosure');
    const summary = make('summary', '', `${t('관련 파일')} · ${references.length}`);
    references.slice(0, Math.max(0, INLINE_FILES - outputs.length)).forEach(file => referenceList.append(fileButton(file, agent)));
    disclosure.append(summary, referenceList);
    groups.append(disclosure);
  }
  if (files.length > INLINE_FILES) {
    const more = make('button', 'small-button', t('모든 파일 보기')); more.type = 'button';
    more.addEventListener('click', () => {
      const dialog = document.getElementById('chatFilesDialog'), list = document.getElementById('chatFilesList'), input = document.getElementById('chatFilesSearch');
      const render = () => { list.replaceChildren(...files.filter(file => key(file.path).includes(key(input.value))).map(file => fileButton(file, agent))); };
      input.value = ''; input.oninput = render; render(); dialog.showModal(); input.focus();
    });
    const list = references.length ? referenceList : outputList;
    list.append(more);
  }
  return groups;
}
const imageLoads = new Map();
const imageSizes = new Map();
function trimImages() {
  let size = [...imageSizes.values()].reduce((total, bytes) => total + bytes, 0);
  for (const cacheKey of imageLoads.keys()) {
    if (size <= 48 * 1024 * 1024 && imageLoads.size <= 80) break;
    size -= imageSizes.get(cacheKey) || 0;
    imageSizes.delete(cacheKey); imageLoads.delete(cacheKey);
  }
}
const deferredImages = new Map();
const deferredImageObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    const load = deferredImages.get(entry.target);
    deferredImages.delete(entry.target); deferredImageObserver.unobserve(entry.target); load?.();
  }
}, { rootMargin: '240px' });
if (deferredImageObserver && typeof MutationObserver !== 'undefined') {
  new MutationObserver(() => {
    for (const box of deferredImages.keys()) if (!box.isConnected) {
      deferredImageObserver.unobserve(box); deferredImages.delete(box);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}
export function renderStoredImages(block, agent) {
  const box = make('div', 'chat-inline-images');
  if (!Number.isSafeInteger(block.sequence) || !agent?.id) return box;
  const cacheKey = `${agent.id}:${block.sequence}`; box.dataset.imageKey = cacheKey;
  const load = () => {
    delete box.dataset.loading;
  // Cache resolved and in-flight reads. A turn repaint never starts another
  // bitmap request, and image-only user turns use their original sequence.
  let pending = imageLoads.get(cacheKey);
  if (!pending) {
    pending = fetch(remotePath(`/api/chat/images?${new URLSearchParams({ id: agent.id, sequence: block.sequence })}`), { credentials: 'same-origin', cache: 'no-store' })
      .then(response => response.ok ? response.json() : { images: [] }).then(data => {
        const images = Array.isArray(data.images) ? data.images : [];
        if (imageLoads.has(cacheKey)) { imageSizes.set(cacheKey, images.reduce((sum, source) => sum + String(source.dataUrl || source.url || source.path || '').length * 2, 0)); trimImages(); }
        return images;
      }).catch(() => []);
    imageLoads.set(cacheKey, pending);
    trimImages();
  }
  void pending.then(images => {
    images.forEach((source, index) => {
      const src = source.dataUrl || source.url;
      if (src && /^(?:data:image\/[^;]+;base64,|https?:\/\/)/i.test(src)) {
        const button = make('button', 'chat-image-button'); button.type = 'button';
        const image = document.createElement('img'); image.loading = 'lazy'; image.src = src; image.alt = `${t('이미지')} ${index + 1}`;
        button.append(image); button.addEventListener('click', () => document.dispatchEvent(new CustomEvent('chat:image', { detail: { src, name: image.alt, agentId: agent.id } })));
        box.append(button);
      } else if (source.path) box.append(fileButton({ path: source.path, kind: 'image' }, agent));
    });
  });
  };
  if (imageLoads.has(cacheKey) || !deferredImageObserver) load();
  else { box.dataset.loading = '1'; deferredImages.set(box, load); deferredImageObserver.observe(box); }
  return box;
}
