import { describe, expect, it, vi } from "vitest";
import {
  preparePtySubmission,
  PTY_SUBMIT_DELAY_MS,
  PTY_SUBMIT_QUIET_MS,
  PTY_SUBMIT_TIMEOUT_MS,
  PTY_DRAFT_TIMEOUT_MS,
  submitPtyMessage,
} from "./pty-submit.mjs";

describe("PTY message submission", () => {
  it('submits one single-line message even while an idle footer keeps repainting', async () => {
    let clock = 0, listener;
    const writes = [];
    await submitPtyMessage({
      ptyProcess: { write: value => writes.push({ value, at: clock }), onData: fn => { listener = fn; return { dispose() {} }; } },
      message: '옷 머리카락은 보디 모션만 관여하고 그외부분은 물리쪽에 맡기고 신경쓰지말자',
      now: () => clock, wait: async ms => { clock += ms; listener('footer repaint'); },
    });
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual({ value: '\r', at: PTY_SUBMIT_DELAY_MS });
  });
  it("submits steering once after the safe delay even when a working spinner keeps repainting", async () => {
    let clock = 0, listener;
    const writes = [];
    await submitPtyMessage({
      ptyProcess: { write: value => writes.push({ value, at: clock }), onData: fn => { listener = fn; return { dispose() {} }; } },
      message: "중간 지시\n현재 작업 계속", waitForOutputQuiet: false,
      now: () => clock, wait: async ms => { clock += ms; listener("working spinner"); },
    });
    expect(writes.map(value => value.at)).toEqual([0, PTY_SUBMIT_DELAY_MS]);
    expect(writes[1].value).toBe("\r");
  });
  it("records activity through the host write callback while still locking the real PTY", async () => {
    let clock = 0, release;
    const ptyProcess = { write: vi.fn() };
    const writeInput = vi.fn();
    const first = submitPtyMessage({ ptyProcess, message: "두 줄\n지시", writeInput,
      now: () => clock, wait: ms => new Promise(resolve => { release = () => { clock += ms; resolve(); }; }) });
    expect(await submitPtyMessage({ ptyProcess, message: "겹친 요청" })).toBe(false);
    release(); expect(await first).toBe(true);
    expect(writeInput.mock.calls).toEqual([["\x1b[200~두 줄\r지시\x1b[201~"], ["\r"]]);
    expect(ptyProcess.write).not.toHaveBeenCalled();
  });
  it('keeps the submission locked until a new conversation is confirmed', async () => {
    let clock = 0, sessionId = 'before';
    const writes = [], ptyProcess = { write: value => writes.push(value) };
    await submitPtyMessage({ ptyProcess, message: '/clear', now: () => clock,
      confirm: () => sessionId === 'after', wait: async ms => {
        clock += ms;
        if (writes.includes('\r')) {
          expect(await submitPtyMessage({ ptyProcess, message: 'other' })).toBe(false);
          if (clock >= 700) sessionId = 'after';
        }
      } });
    expect(writes).toEqual(['/clear', '\r']);
    expect(sessionId).toBe('after');
  });
  it('reports an unconfirmed reset as uncertain without sending another Enter', async () => {
    let clock = 0;
    const writes = [];
    await expect(submitPtyMessage({ ptyProcess: { write: s => writes.push(s) }, message: '/clear',
      confirm: () => false, confirmTimeoutMs: 300, now: () => clock, wait: async ms => { clock += ms; } }))
      .rejects.toThrow('reset was not confirmed');
    expect(writes).toEqual(['/clear', '\r']);
  });
  it("leaves manually entered Unicode intact between bracketed paste controls", async () => {
    const writes = [];
    await submitPtyMessage({ ptyProcess: { write: s => writes.push(s) }, message: 'A·→🚀\n한',
      wait: async () => {} });
    expect(writes).toEqual(['\x1b[200~A·→🚀\r한\x1b[201~', '\r']);
  });
  it("keeps a single-line message as ordinary terminal input", () => {
    expect(preparePtySubmission("상태 확인해줘")).toBe("상태 확인해줘");
  });

  it("wraps an image-tagged multiline message as one bracketed paste", () => {
    const message = [
      "이 이미지 확인해줘",
      "",
      "첨부 이미지:",
      '"C:\\Users\\tester\\App Data\\remote-attachments\\한글 이미지.png"',
      '"C:\\Users\\tester\\App Data\\remote-attachments\\second.jpg"',
    ].join("\r\n");

    expect(preparePtySubmission(message)).toBe(
      "\x1b[200~이 이미지 확인해줘\r\r첨부 이미지:\r"
      + '"C:\\Users\\tester\\App Data\\remote-attachments\\한글 이미지.png"\r'
      + '"C:\\Users\\tester\\App Data\\remote-attachments\\second.jpg"\x1b[201~',
    );
  });

  it("closes the paste before sending Enter as a separate write", async () => {
    const writes = [];
    let clock = 0;
    const wait = vi.fn(async ms => { clock += ms; });
    const accepted = await submitPtyMessage({
      ptyProcess: { write: (value) => writes.push(value) },
      message: "설명\n\n첨부 이미지:\n\"C:\\capture.png\"",
      wait,
      now: () => clock,
    });

    expect(accepted).toBe(true);
    expect(wait).toHaveBeenCalledWith(PTY_SUBMIT_DELAY_MS);
    expect(writes).toEqual([
      "\x1b[200~설명\r\r첨부 이미지:\r\"C:\\capture.png\"\x1b[201~",
      "\r",
    ]);
  });

  it("submits a silent single-line prompt after the safe delay", async () => {
    let clock = 0;
    const writes = [];
    const accepted = await submitPtyMessage({
      ptyProcess: {
        write: (value) => writes.push({ value, at: clock }),
        onData: () => ({ dispose() {} }),
      },
      message: "docs 폴더 읽어볼래?",
      wait: async (ms) => { clock += ms; },
      now: () => clock,
    });
    expect(accepted).toBe(true);
    expect(writes).toEqual([
      { value: "docs 폴더 읽어볼래?", at: 0 },
      { value: "\r", at: PTY_SUBMIT_DELAY_MS },
    ]);
  });

  it("rejects a stale target before writing anything", async () => {
    const write = vi.fn();
    const accepted = await submitPtyMessage({
      ptyProcess: { write },
      message: "설명\n첨부 이미지",
      isCurrent: () => false,
      wait: async () => {},
    });

    expect(accepted).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
  it('sends Enter only after the full handoff draft has been visible past the paste-burst window', async () => {
    let clock = 0;
    const writes = [];
    await submitPtyMessage({
      ptyProcess: { write: value => writes.push({ value, at: clock }) },
      message: 'Acedia inbox reference', draftReady: () => clock >= 1550,
      now: () => clock, wait: async ms => { clock += ms; },
    });
    expect(writes).toEqual([{ value: 'Acedia inbox reference', at: 0 }, { value: '\r', at: 1550 + PTY_SUBMIT_QUIET_MS }]);
  });

  it('does not submit a draft that stays incomplete or changes before Enter', async () => {
    for (const changes of [false, true]) {
      let clock = 0;
      const write = vi.fn();
      await expect(submitPtyMessage({
        ptyProcess: { write }, message: 'Acedia inbox reference',
        draftReady: () => changes && clock >= 500 && clock < 600,
        isCurrent: () => !changes || clock < 600,
        now: () => clock, wait: async ms => { clock += ms; },
      })).rejects.toThrow('handoff draft could not be verified');
      expect(clock).toBe(changes ? 600 : PTY_DRAFT_TIMEOUT_MS);
      expect(write).toHaveBeenCalledExactlyOnceWith('Acedia inbox reference');
    }
  });
  it("crosses the Windows paste-burst Enter suppression window", async () => {
    let clock = 0, pasteAt = 0, submitted = 0, insertedNewlines = 0;
    await submitPtyMessage({
      ptyProcess: { write(value) {
        if (value !== '\r') pasteAt = clock;
        else if (clock - pasteAt <= 120) insertedNewlines++;
        else submitted++;
      } },
      message: '이미지 확인\n첨부 이미지:\n"C:\\test image.png"',
      wait: async ms => { clock += ms; }, now: () => clock,
    });
    expect(submitted).toBe(1);
    expect(insertedNewlines).toBe(0);
  });
  it("waits for delayed ConPTY output to settle before sending exactly one Enter", async () => {
    let clock = 0, listener;
    const writes = [], dispose = vi.fn();
    const wait = vi.fn(async ms => {
      clock += ms;
      if (clock === PTY_SUBMIT_DELAY_MS) listener('late paste render');
    });
    await submitPtyMessage({
      ptyProcess: { write: value => writes.push({value,at:clock}), onData: fn => { listener = fn; return {dispose}; } },
      message: '첨부 이미지:\n"C:\\한글 이미지.png"', wait, now: () => clock,
    });
    expect(writes.filter(w => w.value === '\r')).toEqual([{value:'\r',at:PTY_SUBMIT_DELAY_MS + PTY_SUBMIT_QUIET_MS}]);
    expect(dispose).toHaveBeenCalledOnce();
  });
  it("keeps post-paste target loss uncertain instead of allowing the text to be replayed", async () => {
    let current = true, clock = 0;
    const write = vi.fn();
    await expect(submitPtyMessage({
      ptyProcess: {write}, message:'hello', isCurrent: () => current,
      wait: async ms => {clock += ms; current = false;}, now: () => clock,
    })).rejects.toThrow('outcome unknown');
    expect(write).toHaveBeenCalledExactlyOnceWith('hello');
  });
  it("stops an unsettled paste without blindly retrying Enter", async () => {
    let clock = 0, listener;
    const write = vi.fn(), dispose = vi.fn();
    await expect(submitPtyMessage({
      ptyProcess:{write,onData:fn=>{listener=fn;return {dispose};}}, message:'image\npath',
      wait:async ms=>{clock+=ms;listener('still rendering');},now:()=>clock,
    })).rejects.toThrow('outcome unknown');
    expect(clock).toBe(PTY_SUBMIT_TIMEOUT_MS);
    expect(write).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledOnce();
  });
  it("does not interleave two composer messages on one PTY", async () => {
    let release, clock = 0;
    const write = vi.fn(), ptyProcess = {write};
    const first = submitPtyMessage({ptyProcess,message:'first',now:()=>clock,
      wait:ms=>new Promise(resolve=>{release=()=>{clock+=ms;resolve();};})});
    expect(await submitPtyMessage({ptyProcess,message:'second'})).toBe(false);
    release(); expect(await first).toBe(true);
    expect(write.mock.calls).toEqual([['first'],['\r']]);
  });
  it("does not mistake a delayed or nonresponsive terminal for a settled paste", async () => {
    let clock=0;
    const write=vi.fn();
    await expect(submitPtyMessage({ptyProcess:{write,onData:()=>({dispose(){}})},message:'image\npath',
      now:()=>clock,wait:async ms=>{clock+=ms;},
    })).rejects.toThrow('outcome unknown');
    expect(clock).toBe(PTY_SUBMIT_TIMEOUT_MS);
    expect(write).toHaveBeenCalledTimes(1);
  });
});

it('allows a fully visible multiline draft through continuous footer redraws', async () => {
  let clock = 0, output;
  const write = vi.fn();
  await submitPtyMessage({ ptyProcess: { write, onData(fn) { output = fn; } }, message: '1.\n2.',
    now: () => clock, wait: async ms => { clock += ms; output(); }, settledDraft: () => clock >= 750 });
  expect(clock).toBe(1000);
  expect(write.mock.calls).toEqual([[preparePtySubmission('1.\n2.')], ['\r']]);
});
