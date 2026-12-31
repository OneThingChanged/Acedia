import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChatMessageSubmitter } from './chat-message-submission.mjs';
import { TerminalSessionService } from './terminal-session-service.mjs';
import { PTY_SUBMIT_DELAY_MS } from './pty-submit.mjs';
import { deliveryComposerHasDraft, deliveryComposerReady } from './session-delivery.mjs';
import { TrackedTerminalFilter } from './terminal-stream.mjs';

const id = 'agent-a';
const request = { id, sessionId: 'before', message: '계속 진행해줘', steering: false };

function fixture() {
  const state = { sessionId: 'before', closing: false, busy: false, ready: true, question: null };
  const listeners = new Set();
  const process = {
    write: vi.fn(() => { for (const listener of listeners) listener('render'); }),
    onData: listener => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
  };
  const entry = { id, process, aiToolId: 'codex', cwd: 'project' };
  const sessions = new Map([[id, entry]]);
  const onInput = vi.fn();
  const terminalSessions = new TerminalSessionService({ sessions, onInput });
  const dependencies = {
    terminalSessions, isClosing: () => state.closing,
    questionResponder: { isBusy: () => state.busy },
    currentQuestion: vi.fn(async () => ({ question: state.question, lifecycle: state.lifecycle })),
    getSessionId: () => state.sessionId,
    composerReady: () => state.ready,
    cancelRetry: vi.fn(),
    confirmReset: vi.fn(async () => { state.sessionId = 'after'; return 'after'; }),
    onReset: vi.fn(),
  };
  return { state, entry, sessions, process, listeners, onInput, dependencies, terminalSessions,
    submit: createChatMessageSubmitter(dependencies) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Queued input readiness without terminal injection', () => {
  it('binds Remote Claude reservations to an empty input and an observed, finished previous turn', async () => {
    const f = fixture(); f.entry.aiToolId = 'claude';
    const previous = { lifecycle: 'idle', sessionId: 'before', turn: { id: 'previous' } };
    f.dependencies.currentQuestion.mockResolvedValue(previous);
    const queued = { ...request, queued: true };
    expect(await f.submit.readiness(request)).toMatchObject({ supported: true, ready: true, idleConfirmed: true });
    const send = f.submit(queued);
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await send).toBe(true);
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'awaiting-turn' });
    await expect(f.submit(queued)).rejects.toMatchObject({ outcome: 'not-sent' });
    previous.turn = { id: 'new' }; previous.lifecycle = 'working';
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'working' });
    await expect(f.submit(queued)).rejects.toMatchObject({ outcome: 'not-sent' });
    previous.lifecycle = 'idle';
    expect(await f.submit.readiness(request)).toMatchObject({ ready: true });
    f.state.ready = false;
    await expect(f.submit(queued)).rejects.toMatchObject({ outcome: 'not-sent', reason: 'composer-not-ready' });
    expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
  });
  it('preserves local Claude typing during a slow reservation check, even when the frame is stale', async () => {
    const f = fixture(); f.entry.aiToolId = 'claude';
    f.dependencies.currentQuestion.mockImplementationOnce(async () => {
      f.entry.inputRevision = 1; return { lifecycle: 'idle' };
    });
    await expect(f.submit({ ...request, queued: true })).rejects.toMatchObject({ outcome: 'not-sent' });
    expect(f.process.write).not.toHaveBeenCalled();
  });
  it('does not treat resumed history as a newly confirmed Claude completion', async () => {
    const f = fixture(); f.entry.aiToolId = 'claude';
    f.dependencies.currentQuestion.mockResolvedValue({ lifecycle: 'idle', resumedHistory: true });
    expect(await f.submit.readiness(request)).toMatchObject({ ready: true, idleConfirmed: false });
    f.state.sessionId = null;
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'session-starting' });
    expect(await f.submit({ ...request, queued: true })).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
  });
  it.each(['question', 'answer', 'draft', 'steering'])('never injects a Claude reservation during %s', async state => {
    const f = fixture(); f.entry.aiToolId = 'claude';
    if (state === 'question') f.state.question = { async: false };
    if (state === 'answer') f.state.busy = true;
    await expect(f.submit({ ...request, queued: true, replaceDraft: state === 'draft', steering: state === 'steering' }))
      .rejects.toMatchObject({ outcome: 'not-sent' });
    expect(f.process.write).not.toHaveBeenCalled();
  });
  it('waits for the accepted turn and sends three messages only after each turn finishes', async () => {
    const f = fixture(); let turn = { turn: { id: 'initial' }, lifecycle: 'idle', question: null };
    f.dependencies.currentQuestion.mockImplementation(async () => turn);
    const send = async message => { const pending = f.submit({ ...request, message }); await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS); expect(await pending).toBe(true); };
    await send('첫 번째');
    expect(await f.submit.readiness(request)).toMatchObject({ supported: true, ready: false, reason: 'awaiting-turn' });
    await expect(f.submit({ ...request, message: '너무 이른 두 번째' })).rejects.toMatchObject({ outcome: 'not-sent' });
    expect(f.process.write.mock.calls).toHaveLength(2);
    turn = { turn: { id: 'first' }, lifecycle: 'working', question: null };
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'working' });
    turn.lifecycle = 'idle'; f.state.ready = false;
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'composer-not-ready' });
    f.state.ready = true; expect(await f.submit.readiness(request)).toMatchObject({ ready: true });
    await send('두 번째 C:\\첨부\\이미지.png');
    // A very short turn can finish between polls; its new turn ID is sufficient.
    turn = { turn: { id: 'second' }, lifecycle: 'idle', question: null };
    expect(await f.submit.readiness(request)).toMatchObject({ ready: true });
    await send('세 번째');
    expect(f.process.write.mock.calls).toEqual([['첫 번째'], ['\r'], ['두 번째 C:\\첨부\\이미지.png'], ['\r'], ['세 번째'], ['\r']]);
  });
  it.each(['draft', 'question', 'answer', 'conversation', 'offline'])('reads %s without writing input or starting a retry', async state => {
    const f = fixture();
    if (state === 'draft') f.state.ready = false;
    if (state === 'question') f.state.question = { async: false };
    if (state === 'answer') f.state.busy = true;
    if (state === 'conversation') f.state.sessionId = 'other';
    if (state === 'offline') f.sessions.clear();
    expect((await f.submit.readiness(request)).ready).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled(); expect(f.dependencies.cancelRetry).not.toHaveBeenCalled();
  });
  it('rejects an entry replaced during the readiness read', async () => {
    const f = fixture(); f.dependencies.currentQuestion.mockImplementationOnce(async () => {
      f.sessions.set(id, { ...f.entry, process: {} }); return { lifecycle: 'idle' };
    });
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'session-changed' });
    expect(f.process.write).not.toHaveBeenCalled();
  });
  it('releases an accepted-turn wait after explicit cancellation and binds reads to the requested conversation', async () => {
    const f = fixture();
    const pending = f.submit(request); await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS); await pending;
    expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'awaiting-turn' });
    f.submit.reset(id); expect(await f.submit.readiness(request)).toMatchObject({ ready: true });
    f.state.sessionId = 'after'; expect(await f.submit.readiness(request)).toMatchObject({ ready: false, reason: 'conversation-changed' });
    expect(f.process.write.mock.calls).toHaveLength(2);
  });
});

