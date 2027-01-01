import { expect, it } from "vitest";
import { remoteAttachmentMaxBytes, REMOTE_ATTACHMENT_ACCEPT, remoteAttachmentType, remoteAttachmentIsText, remoteAttachmentMessage } from "./remote-attachments.mjs";

it.each(["", "application/octet-stream", "text/plain", "text/markdown", "text/x-markdown; charset=utf-8"])(
  "recognizes Markdown reported by browsers as %j", type => {
    expect(remoteAttachmentType({ name: "한글 보고서.MD", type })).toBe("text/markdown");
    expect(remoteAttachmentType({ name: "notes.markdown", type })).toBe("text/markdown");
  });
it.each(["", "application/octet-stream", "text/plain", "text/html; charset=UTF-8"])(
  "recognizes HTML reported by browsers as %j", type => {
    expect(remoteAttachmentType({ name: "미리보기.HTML", type })).toBe("text/html");
    expect(remoteAttachmentType({ name: "page.htm", type })).toBe("text/html");
  });
it.each(["", "application/octet-stream", "text/plain; charset=utf-8"])("recognizes TXT reported as %j", type => {
  expect(remoteAttachmentType({ name: "한글 노트.TXT", type })).toBe("text/plain");
});
it("uses the shared file picker extensions and MIME aliases for text documents", () => {
  const accept = REMOTE_ATTACHMENT_ACCEPT.split(",");
  for (const [extension, browserType, type] of [
    [".JSON", "application/json; charset=utf-8", "application/json"],
    [".jsonc", "", "application/json"],
    [".jsonl", "application/json", "application/x-ndjson"],
    [".ndjson", "application/octet-stream", "application/x-ndjson"],
    [".csv", "application/vnd.ms-excel", "text/csv"],
    [".tsv", "text/plain", "text/tab-separated-values"],
    [".yaml", "text/x-yaml", "application/yaml"],
    [".toml", "", "application/toml"],
    [".xml", "text/xml", "application/xml"],
    [".log", "", "text/plain"],
    [".conf", "application/x-ini", "text/plain"],
  ]) {
    expect(accept).toContain(extension.toLowerCase());
    expect(accept).toContain(type);
    expect(remoteAttachmentType({ name: `자료${extension}`, type: browserType })).toBe(type);
    expect(remoteAttachmentIsText(type)).toBe(true);
  }
});
it("recognizes generic mobile photo files without overriding a conflicting MIME type", () => {
  expect(remoteAttachmentType({ name: "DCIM_1.JPG", type: "application/octet-stream" })).toBe("image/jpeg");
  expect(remoteAttachmentType({ name: "Screenshot.png", type: "" })).toBe("image/png");
  expect(remoteAttachmentType({ name: "photo.jpg", type: "text/html" })).toBe("");
});
it("does not accept an unsupported extension or mismatched document MIME", () => {
  expect(remoteAttachmentType({ name: "payload.exe", type: "text/html" })).toBe("");
  expect(remoteAttachmentType({ name: "notes.md", type: "text/html" })).toBe("");
  expect(remoteAttachmentType({ name: "payload.txt", type: "text/html" })).toBe("");
  expect(remoteAttachmentType({ name: "payload.json", type: "application/xml" })).toBe("");
  expect(remoteAttachmentType({ name: "payload.json.exe", type: "application/json" })).toBe("");
});
it("sends documents and archives as file paths alongside image paths, omitting failed uploads", () => {
  const attachments = [
    { path: "C:/자료/보고서.md", type: "text/markdown" },
    { path: "C:/자료/페이지.html", type: "text/html" },
    { path: "C:/자료/묶음.zip", type: "application/zip" },
    { path: "C:/자료/화면.png", type: "image/png" },
    { path: "C:/자료/실패.md", type: "text/markdown", error: "failed" },
  ];
  expect(remoteAttachmentMessage("확인해줘", attachments)).toBe('확인해줘\n\n[Image1] "C:/자료/화면.png"\n\n첨부 파일:\n"C:/자료/보고서.md"\n"C:/자료/페이지.html"\n"C:/자료/묶음.zip"');
  expect(remoteAttachmentMessage("", attachments.slice(0, 1))).toBe('첨부 파일:\n"C:/자료/보고서.md"');
});

it("resolves tags at their first position and keeps image numbers stable after removing an attachment", () => {
  const attachments = [
    { imageNumber: 1, path: 'C:/첫 장.png', type: 'image/png' },
    { path: 'C:/별도 문서.json', type: 'application/json' },
    { imageNumber: 3, path: 'C:/세 번째.jpg', type: 'image/jpeg' },
    { imageNumber: 4, path: 'C:/추가.webp', type: 'image/webp' },
  ];
  expect(remoteAttachmentMessage('먼저 [Image #3] 그리고 [Image1]을 비교, [Image1]은 참고. [Image2]는 설명용.', attachments)).toBe(
    '먼저 [Image #3] "C:/세 번째.jpg" 그리고 [Image1] "C:/첫 장.png"을 비교, [Image1]은 참고. [Image2]는 설명용.\n\n[Image4] "C:/추가.webp"\n\n첨부 파일:\n"C:/별도 문서.json"');
  expect(remoteAttachmentMessage('', [attachments[0]])).toBe('[Image1] "C:/첫 장.png"');
  expect(remoteAttachmentMessage('[Image1]은 지난번 예시', [])).toBe('[Image1]은 지난번 예시');
});

it('accepts dropped GIF files with generic MIME and keeps the server path inline', () => {
  for (const type of ['', 'application/octet-stream', 'image/gif'])
    expect(remoteAttachmentType({ name: 'animation.GIF', type })).toBe('image/gif');
  expect(remoteAttachmentMaxBytes('image/gif')).toBe(25 * 1024 * 1024);
  expect(remoteAttachmentMaxBytes('image/png')).toBe(8 * 1024 * 1024);
  expect(remoteAttachmentMessage('a [Image1] b', [{ type: 'image/gif', path: 'C:/uploads/clip.gif' }]))
    .toBe('a [Image1] "C:/uploads/clip.gif" (GIF) b');
});
