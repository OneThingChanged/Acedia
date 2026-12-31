import fs from 'node:fs/promises';
import { deliveryComposerReady, isClaudeComposerTop } from './session-delivery.mjs';
import { submitPtyMessage } from './pty-submit.mjs';

const blocked = message => Object.assign(new Error(message), { statusCode: 409 });

export async function claudeCommandConfirmed(file, conversationId, command, since, matches) {
  if (!file) return false;
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const { size } = await handle.stat();
    const bytes = Buffer.alloc(Math.min(size, 64 * 1024));
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, size - bytes.length);
    const requests = new Set();
    for (const line of bytes.subarray(0, bytesRead).toString('utf8').split('\n')) {
      if (!line.includes('<command-name>') && !line.includes('<local-command-stdout>')) continue;
      let row;
      try { row = JSON.parse(line); } catch { continue; }
      const content = row.message?.content ?? row.content;
      if (!['user', 'system'].includes(row.type) || row.sessionId !== conversationId || !(Date.parse(row.timestamp) >= since)
        || typeof content !== 'string') continue;
      const request = content.match(/^<command-name>([^<>]+)<\/command-name>[\s\S]*?<command-args>([^<>]*)<\/command-args>\s*$/);
      if (request && `${request[1]} ${request[2].trim()}`.trim() === command && row.uuid) requests.add(row.uuid);
      const response = content.match(/^<local-command-stdout>([\s\S]*?)<\/local-command-stdout>\s*$/);
      if (response && requests.has(row.parentUuid) && matches(response[1].trim())) return true;
    }
    return false;
  } catch {
    return false;
  } finally { await handle?.close(); }
}

const PICKER_SIZE = { cols: 100, rows: 45 };
const RESIZE_SETTLE_MS = 300;
const sessionKey = /(?:^|[·\s])s (?:for|to use) this session only(?:\s|$)/i;
const effortWord = /\b(?:low|medium|high|xhigh|max)\b/gi;
const pickerTitle = { model: 'Select model', effort: 'Effort' };

function modelMatches(model, option) {
  const { label, description } = option;
  if (label.toLowerCase().split(/\s/)[0] === model) return true;
  const version = model.match(/^claude-(fable|opus|sonnet|haiku)-(\d+)-(\d+)$/i);
  return version ? new RegExp('^' + version[1] + ' +' + version[2] + '\\.' + version[3] + '\\b', 'i').test(description)
    : [label, description.split(/\s/)[0]].includes(model);
}

function pickerLines(viewport, kind) {
  const lines = viewport.split('\n');
  const header = lines.findLastIndex(line => line.trim() === pickerTitle[kind]);
  return header < 0 ? [] : lines.slice(header + 1);
}

function readPicker(viewport, kind) {
  const body = pickerLines(viewport, kind);
  if (!body.some(line => sessionKey.test(line))) return null;
  if (kind === 'model') {
    const options = body.flatMap(line => {
      const row = line.match(/^\s*(❯\s*)?\d+\.\s+(.+?)\s*$/);
      if (!row) return [];
      const [label, description = ''] = row[2].split(/\s{2,}/, 2);
      return [{ label: label.replace(/\s*[✔✓]\s*$/, ''), description, selected: Boolean(row[1]) }];
    });
    const selected = options.findIndex(option => option.selected);
    return selected < 0 ? null : { options, selected };
  }
  const marker = body.findIndex(line => /─[─▲]/.test(line) && line.includes('▲'));
  if (marker < 0) return null;
  const caret = body[marker].indexOf('▲');
  const options = [...(body[marker + 1] || '').matchAll(effortWord)]
    .map(word => ({ level: word[0].toLowerCase(), offset: word.index + (word[0].length - 1) / 2 }));
  if (!options.length) return null;
  const selected = options.reduce((best, option, index) =>
    Math.abs(option.offset - caret) < Math.abs(options[best].offset - caret) ? index : best, 0);
  return { options, selected };
}

