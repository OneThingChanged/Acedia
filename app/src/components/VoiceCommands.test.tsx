import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { VoiceCommands } from "./VoiceCommands";

const hooks = vi.hoisted(() => ({ cleanup: [] as Array<() => void>, createDictation: vi.fn() }));
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) hooks.cleanup.push(cleanup);
  },
}));
vi.mock("../../electron/remote-pwa/dictation.js", () => ({ createDictation: hooks.createDictation }));
vi.mock("../hooks/useNativeViewOcclusion", () => ({ useNativeViewOcclusion: vi.fn() }));

afterEach(() => {
  for (const cleanup of hooks.cleanup.splice(0)) cleanup();
  vi.unstubAllGlobals();
});

it("leaves Alt+V and Alt+Shift+V available to the focused terminal", () => {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { querySelector: () => null }));
  const html = renderToStaticMarkup(<VoiceCommands agents={[]} projects={[]} apply={vi.fn()} />);
  expect(html).toContain("명령 녹음");
  expect(html).not.toContain("Alt+");
  const terminal = vi.fn();
  window.addEventListener("keydown", terminal);
  for (const shiftKey of [false, true]) {
    const event = Object.assign(new Event("keydown", { cancelable: true }), { code: "KeyV", altKey: true, shiftKey });
    expect(window.dispatchEvent(event)).toBe(true);
  }
  expect(terminal).toHaveBeenCalledTimes(2);
  expect(hooks.createDictation).not.toHaveBeenCalled();
});
