import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChatBlock, ConversationArtifact } from "../platform/ipcContract";
import { AssistantTurn, groupAssistantBlocks } from "./ChatView";

describe("groupAssistantBlocks", () => {
  it("requires a tool result before a proposed file diff counts as finished", () => {
    const call: ChatBlock = { role: "assistant", kind: "tool-call", name: "edit", diff: [{ type: "add", text: "new source" }] };
    const pending = groupAssistantBlocks([call])[0];
    expect(pending.kind === "tools" ? pending.tools[0].completed : false).toBeUndefined();
    expect(groupAssistantBlocks([call, { role: "tool", kind: "tool-result" }])[0]).toMatchObject({ kind: "tools", tools: [{ completed: true }] });
  });
  it("keeps tool work between the assistant text blocks where it occurred", () => {
    const blocks: ChatBlock[] = [
      { role: "assistant", kind: "text", text: "먼저 확인하겠습니다." },
      { role: "assistant", kind: "tool-call", name: "read", summary: "src/app.ts" },
      { role: "tool", kind: "tool-result", output: "file contents" },
      { role: "assistant", kind: "text", text: "확인했습니다." },
    ];

    const segments = groupAssistantBlocks(blocks);

    expect(segments.map((segment) => segment.kind)).toEqual(["block", "tools", "block"]);
    expect(segments[1]).toMatchObject({
      kind: "tools",
      tools: [{ name: "read", output: "file contents" }],
    });
  });

  it("pairs batched tool results with their calls in order", () => {
    const blocks: ChatBlock[] = [
      { role: "assistant", kind: "tool-call", name: "read", summary: "a.ts" },
      { role: "assistant", kind: "tool-call", name: "read", summary: "b.ts" },
      { role: "tool", kind: "tool-result", output: "A" },
      { role: "tool", kind: "tool-result", output: "B", isError: true },
    ];

    const segments = groupAssistantBlocks(blocks);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({
      kind: "tools",
      tools: [
        { summary: "a.ts", output: "A" },
        { summary: "b.ts", output: "B", isError: true },
      ],
    });
  });

  it("does not move a detached result across intervening narrative", () => {
    const blocks: ChatBlock[] = [
      { role: "assistant", kind: "tool-call", name: "run" },
      { role: "assistant", kind: "text", text: "중간 설명" },
      { role: "tool", kind: "tool-result", output: "late result" },
    ];

    const segments = groupAssistantBlocks(blocks);

    expect(segments.map((segment) => segment.kind)).toEqual(["tools", "block", "tools"]);
    expect(segments[2]).toMatchObject({
      kind: "tools",
      tools: [{ name: "result", output: "late result" }],
    });
  });
});

it("keeps the conversation readable while the work details are collapsed", () => {
  const run: ChatBlock[] = [
    { role: "assistant", kind: "text", text: "먼저 확인하겠습니다." },
    { role: "assistant", kind: "reasoning", text: "첫 추론 요약" },
    { role: "assistant", kind: "tool-call", name: "read" },
    { role: "tool", kind: "tool-result", output: "파일 내용" },
    { role: "assistant", kind: "reasoning", text: "두 번째 추론 요약" },
    { role: "assistant", kind: "tool-call", name: "check" },
    { role: "tool", kind: "tool-result", output: "검사 실패", isError: true },
    { role: "assistant", kind: "text", text: "확인했습니다." },
  ];

  const html = renderToStaticMarkup(<AssistantTurn run={run} files={[]} />);
  expect(html.match(/<details[^>]*>/g)).toEqual(['<details class="chat-work chat-work-tools">']);
  expect(html).toMatch(/먼저 확인하겠습니다\..*확인했습니다\..*작업 내역.*오류 1/);
  expect(html).not.toMatch(/추론 요약|파일 내용|검사 실패/);
});

it("defaults related files to a closed disclosure even when output cards fill the preview", () => {
  const files: ConversationArtifact[] = ["first.html", "second.html", "third.html", "reference.txt"].map((path, index) => ({
    path, kind: index < 3 ? "html" : "txt", size: 1024, modifiedAt: 1,
    usage: index < 3 ? "output" : "reference",
  }));
  const html = renderToStaticMarkup(<AssistantTurn run={[{ role: "assistant", kind: "text", text: "파일을 확인했습니다." }]} files={files} />);
  expect(html).toMatch(/<section class="chat-file-group chat-files-output"[^>]*>.*first\.html.*third\.html<\/span>.*<\/section>/);
  expect(html).toMatch(/<details class="chat-file-group chat-files-reference"><summary[^>]*>관련 파일 · 1<\/summary>.*파일 4개 전체 보기.*<\/details>/);
});

it("does not add an empty work details row to a reply", () => {
  const run: ChatBlock[] = [
    { role: "assistant", kind: "reasoning", text: " " },
    { role: "assistant", kind: "text", text: "안녕하세요." },
  ];
  const html = renderToStaticMarkup(<AssistantTurn run={run} files={[]} />);
  expect(html).not.toContain("<details");
});
