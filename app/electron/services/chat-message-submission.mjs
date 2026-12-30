import { submitPtyMessage } from './pty-submit.mjs';
import { codexDeliveryDraftReady, clearDeliveryDraft, deliveryComposerHasDraft } from './session-delivery.mjs';

const composerNotReady = () => Object.assign(
  new Error('Terminal input is not empty or ready; check the terminal before sending again. Nothing sent.'),
  { outcome: 'not-sent', reason: 'composer-not-ready', statusCode: 409 },
);

// Coordinate conversation and question ownership before touching a PTY. Keep
// paste timing and serialization in submitPtyMessage, and Electron events and
// transcript caches in the caller.
export function createChatMessageSubmitter({
  terminalSessions, isClosing, questionResponder, currentQuestion, getSessionId,
  latestHook = () => null, composerReady, modelChanging = () => false, cancelRetry, confirmReset, onReset,
}) {
  const accepted = new WeakMap();
  const awaitingTurn = (entry, current) => {
    const prior = accepted.get(entry);
    if (!prior) return false;
    const conversationId = getSessionId(entry.id);
    if (prior.sessionId && conversationId && prior.sessionId !== conversationId) { accepted.delete(entry); return false; }
    if (current?.turn?.id && current.turn.id !== prior.turnId) { accepted.delete(entry); return false; }
    if (current?.lifecycle === 'working') prior.sawWorking = true;
    else if (prior.sawWorking && current?.lifecycle === 'idle') { accepted.delete(entry); return false; }
    return true;
  };
  const readiness = async ({ id, sessionId }) => {
    const entry = terminalSessions.get(id), conversationId = getSessionId(id) || null;
    const base = { id, conversationId, supported: ['codex', 'claude'].includes(entry?.aiToolId) && !entry.ssh, active: !!entry?.process, ready: false };
    if (!entry?.process || isClosing()) return { ...base, reason: 'inactive' };
    if (sessionId && conversationId && sessionId !== conversationId) return { ...base, reason: 'conversation-changed' };
    if (!base.supported) return { ...base, reason: 'unsupported' };
    if (entry.aiToolId === 'claude' && sessionId && !conversationId) return { ...base, reason: 'session-starting' };
    const process = entry.process, revision = entry.inputRevision, current = await currentQuestion(id);
    if (terminalSessions.get(id) !== entry || entry.process !== process || (getSessionId(id) || null) !== conversationId) return { ...base, reason: 'session-changed' };
    if (entry.inputRevision !== revision || isClosing()) return { ...base, reason: 'composer-not-ready' };
    if (current?.sessionId && conversationId && current.sessionId !== conversationId) return { ...base, reason: 'conversation-changed' };
    if (questionResponder.isBusy(id) || current?.question && !current.question.async) return { ...base, reason: 'question-pending' };
    if (modelChanging(id) || awaitingTurn(entry, current)) return { ...base, reason: 'awaiting-turn' };
    if (current?.lifecycle === 'working') return { ...base, reason: 'working' };
    // An empty frame alone doesn't supersede a busy badge during startup.
    if (entry.aiToolId === 'claude') base.idleConfirmed = current?.lifecycle === 'idle' && !current.resumedHistory;
    return composerReady(entry, { allowWorking: false }) ? { ...base, ready: true, reason: 'ready' }
      : { ...base, reason: 'composer-not-ready' };
  };
  const submit = async ({ id, sessionId, message, steering, replaceDraft, queued }, desktop = false) => {
    const entry = terminalSessions.get(id);
    if (!entry?.process || isClosing()) return false;
    const claudeQueue = queued === true && !entry.ssh && entry.aiToolId === 'claude';
    if (queued && !claudeQueue) return false;
    if (questionResponder.isBusy(id)) {
      if (claudeQueue) throw composerNotReady();
      return false;
    }
    const process = entry.process;
    let inputRevision = entry.inputRevision;
    const conversationId = () => getSessionId(id);
    const previousSessionId = conversationId();
    const sameConversation = () => !sessionId || (!claudeQueue && !conversationId()) || conversationId() === sessionId;
    const sameProcess = () => terminalSessions.get(id) === entry && entry.process === process;
    const isCurrent = () => sameProcess() && sameConversation() && !modelChanging(id);
    let current = await currentQuestion(id), pending = current?.question;
    if (!isCurrent()) return false;
    if (!claudeQueue && ((pending && !pending.async) || questionResponder.isBusy(id))) return false;
    const localCodex = !entry.ssh && entry.aiToolId === 'codex';
    const localClaude = !entry.ssh && entry.aiToolId === 'claude';
    const resetting = localCodex && /^\/(?:clear|new)(?:\s|$)/.test(message.trim());
    const canReplaceDraft = replaceDraft === true && (localCodex || localClaude) && !steering
      && !pending && current?.lifecycle !== 'working';
    const sameInput = () => entry.inputRevision === inputRevision && !isClosing() && !questionResponder.isBusy(id);
    const ownsInput = () => isCurrent() && sameInput() && (!previousSessionId || conversationId() === previousSessionId);
    // The PWA's read-only probe may be stale by the time POST reaches the
    // PTY. A reservation never owns a draft or permission to interrupt work.
    if (claudeQueue && (replaceDraft || steering || !ownsInput() || pending || current?.lifecycle === 'working'
      || (current?.sessionId && conversationId() && current.sessionId !== conversationId())
      || awaitingTurn(entry, current) || !composerReady(entry, { allowWorking: false }))) throw composerNotReady();
    const ready = (allowDraft = false) => composerReady(entry, { allowWorking: steering === true && !resetting })
      || (allowDraft && sameInput() && deliveryComposerHasDraft(entry));
    const blocked = () => (localCodex && !steering && !resetting && awaitingTurn(entry, current))
      || ((localCodex || localClaude && (steering === true || replaceDraft === true)) && !ready(canReplaceDraft));
    const retryCodex = desktop && localCodex && !steering && !resetting;
    const retryClaude = localClaude && canReplaceDraft && blocked();
    if (retryClaude || (retryCodex && blocked())) {
      // Only retry readiness, never the write. Do not clear a draft that
      // appeared while waiting or cross a turn, question or process change.
      const notReady = () => {
        if (desktop) return false;
        throw composerNotReady();
      };
      if (!ownsInput() || pending || current?.lifecycle === 'working') return notReady();
      const turn = current?.turn?.id;
      for (const delay of [250, 500, 1000]) {
        await new Promise(resolve => setTimeout(resolve, delay));
        if (!ownsInput() || conversationId() !== previousSessionId) return notReady();
        current = await currentQuestion(id);
        pending = current?.question;
        if (!ownsInput() || conversationId() !== previousSessionId || pending ||
          current?.lifecycle === 'working' || current?.turn?.id !== turn) return notReady();
        if (retryClaude && deliveryComposerHasDraft(entry)) return notReady();
        if ((!retryCodex || !awaitingTurn(entry, current)) && ready()) break;
      }
      if (!ready()) return notReady();
    }
    if (blocked()) {
      // Check the live composer before *any* paste, including explicit retries.
      // A previous timed-out request or terminal draft must not be concatenated.
      if (resetting || desktop) return false;
      throw composerNotReady();
    }
    cancelRetry(id);
    const verifyTurn = desktop && localCodex && !steering && !message.trim().startsWith('/');
    const normalize = text => text.replace(/\r\n?/g, '\n').trim();
    let beforeEnter, enterAt, nextRead = 0;
    const sent = await submitPtyMessage({
      ptyProcess: process, message,
      isCurrent: claudeQueue || canReplaceDraft || (desktop && localCodex && !resetting) ? ownsInput : isCurrent,
      settledDraft: desktop && localCodex && !steering && !resetting
        ? () => ownsInput() && codexDeliveryDraftReady(entry, message) : null,
      waitForOutputQuiet: !steering,
      writeInput: value => {
        if (verifyTurn && value === '\r') { beforeEnter = latestHook(id); enterAt = Date.now(); }
        terminalSessions.write(id, value);
        inputRevision = entry.inputRevision;
      },
      ...(canReplaceDraft ? { prepareInput: async () => {
        // A repaint retry never grants permission to clear a newly visible draft.
        if (retryClaude) {
          if (!ownsInput() || !ready()) throw composerNotReady();
          return true;
        }
        const cleared = await clearDeliveryDraft(entry, {
          isCurrent: () => isCurrent() && sameInput() && conversationId() === previousSessionId,
          ready,
        });
        if (!cleared) throw composerNotReady();
        return true;
      } } : {}),
      ...(verifyTurn ? { confirmTimeoutMs: 5000, confirm: async () => {
        if (!ownsInput()) throw new Error('Terminal changed after Enter; submission outcome unknown.');
        const hook = latestHook(id);
        if (hook && hook !== beforeEnter && hook.hook_event_name === 'UserPromptSubmit'
          && hook.session_id && hook.session_id === conversationId() && typeof hook.prompt === 'string'
          && hook.prompt.length < 500 && normalize(hook.prompt) === normalize(message)) return true;
        // Long prompts can be truncated by the hook. Check the new native
        // turn instead of matching a prefix or repeating the paste/Enter.
        if (Date.now() < nextRead) return false;
        nextRead = Date.now() + 350;
        const live = await currentQuestion(id);
        return !!(ownsInput() && live?.sessionId && live.sessionId === conversationId()
          && live.turn?.id && live.turn.at >= enterAt && live.turn.id !== current?.turn?.id);
      } } : {}),
      ...(resetting ? { confirm: async () => {
        // A reset intentionally changes the conversation, but must still be
        // confirmed against the exact process that received the command.
        const nextId = await confirmReset({ id, entry, previousSessionId, isCurrent: sameProcess });
        if (!sameProcess()) throw new Error('Terminal changed; submission outcome unknown.');
        onReset(id, entry, nextId);
        return true;
      } } : {}),
    });
    if (sent && !steering && (localCodex || (localClaude && !desktop))) {
      if (/^\//.test(message.trim()) || (localClaude && message.trim().startsWith('!'))) accepted.delete(entry);
      else accepted.set(entry, { sessionId: getSessionId(id) || previousSessionId, turnId: current?.turn?.id || null, sawWorking: false });
    }
    return sent;
  };
  submit.desktop = async args => {
    try { return await submit(args, true); }
    catch (error) {
      if (error?.outcome === 'not-sent') return false;
      throw error;
    }
  };
  submit.readiness = readiness;
  submit.reset = id => { const entry = terminalSessions.get(id); if (entry) accepted.delete(entry); };
  return submit;
}
