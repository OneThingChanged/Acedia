import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { applyClaudeLiveModel, claudeCommandConfirmed } from './claude-live-model.mjs';
import { TrackedTerminalFilter } from './terminal-stream.mjs';

const prompt = draft => `───────────────────────\r\n❯ ${draft}\r\n───────────────────────\r\n  ? for shortcuts`;

function fixture(topBorder) {
  const filter = new TrackedTerminalFilter(45, 110);
  const render = text => filter.push(`\x1b[2J\x1b[H${text.replaceAll('\n', '\r\n')}`);
  const show = draft => render(prompt(draft).replace(/^─+/, line => topBorder ?? line).replaceAll('\r\n', '\n'));
  let command = null;
  let model = 0;
  let effort = 1;
  let sessionOnlyAvailable = true;
  const showPicker = () => {
    const tooltip = sessionOnlyAvailable ? 's for this session only · ' : '';
    if (command === '/model') {
      render(`  Select model\n  ${model === 0 ? '❯' : ' '} 1. Sonnet ✔  Sonnet 5.5 · Routine tasks\n  ${model === 1 ? '❯' : ' '} 2. Fable     Fable 5.2 · Long tasks\n  Enter to set as default · ${tooltip}Esc to cancel`);
    } else {
      const marker = ['▲', '─', '─', '─'].join('────────');
      const cursor = effort * 9;
      render(`  Effort\n  ${marker.replace('▲', '─').slice(0, cursor)}▲${marker.slice(cursor + 1)}\n  low      medium   high     xhigh\n  ←/→ to adjust · Enter to confirm · ${tooltip}Esc to cancel`);
    }
  };
  show('');
  const entry = { aiToolId: 'claude', process: { write: vi.fn(key => {
    if (key === 's' || key === '\x1b') { show(''); return; }
    if (key === '\x1b[B') model++;
    if (key === '\x1b[C') effort++;
    showPicker();
  }) }, filter, lastInputAt: 1 };
  let time = 1000;
  const remember = vi.fn();
  const confirmed = vi.fn(async (command, _since, matches) => matches(command === '/model'
    ? 'Set model to `Fable 5.2` for this session only'
    : 'Set effort level to xhigh (this session only): Deeper reasoning'));
  const submit = vi.fn(async ({ message, isCurrent, draftReady, confirm }) => {
    show(message);
    expect(isCurrent() && draftReady()).toBe(true);
    command = message;
    showPicker();
    return confirm();
  });
  const options = { entry, current: { model: 'fable', effort: 'medium' }, settings: { model: 'fable', effort: 'xhigh' },
    ready: () => true, isCurrent: () => true, remember, submit, confirmed,
    wait: ms => { time += ms; }, now: () => time };
  return { options, remember, submit, confirmed, show, hideSessionOnlyKey: () => { sessionOnlyAvailable = false; } };
}

it.each([undefined, '──── 세션 제목 (Branch) ─'])('changes effort without replacing the terminal (%s)', async top => {
  const f = fixture(top);
  await expect(applyClaudeLiveModel(f.options)).resolves.toEqual({ model: 'fable', effort: 'xhigh' });
  expect(f.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: '/effort', ptyProcess: f.options.entry.process }));
  expect(f.options.entry.process.write.mock.calls).toEqual([['\x1b[C'], ['\x1b[C'], ['s']]);
  expect(f.remember).toHaveBeenCalledExactlyOnceWith({ model: 'fable', effort: 'xhigh' });
});

it('keeps the confirmed model if the following effort command is unconfirmed', async () => {
  const f = fixture();
  f.options.current = { model: 'sonnet', effort: 'medium' };
  f.options.settings.model = 'claude-fable-5-2';
  f.confirmed.mockImplementation(async command => command === '/model');
  await expect(applyClaudeLiveModel(f.options)).rejects.toMatchObject({ statusCode: 409 });
  expect(f.remember).toHaveBeenCalledExactlyOnceWith({ model: 'claude-fable-5-2' });
  expect(f.submit.mock.calls.map(([args]) => args.message)).toEqual(['/model', '/effort']);
});

it('does not confirm a picker without the current-session action', async () => {
  const f = fixture();
  f.hideSessionOnlyKey();
  await expect(applyClaudeLiveModel(f.options)).rejects.toMatchObject({ statusCode: 409 });
  expect(f.options.entry.process.write.mock.calls).toEqual([['\x1b']]);
  expect(f.remember).not.toHaveBeenCalled();
});

it('does not use a different version of the requested model or reset an unspecified effort', async () => {
  const f = fixture();
  f.options.settings = { model: 'fable' };
  await expect(applyClaudeLiveModel(f.options)).resolves.toEqual(f.options.current);
  expect(f.submit).not.toHaveBeenCalled();

  f.options.current = { model: 'sonnet', effort: 'medium' };
  f.options.settings = { model: 'claude-fable-5-1', effort: 'high' };
  await expect(applyClaudeLiveModel(f.options)).rejects.toMatchObject({ statusCode: 409 });
  expect(f.options.entry.process.write.mock.calls).toEqual([['\x1b']]);
  expect(f.remember).not.toHaveBeenCalled();
});

it('preserves terminal drafts and refuses to start a command in a replaced conversation', async () => {
  const f = fixture();
  f.show('A draft');
  await expect(applyClaudeLiveModel(f.options)).rejects.toMatchObject({ statusCode: 409 });
  f.show('');
  await expect(applyClaudeLiveModel({ ...f.options, isCurrent: () => false })).rejects.toMatchObject({ statusCode: 409 });
  expect(f.submit).not.toHaveBeenCalled();
});

it('matches only fresh CLI output linked to the command in the target transcript', async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'acedia-claude-model-'));
  const file = path.join(folder, 'claude.jsonl');
  const row = extra => ({ type: 'user', sessionId: 'claude-session', timestamp: new Date(1500).toISOString(), ...extra });
  try {
    const input = row({ uuid: 'command', message: { content: '<command-name>/effort</command-name>\n<command-message>effort</command-message>\n<command-args>xhigh</command-args>' } });
    const response = row({ uuid: 'result', parentUuid: 'command', message: { content: '<local-command-stdout>Set effort level to xhigh</local-command-stdout>' } });
    const write = rows => fs.writeFile(file, rows.map(item => JSON.stringify(item)).join('\n') + '\n');
    const confirm = (command, since = 1000) => claudeCommandConfirmed(file, 'claude-session', command, since, value => value === 'Set effort level to xhigh');
    await write([input, { ...response, parentUuid: 'other' }]);
    await expect(confirm('/effort xhigh')).resolves.toBe(false);
    await write([input, response]);
    await expect(confirm('/effort xhigh')).resolves.toBe(true);
    await expect(confirm('/effort high')).resolves.toBe(false);
    await expect(confirm('/effort xhigh', 2000)).resolves.toBe(false);
  } finally { await fs.rm(folder, { recursive: true }); }
});