describe('host chat submission coordination', () => {
  it('rejects a parked terminal draft before retrying paste or Enter', async () => {
    const f = fixture(); f.state.ready = false;
    await expect(f.submit(request)).rejects.toMatchObject({ outcome: 'not-sent', reason: 'composer-not-ready' });
    expect(f.process.write).not.toHaveBeenCalled();
    expect(f.onInput).not.toHaveBeenCalled();
    f.state.ready = true;
    const retry = f.submit(request);
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await retry).toBe(true);
    expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
  });

  it('checks the live composer for both ordinary sends and steering', async () => {
    const f = fixture(); f.dependencies.composerReady = vi.fn(() => true);
    const submit = createChatMessageSubmitter(f.dependencies);
    for (const steering of [false, true]) {
      const sent = submit({ ...request, steering });
      await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
      expect(await sent).toBe(true);
      expect(f.dependencies.composerReady).toHaveBeenLastCalledWith(f.entry, { allowWorking: steering });
    }
  });
  it('steers only into an empty Claude composer and preserves a pending draft or question', async () => {
    const f = fixture();
    f.entry.aiToolId = 'claude';
    f.dependencies.composerReady = vi.fn(() => f.state.ready);
    const submit = createChatMessageSubmitter(f.dependencies);
    const followup = { ...request, steering: true };
    f.state.ready = false;
    await expect(submit(followup)).rejects.toMatchObject({ outcome: 'not-sent', reason: 'composer-not-ready' });
    expect(f.process.write).not.toHaveBeenCalled();
    f.state.ready = true;
    f.state.question = { async: false };
    expect(await submit(followup)).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
    f.state.question = null;
    const sent = submit({ ...followup, message: '추가 지시\n두 번째 줄' });
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await sent).toBe(true);
    expect(f.dependencies.composerReady).toHaveBeenLastCalledWith(f.entry, { allowWorking: true });
    expect(f.process.write.mock.calls).toEqual([['\x1b[200~추가 지시\r두 번째 줄\x1b[201~'], ['\r']]);
  });
  it.each([
    ['missing terminal', f => f.sessions.delete(id)],
    ['missing process', f => { f.entry.process = null; }],
    ['shutdown', f => { f.state.closing = true; }],
    ['answer in progress', f => { f.state.busy = true; }],
    ['blocking question', f => { f.state.question = { async: false }; }],
    ['different conversation', f => { f.state.sessionId = 'other'; }],
  ])('rejects %s before any terminal input', async (_label, arrange) => {
    const f = fixture(); arrange(f);
    expect(await f.submit(request)).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
    expect(f.dependencies.cancelRetry).not.toHaveBeenCalled();
  });

  it.each(['process', 'conversation', 'answer'])('rechecks %s after async question lookup', async change => {
    const f = fixture();
    f.dependencies.currentQuestion.mockImplementationOnce(async () => {
      if (change === 'process') f.entry.process = { write: vi.fn() };
      if (change === 'conversation') f.state.sessionId = 'other';
      if (change === 'answer') f.state.busy = true;
      return { question: null };
    });
    expect(await f.submit(request)).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
  });

  it('uses host input bookkeeping and serializes overlapping submissions on the actual PTY', async () => {
    const f = fixture();
    const first = f.submit({ ...request, message: '첫 줄\n둘째 줄' });
    await vi.advanceTimersByTimeAsync(0);
    expect(await f.submit(request)).toBe(false);
    expect(f.process.write.mock.calls).toEqual([['\x1b[200~첫 줄\r둘째 줄\x1b[201~']]);
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await first).toBe(true);
    expect(f.process.write.mock.calls.at(-1)).toEqual(['\r']);
    expect(f.onInput).toHaveBeenCalledTimes(2);
    expect(f.listeners.size).toBe(0);
  });

  it.each([
    ['cursor move instead of a printed space', '❯\x1b[C', '⏵⏵ bypass permissions on (shift+tab to cycle)'],
    ['compact mode footer', '❯ ', '⏵⏵ bypass permissions on'],
    ['multiline status before the controls', '❯ ', '[Opus]\r\nContext 5%\r\n3 MCPs\r\n✓ ToolSearch\r\n  ⏵⏵ bypass permissions on (shift+tab to cycle)'],
    ['cursor parked after the prompt marker', '❯ ', '? for shortcuts\x1b[2;2H'],
  ])('submits a Remote Claude chat once with %s', async (_, prompt, footer) => {
    const f = fixture(), filter = new TrackedTerminalFilter(12, 90);
    Object.assign(f.entry, { aiToolId: 'claude', filter });
    const submit = createChatMessageSubmitter({ ...f.dependencies, composerReady: deliveryComposerReady });
    try {
      filter.push('──────────\r\n' + prompt + '\r\n──────────\r\n' + footer);
      expect(deliveryComposerReady(f.entry)).toBe(true);
      const sent = submit({ ...request, replaceDraft: true });
      await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS + 50);
      expect(await sent).toBe(true);
      expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
    } finally { filter.dispose(); }
  });

  it.each(['chat', 'queue'])('accepts an empty Claude branch frame from Remote %s exactly once', async mode => {
    const f = fixture(), filter = new TrackedTerminalFilter(96, 342);
    Object.assign(f.entry, { aiToolId: 'claude', filter });
    const submit = createChatMessageSubmitter({ ...f.dependencies, composerReady: deliveryComposerReady });
    try {
      const top = '─'.repeat(233) + ' 한글 대화 제목 (Branch) ─';
      filter.push('\x1b[93;1H' + top + '\r\n❯\u00a0\r\n' + '─'.repeat(342)
        + '\r\n  ⏵⏵ bypass permissions on (shift+tab to cycle)\x1b[94;3H');
      expect(deliveryComposerHasDraft(f.entry)).toBe(false);
      expect(await submit.readiness(request)).toMatchObject({ supported: true, ready: true });
      const sent = submit({ ...request, replaceDraft: mode === 'chat', queued: mode === 'queue' });
      await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS + 50);
      expect(await sent).toBe(true);
      expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
    } finally { filter.dispose(); }
  });

  it.each([
    ['──── 제목 (Branch) ─', '❯ 기존 초안', '────', '? for shortcuts', true],
    ['──── 제목 (Branch) ─', '❯ ', '────', 'Enter to confirm · Esc to cancel', false],
    ['──── 제목 (Branch) ─', '❯ ', '────', '', false],
    ['──── 제목 (Branch) ─', '❯ ', '──── 제목 (Branch) ─', '? for shortcuts', false],
    ['──── 제목 (Branch)', '❯ ', '────', '? for shortcuts', false],
    ['──── unrelated ─', '❯ ', '────', '? for shortcuts', false],
  ])('rejects a draft or unverified Claude frame (%s / %s / %s / %s)', async (top, prompt, bottom, footer, draft) => {
    const f = fixture(), filter = new TrackedTerminalFilter(12, 90);
    Object.assign(f.entry, { aiToolId: 'claude', filter });
    const submit = createChatMessageSubmitter({ ...f.dependencies, composerReady: deliveryComposerReady });
    try {
      filter.push([top, prompt, bottom, footer].join('\r\n'));
      expect(deliveryComposerHasDraft(f.entry)).toBe(draft);
      await expect(submit({ ...request, queued: true })).rejects.toMatchObject({ outcome: 'not-sent' });
      expect(f.process.write).not.toHaveBeenCalled();
    } finally { filter.dispose(); }
  });

  it.each(['ready', 'draft', 'question', 'other turn', 'other session', 'typed', 'timeout'])(
    'rechecks the Claude composer before the first Remote write (%s)', async change => {
      const f = fixture(), filter = new TrackedTerminalFilter(12, 90);
      Object.assign(f.entry, { aiToolId: 'claude', filter });
      const turn = { id: 'first' };
      f.dependencies.currentQuestion.mockImplementation(async () => ({ lifecycle: 'idle', turn, question: f.state.question }));
      const submit = createChatMessageSubmitter({ ...f.dependencies, composerReady: deliveryComposerReady });
      try {
        filter.push('──────────\r\n❯ \r\n──────────\r\n');
        const send = submit({ ...request, replaceDraft: true });
        const done = change === 'ready' ? expect(send).resolves.toBe(true)
          : expect(send).rejects.toMatchObject({ outcome: 'not-sent', reason: 'composer-not-ready' });
        await vi.advanceTimersByTimeAsync(100);
        expect(f.process.write).not.toHaveBeenCalled();
        if (change === 'draft') filter.push('\x1b[2;3H새 초안\x1b[4;1H');
        if (change === 'question') f.state.question = { async: false };
        if (change === 'other turn') turn.id = 'second';
        if (change === 'other session') f.state.sessionId = 'other';
        if (change === 'typed') f.entry.inputRevision = 12;
        if (change !== 'timeout') filter.push('  ? for shortcuts');
        await vi.advanceTimersByTimeAsync(2500);
        await done;
        expect(f.process.write.mock.calls).toEqual(change === 'ready' ? [[request.message], ['\r']] : []);
      } finally { filter.dispose(); }
    });

  it.each(['codex', 'claude'])('clears the verified %s input and waits for an empty composer before the manual send', async aiToolId => {
    const f = fixture();
    const filter = new TrackedTerminalFilter(12, 90);
    f.entry.aiToolId = aiToolId;
    f.entry.filter = filter;
    f.dependencies.composerReady = deliveryComposerReady;
    f.state.lifecycle = 'idle';
    const submit = createChatMessageSubmitter(f.dependencies);
    const separator = '────────────────────';
    const paint = (draft) => new Promise(resolve => filter.shadow.write('\x1b[2J\x1b[H' + (aiToolId === 'claude'
      ? `${separator}\r\n❯ ${draft}\r\n${separator}\r\n  ? for shortcuts`
      : `› ${draft}`), resolve));
    try {
      const painted = paint('old draft');
      await vi.advanceTimersByTimeAsync(20);
      await painted;
      const send = submit({ ...request, replaceDraft: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(f.process.write.mock.calls).toEqual([['\x03']]);
      await vi.advanceTimersByTimeAsync(150);
      expect(f.process.write.mock.calls).toEqual([['\x03']]);
      const cleared = paint('');
      await vi.advanceTimersByTimeAsync(20);
      await cleared;
      await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS + 100);
      expect(await send).toBe(true);
      expect(f.process.write.mock.calls).toEqual([['\x03'], [request.message], ['\r']]);
      expect(f.onInput).toHaveBeenCalledTimes(2);
    } finally {
      filter.dispose();
    }
  });

  it.each(['2;3', '3;7'])('prioritizes desktop chat over a multiline Codex draft with cursor at %s', async position => {
    const f = fixture();
    const filter = new TrackedTerminalFilter(12, 90);
    f.entry.filter = filter;
    const submit = createChatMessageSubmitter({
      ...f.dependencies, composerReady: deliveryComposerReady,
      currentQuestion: async () => ({ sessionId: request.sessionId, lifecycle: 'idle',
        turn: { id: f.process.write.mock.calls.length === 3 ? 'new' : 'old', at: Date.now() } }),
    });
    const paint = async (text, cursor) => {
      const done = new Promise(resolve => filter.shadow.write(
        '\x1b[2J\x1b[H────────────\r\n› ' + text + '\r\n────────────\x1b[' + cursor + 'H', resolve));
      await vi.advanceTimersByTimeAsync(20);
      await done;
    };
    try {
      await paint('기존 입력\r\n  초안', position);
      const sent = submit.desktop({ ...request, replaceDraft: true });
      await vi.advanceTimersByTimeAsync(150);
      expect(f.process.write.mock.calls).toEqual([['\x03']]);
      await paint('', '2;3');
      await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS + 150);
      expect(await sent).toBe(true);
      expect(f.process.write.mock.calls).toEqual([['\x03'], [request.message], ['\r']]);
    } finally { filter.dispose(); }
  });

  it.each(['working', 'steering', 'question', 'input-changed'])('preserves a verified draft on %s', async mode => {
    const f = fixture();
    const filter = new TrackedTerminalFilter(12, 90);
    f.entry.filter = filter;
    f.dependencies.composerReady = deliveryComposerReady;
    const prior = new Promise(resolve => filter.shadow.write('› existing draft', resolve));
    const submit = createChatMessageSubmitter(f.dependencies);
    try {
      await vi.advanceTimersByTimeAsync(20);
      await prior;
      if (mode === 'working') f.state.lifecycle = 'working';
      if (mode === 'question') f.state.question = { async: false };
      if (mode === 'input-changed') f.dependencies.currentQuestion.mockImplementationOnce(async () => {
        f.terminalSessions.write(id, 'typed later');
        return { lifecycle: 'idle' };
      });
      const send = submit({ ...request, steering: mode === 'steering', replaceDraft: true });
      if (mode === 'question') expect(await send).toBe(false);
      else await expect(send).rejects.toMatchObject({ outcome: 'not-sent' });
      expect(f.process.write.mock.calls).toEqual(mode === 'input-changed' ? [['typed later']] : []);
    } finally {
      filter.dispose();
    }
  });

  it('does not combine terminal keystrokes with a manual chat message even in the same millisecond', async () => {
    const f = fixture();
    const sent = f.submit({ ...request, replaceDraft: true });
    const rejected = expect(sent).rejects.toThrow('submission outcome unknown');
    await vi.advanceTimersByTimeAsync(0);
    const pasteTime = f.entry.lastInputAt;
    expect(f.process.write.mock.calls).toEqual([[request.message]]);
    f.terminalSessions.write(id, 'typed after paste');
    expect(f.entry.lastInputAt).toBe(pasteTime);
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    await rejected;
    expect(f.process.write.mock.calls).toEqual([[request.message], ['typed after paste']]);
  });

  it('allows steering past an async question while working output keeps repainting', async () => {
    const f = fixture();
    f.state.question = { async: true };
    const spinner = setInterval(() => { for (const listener of f.listeners) listener('working'); }, 100);
    const submitted = f.submit({ ...request, message: '중간 지시\n작업 계속', steering: true });
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await submitted).toBe(true);
    expect(f.process.write.mock.calls).toEqual([['\x1b[200~중간 지시\r작업 계속\x1b[201~'], ['\r']]);
    clearInterval(spinner);
  });

  it.each(['process', 'entry', 'conversation'])('never sends Enter when %s changes after paste', async change => {
    const f = fixture();
    const submitted = f.submit(request);
    const rejected = expect(submitted).rejects.toThrow('submission outcome unknown');
    await vi.advanceTimersByTimeAsync(0);
    if (change === 'process') f.entry.process = { write: vi.fn() };
    if (change === 'entry') f.sessions.set(id, { ...f.entry });
    if (change === 'conversation') f.state.sessionId = 'other';
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    await rejected;
    expect(f.process.write.mock.calls).toEqual([[request.message]]);
    expect(f.listeners.size).toBe(0);
  });

  it.each(['/clear', '/new next'])('requires a ready composer before local Codex %s', async message => {
    const f = fixture(); f.state.ready = false;
    expect(await f.submit({ ...request, message })).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
  });

  it.each(['ssh', 'claude'])('keeps %s slash commands on the ordinary submission path', async kind => {
    const f = fixture(); f.state.ready = false;
    if (kind === 'ssh') f.entry.ssh = {};
    else f.entry.aiToolId = kind;
    const submitted = f.submit({ ...request, message: '/clear' });
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await submitted).toBe(true);
    expect(f.dependencies.confirmReset).not.toHaveBeenCalled();
    expect(f.dependencies.onReset).not.toHaveBeenCalled();
  });

  it('publishes a reset only after the new conversation is confirmed on the same process', async () => {
    const f = fixture();
    const submitted = f.submit({ ...request, message: '/clear' });
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    expect(await submitted).toBe(true);
    expect(f.dependencies.confirmReset).toHaveBeenCalledWith({
      id, entry: f.entry, previousSessionId: 'before', isCurrent: expect.any(Function),
    });
    expect(f.dependencies.confirmReset.mock.calls[0][0].isCurrent()).toBe(true);
    expect(f.dependencies.onReset).toHaveBeenCalledExactlyOnceWith(id, f.entry, 'after');
  });

  it.each(['process replaced', 'confirmation failure'])('leaves reset caches untouched on %s', async change => {
    const f = fixture();
    f.dependencies.confirmReset.mockImplementationOnce(async () => {
      if (change === 'confirmation failure') throw Error('reset not confirmed');
      f.entry.process = { write: vi.fn() };
      return 'after';
    });
    const submitted = f.submit({ ...request, message: '/clear' });
    const rejected = expect(submitted).rejects.toThrow(change === 'confirmation failure' ? 'not confirmed' : 'outcome unknown');
    await vi.advanceTimersByTimeAsync(PTY_SUBMIT_DELAY_MS);
    await rejected;
    expect(f.dependencies.onReset).not.toHaveBeenCalled();
    expect(f.process.write.mock.calls).toEqual([['/clear'], ['\r']]);
  });
});

