import type { ChatDiffLine } from "../platform/ipcContract";
import type { ReactNode } from "react";

export type DiffReviewLine = { index: number; line: ChatDiffLine; oldLine?: number; newLine?: number };

export function ChatDiff({ diff, review }: { diff: ChatDiffLine[]; review?: (line: DiffReviewLine) => ReactNode }) {
  let oldLine: number | undefined, newLine: number | undefined;
  return <div className="chat-diff">{diff.map((line, index) => {
    const header = line.type === "meta" ? /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line.text) : null;
    if (line.type === "meta" && line.text.startsWith("@@")) {
      oldLine = header ? Number(header[1]) : undefined;
      newLine = header ? Number(header[2]) : undefined;
    }
    const location = { index, line, oldLine: line.type === "add" ? undefined : oldLine, newLine: line.type === "del" ? undefined : newLine };
    if (oldLine !== undefined && (line.type === "del" || line.type === "context")) oldLine++;
    if (newLine !== undefined && (line.type === "add" || line.type === "context")) newLine++;
    return <div key={index} className={`chat-diff-line ${line.type}`}>
      <span className="chat-diff-gutter">{line.type === "add" ? "+" : line.type === "del" ? "-" : " "}</span>{line.text || " "}
      {review && (line.type === "add" || line.type === "del") && review(location)}
    </div>;
  })}</div>;
}
