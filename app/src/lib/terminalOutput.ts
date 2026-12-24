import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Agent, TerminalEntry } from "../types";
import type { TerminalDataPayload, TerminalReplay } from "../platform/ipcContract";
import { invoke } from "../platform/runtime";
import { isElectronRuntime } from "../platform/electronBridge";
import { applyAgentRuntimeStatus } from "./agentActivity";
import { completeTerminalSync, deliverTerminalData } from "./terminalDelivery";

export function handleTerminalOutput(
  payload: TerminalDataPayload,
  termsRef: RefObject<Map<string, TerminalEntry>>,
  setAgents: Dispatch<SetStateAction<Agent[]>>
) {
  const id = payload.id;
  const entry = termsRef.current.get(id);
  if (entry) {
    const result = deliverTerminalData(
      entry,
      payload,
      (data) => entry.term.write(data)
    );
    if (result === "gap" && isElectronRuntime()) {
      const resync = async () => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const replay = await invoke<TerminalReplay>("attach_terminal", {
            id,
            afterSequence: entry.lastSequence,
          });
          if (termsRef.current.get(id) !== entry) {
            await invoke("detach_terminal", { id }).catch(() => {});
            return;
          }
          const syncResult = completeTerminalSync(
            entry,
            replay,
            (data) => entry.term.write(data)
          );
          if (syncResult !== "gap") return;
        }
      };
      void resync().catch(() => {});
    }
  }

  setAgents((current) => {
    const index = current.findIndex(agent => agent.id === id);
    const agent = current[index];
    if (!agent || (agent.status !== "idle" && agent.status !== "starting")) return current;
    const next = current.slice();
    next[index] = applyAgentRuntimeStatus(agent, "running");
    return next;
  });
}
