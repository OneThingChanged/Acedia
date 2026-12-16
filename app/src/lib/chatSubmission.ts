import type { ChatBlock } from "../platform/ipcContract";

export type ChatFailure = {
  text: string;
  editable: string;
  notSent: boolean;
  conversationId?: string;
  after?: number;
};

export function sameSubmission(a: string, b: string) {
  const normalize = (value: string) => value.replace(/\r\n?/g, "\n").trim();
  return normalize(a) === normalize(b);
}

export function hasSubmissionReceipt(failure: ChatFailure, conversationId: string | undefined, blocks: ChatBlock[]) {
  const { after } = failure;
  if (failure.notSent || !conversationId || conversationId !== failure.conversationId || after === undefined) return false;
  return blocks.some(block => block.role === "user" && block.kind === "text" && !block.sessionMessage &&
    block.sequence !== undefined && block.sequence > after && sameSubmission(block.text ?? "", failure.text));
}