describe('desktop Codex delivery', () => {
  it('waits out a busy composer then writes once and verifies a fresh turn', async () => {
    const f = fixture();
    f.state.ready = false;
    f.dependencies.currentQuestion.mockImplementation(async () => ({
      sessionId: request.sessionId, turn: { id: f.process.write.mock.calls.length === 2 ? 'new' : 'old', at: Date.now() }
    }));
    const send = f.submit.desktop(request);
    await vi.advanceTimersByTimeAsync(350);
    expect(f.process.write).not.toHaveBeenCalled();
    f.state.ready = true;
    await vi.advanceTimersByTimeAsync(1500);
    expect(await send).toBe(true);
    expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
  });
  it.each(['question','typing','session','timeout'])('does not paste after a readiness conflict (%s)', async change => {
    const f = fixture();
    f.state.ready = false;
    const send = f.submit.desktop(request);
    await vi.advanceTimersByTimeAsync(100);
    if (change === 'question') f.state.question = { async: false };
    if (change === 'typing') f.entry.inputRevision = 42;
    if (change === 'session') f.state.sessionId = 'other';
    f.state.ready = change !== 'timeout';
    await vi.advanceTimersByTimeAsync(2000);
    expect(await send).toBe(false);
    expect(f.process.write).not.toHaveBeenCalled();
  });
  it('accepts an exact new submission hook in the same session', async () => {
    const f = fixture();
    let hook;
    const submit = createChatMessageSubmitter({ ...f.dependencies, latestHook: () => hook });
    const send = submit.desktop(request);
    await vi.advanceTimersByTimeAsync(600);
    hook = { session_id: request.sessionId, hook_event_name: 'UserPromptSubmit', prompt: request.message };
    await vi.advanceTimersByTimeAsync(200);
    expect(await send).toBe(true);
    expect(f.process.write).toHaveBeenCalledTimes(2);
  });
  it('never replays Enter or text on stale evidence or missing acknowledgement', async () => {
    const f = fixture();
    const hook = { session_id: request.sessionId, hook_event_name: 'UserPromptSubmit', prompt: request.message };
    const submit = createChatMessageSubmitter({ ...f.dependencies, latestHook: () => hook });
    const outcome = expect(submit.desktop(request)).rejects.toThrow(/outcome unknown/i);
    await vi.advanceTimersByTimeAsync(6000);
    await outcome;
    expect(f.process.write.mock.calls).toEqual([[request.message], ['\r']]);
  });
});
