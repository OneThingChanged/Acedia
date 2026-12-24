// Keep an explicitly confirmed voice draft through the transition into chat mode.
const drafts = new Map<string, string>();

export function stageVoiceDraft(id: string, message: string) {
  const previous = drafts.get(id);
  drafts.set(id, previous ? previous + '\n\n' + message : message);
  window.dispatchEvent(new Event("acedia:voice-pending"));
}

export function consumeVoiceDraft(id: string) {
  const message = drafts.get(id);
  drafts.delete(id);
  return message;
}