export async function applyClaudeLiveModel({ entry, current, settings, ready, isCurrent, confirmed, remember, resize,
  submit = submitPtyMessage, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now }) {
  const inputAt = entry.lastInputAt;
  const stable = () => isCurrent() && entry.lastInputAt === inputAt;
  const viewport = () => entry.filter.viewportText?.() || '';
  const readyPrompt = () => deliveryComposerReady(entry);
  const assertReady = () => {
    if (!stable() || !ready() || !readyPrompt()) {
      throw blocked('Claude 입력창이 비어 있고 작업이 끝난 상태에서 다시 시도하세요.');
    }
  };

  async function until(read, message, timeout = 3000) {
    const deadline = now() + timeout;
    do {
      if (!stable()) break;
      const value = await read();
      if (value && stable()) return value;
      await wait(80);
    } while (now() < deadline);
    throw blocked(message);
  }

  async function select(kind, optionMatches, responseMatches) {
    assertReady();
    const command = '/' + kind;
    const since = now();
    const picker = () => readPicker(viewport(), kind);
    const draftReady = () => {
      const lines = viewport().split('\n');
      const prompt = lines.findLastIndex((line, index) => /^\s*❯\s/.test(line) && isClaudeComposerTop(lines[index - 1] || ''));
      return prompt >= 0 && lines[prompt].replace(/^\s*❯\s*/, '').trim() === command
        && /^─+\s*$/.test(lines[prompt + 1] || '');
    };
    const sent = await submit({ ptyProcess: entry.process, message: command, isCurrent: stable, draftReady,
      confirm: async () => {
        let submitted = false;
        try {
          let view = await until(picker, 'Claude의 현재 세션 전용 선택기를 확인하지 못했습니다.');
          const step = kind === 'model' ? ['\x1b[A', '\x1b[B'] : ['\x1b[D', '\x1b[C'];
          for (let attempt = 0; attempt < view.options.length; attempt++) {
            const target = view.options.findIndex(optionMatches);
            if (target < 0) throw blocked('현재 Claude 선택기에 요청한 모델 또는 effort가 없습니다.');
            if (view.selected === target) {
              if (!stable()) break;
              entry.process.write('s');
              submitted = true;
              return await until(async () => readyPrompt() && await confirmed(command, since, responseMatches),
                'Claude의 변경 결과를 확인하지 못했습니다. 터미널의 응답을 확인하세요.', 6500);
            }
            const previous = view.selected;
            if (!stable()) break;
            entry.process.write(step[Number(target > previous)]);
            view = await until(() => {
              const next = picker();
              return next && next.selected !== previous ? next : null;
            }, 'Claude 선택기가 이동하지 않았습니다. 터미널을 확인하세요.');
          }
          throw blocked('Claude 선택 상태가 바뀌었습니다. 터미널을 확인하세요.');
        } finally {
          if (!submitted && stable() && pickerLines(viewport(), kind).some(line => /Esc to cancel/i.test(line))) {
            entry.process.write('\x1b');
          }
        }
      },
    });
    if (!sent) throw blocked('Claude 터미널에 다른 입력을 처리하고 있습니다. 잠시 후 다시 시도하세요.');
  }

  const modelChanged = current?.model !== settings.model;
  const effortChanged = settings.effort && (modelChanged || current?.effort !== settings.effort);
  if (!modelChanged && !effortChanged) return current;

  assertReady();
  const shadow = entry.filter.shadow;
  const original = { cols: shadow.cols, rows: shadow.rows };
  const enlarged = { cols: Math.max(original.cols, PICKER_SIZE.cols), rows: Math.max(original.rows, PICKER_SIZE.rows) };
  const needsResize = resize && (original.cols !== enlarged.cols || original.rows !== enlarged.rows);
  let applied = current;
  try {
    if (needsResize) {
      resize(enlarged.cols, enlarged.rows);
      // Wait for ConPTY and Ink to repaint at the same size as the shadow terminal.
      await wait(RESIZE_SETTLE_MS);
      await until(readyPrompt, 'Claude 입력창이 다시 표시되면 시도하세요.');
    }
    if (modelChanged) {
      await select('model', option => modelMatches(settings.model, option), line => /^Set model to\s+\S.*this session only/i.test(line));
      applied = { model: settings.model };
      remember(applied);
    }
    if (effortChanged) {
      await select('effort', option => option.level === settings.effort, line => {
        const set = line.match(/^Set effort level to\s+(\w+)\b[^:\n]*this session only/i);
        return set?.[1]?.toLowerCase() === settings.effort;
      });
      applied = { model: settings.model, effort: settings.effort };
      remember(applied);
    }
    return applied;
  } finally {
    if (needsResize && isCurrent() && shadow.cols === enlarged.cols && shadow.rows === enlarged.rows) {
      resize(original.cols, original.rows);
      await wait(RESIZE_SETTLE_MS);
    }
  }
}
