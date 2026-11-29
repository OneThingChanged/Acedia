import { describe, expect, it, vi } from "vitest";
import type { GroupState } from "./groupOps";
import {
  activeAgentIdForGroupState,
  canAutoFocusTerminal,
  scheduleActiveTerminalFocus,
} from "./workspaceFocus";

const state: GroupState = {
  groups: [
    {
      id: "group-1",
      layout: {
        type: "leaf",
        id: "leaf-1",
        tabs: ["survivor"],
        activeIndex: 0,
      },
    },
  ],
  activeGroupId: "group-1",
  activePath: [],
};

describe("workspace focus recovery", () => {
  it("blocks deferred terminal focus while an input or native select owns focus", () => {
    const doc = { querySelector: () => null, activeElement: { closest: () => ({}) } } as unknown as Document;
    expect(canAutoFocusTerminal(doc)).toBe(false);
    const empty = { querySelector: () => null, activeElement: null } as unknown as Document;
    expect(canAutoFocusTerminal(empty)).toBe(true);
    const overlay = { querySelector: () => ({}), activeElement: null } as unknown as Document;
    expect(canAutoFocusTerminal(overlay)).toBe(false);
  });
  it("does not steal focus when a form or modal opens during recovery", () => {
    const queued: FrameRequestCallback[] = [];
    const focus = vi.fn();
    let formOpen = false;
    let mounted = false;
    scheduleActiveTerminalFocus({
      getState: () => state,
      getTarget: () => mounted ? { focus } : null,
      shouldFocus: () => !formOpen,
      requestFrame: (callback) => queued.push(callback),
      cancelFrame: vi.fn(),
    });
    queued.shift()?.(0);
    formOpen = true;
    mounted = true;
    queued.shift()?.(16);
    expect(focus).not.toHaveBeenCalled();
    expect(queued).toHaveLength(0);
  });

  it("resolves the surviving active terminal from committed group state", () => {
    expect(activeAgentIdForGroupState(state)).toBe("survivor");
  });

  it("refocuses a reselected session only while it is still the active tab", () => {
    const queued: FrameRequestCallback[] = [];
    const focus = vi.fn();
    const getTarget = vi.fn(() => ({ focus }));
    let current = state;
    const reselect = () => scheduleActiveTerminalFocus({
      getState: () => current,
      getTarget,
      expectedAgentId: "survivor",
      requestFrame: (callback) => queued.push(callback),
      cancelFrame: vi.fn(),
    });

    reselect();
    queued.shift()?.(0);
    expect(getTarget).toHaveBeenCalledExactlyOnceWith("survivor");
    expect(focus).toHaveBeenCalledOnce();

    reselect();
    current = { ...current, activePath: null };
    queued.shift()?.(16);
    expect(getTarget).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
  });

  it("retries until the surviving terminal has mounted, then restores focus", () => {
    const queued: FrameRequestCallback[] = [];
    const focus = vi.fn();
    let lookupCount = 0;

    scheduleActiveTerminalFocus({
      getState: () => state,
      getTarget: () => (++lookupCount < 2 ? null : { focus }),
      requestFrame: (callback) => {
        queued.push(callback);
        return queued.length;
      },
      cancelFrame: vi.fn(),
    });

    queued.shift()?.(0);
    expect(focus).not.toHaveBeenCalled();
    queued.shift()?.(16);
    expect(focus).toHaveBeenCalledOnce();
  });
});
