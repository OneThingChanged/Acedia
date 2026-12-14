import { replaceRemoteImageTags } from "../../electron/shared/remote-attachments.mjs";

export function lastImageNumber(text: string, attachments: ({kind:"image"; imageNumber:number} | {kind:"pasted-file" | "text"})[]) {
  let last = 0;
  for (const a of attachments) if (a.kind === "image") last = Math.max(last, a.imageNumber);
  replaceRemoteImageTags(text, (tag, number) => {
    if (Number.isSafeInteger(number)) last = Math.max(last, number);
    return tag;
  });
  return last;
}

export function insertChatSnippet(text: string, caret: number, snippet: string) {
  const before = text.slice(0, caret), after = text.slice(caret);
  const left = before + (/\S$/.test(before) ? " " : "") + snippet + (!after || /^\S/.test(after) ? " " : "");
  return { text: left + after, caret: left.length };
}
