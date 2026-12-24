import { selectedAccountId } from "../services/provider-accounts.mjs";

export function createSessionResolutionHandlers({
  sessionService,
  accountBindings,
  accountSwitches,
  accountTranscriptRoot,
  accountsForTool,
  ptys,
  agentSessionIds,
  agentTranscripts,
  agentTranscriptTool,
  transcriptMissUntil,
  resolveClineSession,
}) {
  return {
    async resolve_cli_session(args) {
      if (args.aiToolId === "agy") return sessionService.resolveAntigravity({
        agentId: args.agentId, folder: args.folder, preferredSessionId: args.preferredSessionId,
      });
      const previousBinding = accountBindings.get(args.agentId);
      if (accountSwitches.has(args.agentId) || (previousBinding &&
          (previousBinding.toolId !== args.aiToolId || previousBinding.accountId !== selectedAccountId(args)))) {
        throw new Error("계정 선택이 변경되었습니다. 세션을 다시 열어 주세요.");
      }
      const sessionId = await (args.strictExact ? sessionService.resolveExact.bind(sessionService) : sessionService.resolve.bind(sessionService))({
        aiToolId: args.aiToolId,
        folder: args.folder,
        preferredSessionId: args.preferredSessionId,
        transcriptRoot: accountTranscriptRoot(args.aiToolId, selectedAccountId(args)),
        agentId: args.agentId,
        // Automatic startup must not attach a different agent's newest
        // conversation merely because both agents share the same folder.
        allowFolderFallback: false,
      });
      accountsForTool(args.aiToolId)?.home(selectedAccountId(args));
      if (accountBindings.get(args.agentId) !== previousBinding || accountSwitches.has(args.agentId)) {
        throw new Error("계정 선택이 변경되었습니다. 세션을 다시 열어 주세요.");
      }
      if (args.agentId && accountsForTool(args.aiToolId) && !ptys.has(args.agentId)) {
        accountBindings.set(args.agentId, { toolId: args.aiToolId, accountId: selectedAccountId(args), sessionId });
        agentSessionIds.delete(args.agentId);
        agentTranscripts.delete(args.agentId);
        agentTranscriptTool.delete(args.agentId);
        transcriptMissUntil.delete(args.agentId);
      }
      return sessionId;
    },
    resolve_cline_session(args) {
      return resolveClineSession(args.folder);
    },
    relink_cli_session(args) {
      return sessionService.resolve({
        aiToolId: args.aiToolId,
        folder: args.folder,
        preferredSessionId: null,
        transcriptRoot: accountTranscriptRoot(args.aiToolId, selectedAccountId(args)),
        agentId: args.agentId,
        allowFolderFallback: true,
      });
    },
  };
}
