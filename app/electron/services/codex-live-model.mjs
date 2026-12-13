import { nativeCodexModel } from './session-model-memory.mjs';
import { deliveryComposerReady } from './session-delivery.mjs';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = message => Object.assign(new Error(message), { statusCode: 409 });
const key = value => value.trim().toLowerCase().replace(/\s+/g, '-');
const effortNames = { 'extra-high': 'xhigh', 'more-reasoning…': 'more', 'more-reasoning...': 'more' };

// Read the native menu, including rows below shortcut 9. A partial repaint,
// chat output or another confirmation must never be mistaken for a picker.
export function codexPicker(screen) {
  const lines = screen.trimEnd().split('\n');
  const title = lines.findLastIndex(line => /^\s*(Select Model and Effort|Select Reasoning Level for .+|Advanced Reasoning)\s*$/.test(line));
  if (title < 0) return null;
  const name = lines[title].trim();
  const kind = name === 'Select Model and Effort' ? 'model' : name === 'Advanced Reasoning' ? 'advanced' : 'effort';
  const footer = lines.at(-1).trim();
  if (kind === 'model' ? !/^enter select · esc back$/i.test(footer) : !/^enter default · s session · esc back$/i.test(footer)) return null;
  const options = [];
  for (const line of lines.slice(title + 1, -1)) {
    const row = line.match(/^\s*?(›\s*?)?(?:\s*(\d)\.\s+|\s{4})(.+?)\s*$/);
    if (!row) continue;
    const label = row[3].trim().split(/\s{2,}|\s+\(/)[0];
    const id = key(label);
    options.push({ id: effortNames[id] || id, selected: !!row[1], shortcut: row[2] });
  }
  const selected = options.filter(item => item.selected);
  if (selected.length !== 1) return null;
  return { kind, model: kind === 'effort' ? key(name.slice('Select Reasoning Level for '.length)) : null,
    options, selected: selected[0] };
}

export async function applyCodexLiveModel({ entry, current, settings, isCurrent, ready, remember, sleep = wait }) {
  const revision = entry.inputRevision;
  const active = () => isCurrent() && entry.inputRevision === revision;
  const screen = () => entry.filter.viewportText();
  const write = data => {
    if (!active()) throw fail('세션이나 터미널 입력이 바뀌어 모델 변경을 중단했습니다.');
    entry.process.write(data);
  };
  async function observe(read) {
    for (let attempt = 0; attempt < 80 && active(); attempt++) {
      const result = read();
      if (result) return result;
      await sleep(40);
    }
    throw fail('Codex 모델 변경을 확인하지 못했습니다. 터미널에서 현재 모델과 입력 상태를 확인하세요.');
  }
  const menu = () => codexPicker(screen());
  const model = key(settings.model);
  const effort = settings.effort;
  if (!effort || !ready() || !active() || !deliveryComposerReady(entry)) throw fail('추론 강도를 선택하고 Codex 입력창이 비었을 때 다시 시도하세요.');
  write('/model');
  await observe(() => /^\s*›\s+\/model\s*$/m.test(screen()) && screen().split('\n').filter(line => /^\s*›/.test(line)).at(-1)?.trim() === '› /model');
  await sleep(250);
  if (screen().split('\n').filter(line => /^\s*›/.test(line)).at(-1)?.trim() !== '› /model') throw fail('Codex 명령 입력을 확인하지 못했습니다.');
  write('\r');
  let page = await observe(() => menu()?.kind === 'model' && menu());
  if (!page.options.some(option => option.id === model) && page.options[0]?.shortcut !== '1') {
    write('\x1b[H');
    page = await observe(() => {
      const next = menu();
      return next?.kind === 'model' && next.selected.shortcut === '1' && next;
    });
  }
  const seen = new Set();
  while (page.selected.id !== model) {
    if (seen.has(page.selected.id) || seen.size >= 64) throw fail('Codex /model 목록에 선택한 모델이 없습니다.');
    seen.add(page.selected.id);
    const at = page.options.indexOf(page.selected), to = page.options.findIndex(option => option.id === model);
    write(to >= 0 && to < at ? '\x1b[A' : '\x1b[B');
    page = await observe(() => {
      const next = menu();
      return next?.kind === 'model' && next.selected.id !== page.selected.id && next;
    });
  }
  write('\r');
  page = await observe(() => {
    const next = menu();
    return next?.kind === 'effort' && next.model === model && next;
  });
  if (['max', 'ultra'].includes(effort) && !page.options.some(option => option.id === effort)) {
    const more = page.options.find(option => option.id === 'more');
    if (!more?.shortcut) throw fail('Codex에서 고급 추론 메뉴를 확인할 수 없습니다.');
    write(more.shortcut);
    page = await observe(() => menu()?.kind === 'advanced' && menu());
  }
  for (let steps = 0; page.selected.id !== effort; steps++) {
    const to = page.options.findIndex(option => option.id === effort);
    if (to < 0 || steps >= 10) throw fail('Codex에서 선택한 추론 강도를 확인할 수 없습니다.');
    write(to < page.options.indexOf(page.selected) ? '\x1b[A' : '\x1b[B');
    page = await observe(() => {
      const next = menu();
      return next?.kind === page.kind && next.model === page.model && next.selected.id !== page.selected.id && next;
    });
  }
  // Enter here writes the global default. Only the session shortcut is allowed.
  write('s');
  const verified = await observe(() => {
    const footer = nativeCodexModel(entry);
    return deliveryComposerReady(entry) && footer?.model === model && footer.effort === effort && footer;
  });
  const result = { ...current, ...verified };
  if (verified.serviceTier === 'fast' && current?.serviceTier === 'priority') result.serviceTier = 'priority';
  remember(result);
  return result;
}
