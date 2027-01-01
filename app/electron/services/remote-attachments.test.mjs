import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { crc32 } from "node:zlib";
import { afterEach, expect, it } from "vitest";
import { LocalDashboardService, RemoteDashboardService } from "./web-services.mjs";
import { remoteAttachmentType, remoteAttachmentSizeError, remoteAttachmentMaxBytes, remoteAttachmentIsText, remoteTextAttachmentExtension, remoteImageTag, replaceRemoteImageTags, remoteAttachmentMessage, shouldAttachPastedText } from "../shared/remote-attachments.mjs";

const services = [], roots = [];
afterEach(async () => {
  await Promise.all(services.splice(0).map(service => service.stop()));
  for (const root of roots.splice(0)) {
    if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir())
      || !path.basename(root).startsWith("acedia-doc-upload-")) throw Error("Unsafe upload test cleanup path");
    fs.rmSync(root, { recursive: true, maxRetries: 5, retryDelay: 100 });
  }
});

async function fixture(kind) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "acedia-doc-upload-")); roots.push(root);
  const submissions = [];
  const submitPty = async (id, message) => { submissions.push({ id, message }); return true; };
  const service = kind === "Remote" ? new RemoteDashboardService({ baseDir: root, submitPty })
    : new LocalDashboardService({ baseDir: root, defaultPort: 0, configName: "upload.json", providers: { submitPty } });
  if (kind === "Remote") { service.config.server_port = 0; service.config.owner = "upload-fixture"; }
  services.push(service);
  const { url } = await service.start();
  const auth = kind === "Remote" ? { "cf-connecting-ip": "203.0.113.10", cookie: `multiagent_remote=${service.sign("upload-fixture")}` } : {};
  const post = (route, body, origin = url) => fetch(url + route, { method: "POST",
    headers: { "content-type": "application/json", origin, ...auth }, body: JSON.stringify(body) });
  const upload = (name, bytes, type, dataType = type) => post("/api/attachment", {
    id: "fixture", name, type, data: `data:${dataType};base64,${bytes.toString("base64")}`,
  });
  return { root, url, service, post, upload, submissions };
}

// A real uncompressed ZIP, including central directory and CRC, larger than
// the image/document limit. No archiver process or browser UI is required.
function largeZip() {
  const name = Buffer.from("data.txt"), content = Buffer.alloc(9 * 1024 * 1024, 65);
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
  for (const [header, offset] of [[local, 14], [central, 16]]) {
    header.writeUInt32LE(crc32(content), offset);
    header.writeUInt32LE(content.length, offset + 4); header.writeUInt32LE(content.length, offset + 8);
    header.writeUInt16LE(name.length, offset + 12);
  }
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + content.length, 16);
  return Buffer.concat([local, name, content, central, name, end]);
}

it.each(["Remote", "Dashboard"])("%s uploads TXT, MD, HTML and a 9 MiB ZIP and delivers their original bytes to the session", async kind => {
  const f = await fixture(kind), uploaded = [];
  for (const [name, bytes, type, dataType] of [
    ["pasted-text.txt", Buffer.from("  한글🙂\r\n".repeat(1800) + "  끝\r\n"), "text/plain", "text/plain;charset=utf-8"],
    ["한글 보고서.md", Buffer.from("# 작업 보고서\n한글·이모지 ✅\r\n"), "text/plain", "text/plain;charset=utf-8"],
    ["미리 보기.HTML", Buffer.from('<!doctype html><meta charset="utf-8"><h1>결과</h1><script>throw new Error("must not execute")</script>'), ""],
    ["자료 묶음.zip", largeZip(), "application/octet-stream"],
  ]) {
    const response = await f.upload(name, bytes, type, dataType);
    expect(response.status).toBe(201);
    const item = await response.json();
    expect(item.name).toBe(name); expect(item.size).toBe(bytes.length);
    expect(path.dirname(item.path)).toBe(path.join(f.root, "remote-attachments"));
    expect(fs.readFileSync(item.path).equals(bytes)).toBe(true);
    uploaded.push(item);
  }
  expect(uploaded.map(item => item.type)).toEqual(["text/plain", "text/markdown", "text/html", "application/zip"]);
  const message = remoteAttachmentMessage("확인해줘", uploaded);
  expect(message.length).toBeLessThan(8192);
  expect(message).not.toContain("한글🙂");
  expect(message).not.toContain("첨부 이미지:");
  const request = { id: "fixture", requestId: `${Date.now()}-0123456789abcdef`, message };
  expect((await f.post("/api/session/submit", request)).status).toBe(200);
  expect((await f.post("/api/session/submit", request)).status).toBe(200);
  expect(f.submissions).toEqual([{ id: "fixture", message }]);
  for (const item of uploaded) expect(message).toContain(`"${item.path}"`);
}, 30000);

it.each(["Remote", "Dashboard"])("%s delivers JSON and text data files without changing their bytes or file extensions", async kind => {
  const f = await fixture(kind);
  const uploaded = [];
  for (const [name, bytes, type, dataType] of [
    ["환경 설정.JSON", Buffer.from('\ufeff{"이름":"검증"}\r\n'), "application/json", "application/octet-stream"],
    ["작업 내역.jsonl", Buffer.from('{"작업":"완료"}\r\n'), "", "application/json"],
    ["집계 결과.csv", Buffer.from("이름,개수\r\n값,3\r\n"), "application/vnd.ms-excel", "text/csv"],
    ["서버 설정.yaml", Buffer.from("\ufeffmode: 테스트\r\n", "utf16le"), "text/x-yaml", "application/yaml"],
  ]) {
    const response = await f.upload(name, bytes, type, dataType);
    expect(response.status).toBe(201);
    const item = await response.json();
    expect(item.name).toBe(name);
    expect(path.extname(item.path)).toBe(path.extname(name).toLowerCase());
    expect(fs.readFileSync(item.path)).toEqual(bytes);
    uploaded.push(item);
  }
  const message = remoteAttachmentMessage("", uploaded);
  expect(message).toBe(`첨부 파일:\n${uploaded.map(item => `"${item.path}"`).join("\n")}`);
  const request = { id: "fixture", requestId: `${Date.now()}-0123456789abcdef`, message };
  expect((await f.post("/api/session/submit", request)).status).toBe(200);
  expect(f.submissions).toEqual([{ id: "fixture", message }]);
  expect((await f.upload("invalid.json", Buffer.from([0xff, 0x80]), "application/json")).status).toBe(415);
  expect((await f.upload("spoof.json", Buffer.from("example"), "application/json", "text/html")).status).toBe(415);
});

it.each(["Remote", "Dashboard"])("%s delivers both image paths at their specified positions in one session submission", async kind => {
  const f = await fixture(kind);
  const image = Buffer.from("89504e470d0a1a0a", "hex");
  const first = await f.upload("첫 번째.png", image, "image/png").then(response => response.json());
  const second = await f.upload("두 번째.png", image, "image/png").then(response => response.json());
  const message = remoteAttachmentMessage("먼저 [Image2] 그리고 [Image1]을 비교해줘", [first, second]);
  const request = { id: "fixture", requestId: `${Date.now()}-0123456789abcdef`, message };
  expect((await f.post("/api/session/submit", request)).status).toBe(200);
  expect((await f.post("/api/session/submit", request)).status).toBe(200);
  expect(f.submissions).toEqual([{ id: "fixture", message: `먼저 [Image2] "${second.path}" 그리고 [Image1] "${first.path}"을 비교해줘` }]);
});

it.each(["Remote", "Dashboard"])("%s preserves BOM/empty documents and rejects invalid text, oversize files and unauthorized uploads", async kind => {
  const f = await fixture(kind);
  for (const bytes of [Buffer.alloc(0), Buffer.from("\ufeff# UTF-8 한글"), Buffer.from("\ufeff# UTF-16 한글", "utf16le")]) {
    const response = await f.upload("자료.markdown", bytes, "application/octet-stream");
    expect(response.status).toBe(201);
    expect(fs.readFileSync((await response.json()).path)).toEqual(bytes);
  }
  for (const bytes of [Buffer.from([0xff, 0x80]), Buffer.from("MZ\0binary"), Buffer.from([0xff, 0xfe, 0x41])]) {
    expect((await f.upload("fake.md", bytes, "text/markdown")).status).toBe(415);
    expect((await f.upload("fake.txt", bytes, "text/plain")).status).toBe(415);
  }
  expect((await f.upload("large.html", Buffer.alloc(8 * 1024 * 1024 + 1, 65), "text/html")).status).toBe(413);
  expect((await f.upload("payload.exe", Buffer.from("payload"), "text/html")).status).toBe(415);
  expect((await f.upload("wrong.md", Buffer.from("# test"), "text/markdown", "text/html")).status).toBe(415);
  const body = { id: "fixture", name: "file.md", type: "text/markdown", data: "data:text/markdown;base64,IyB0ZXN0" };
  expect((await f.post("/api/attachment", body, "https://attacker.invalid")).status).toBe(403);
  if (kind === "Remote") {
    const response = await fetch(f.url + "/api/attachment", { method: "POST", headers: {
      "content-type": "application/json", origin: f.url, "cf-connecting-ip": "203.0.113.10",
    }, body: JSON.stringify(body) });
    expect(response.status).toBe(401);
  }
  expect(fs.readdirSync(path.join(f.root, "remote-attachments"))).toHaveLength(3);
}, 30000);

it("uses TXT for a UTF-8-heavy paste or a paste that would exceed the remaining draft length", () => {
  expect(shouldAttachPastedText("a".repeat(4000), 4000)).toBe(false);
  expect(shouldAttachPastedText("a".repeat(4001), 4000)).toBe(true);
  expect(shouldAttachPastedText("a".repeat(1000), 999)).toBe(true);
  expect(shouldAttachPastedText("가".repeat(1400), 4000)).toBe(true);
  expect(shouldAttachPastedText("a".repeat(4096))).toBe(true);
});

it("turns the full Remote paste into a TXT attachment before the textarea truncates it", async () => {
  const source = fs.readFileSync(new URL("../remote-pwa/app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const handler = source.match(/^function handleComposerPaste\(event\) \{[\s\S]*?\n\}/m)?.[0];
  const text = "  한글🙂\r\n".repeat(1800) + "  끝\r\n";
  const attached = [];
  let prevented = false;
  const input = { maxLength: 4000, value: "원본 초안", selectionStart: 0, selectionEnd: 2 };
  const clipboard = { getData: () => text };
  const event = { currentTarget: input, clipboardData: clipboard, preventDefault() { prevented = true; } };
  vm.runInNewContext(`${handler}\nhandleComposerPaste(event);`, {
    event, File, shouldAttachPastedText,
    clipboardAttachmentFiles: () => [],
    addAttachments: files => attached.push(...files),
  });
  expect(prevented).toBe(true);
  expect(input.value).toBe("원본 초안");
  expect(attached).toHaveLength(1);
  expect(attached[0].name).toBe("pasted-text.txt");
  expect(attached[0].type).toBe("text/plain");
  expect(await attached[0].text()).toBe(text);
});

it("inserts image tags at the cursor, skips documents, and keeps the remaining tag assigned after removal", () => {
  const source = fs.readFileSync(new URL("../remote-pwa/app.js", import.meta.url), "utf8");
  const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
  const element = (name, _class, textContent = "") => ({
    tagName: name.toUpperCase(), textContent, listeners: {}, children: [],
    append(...children) { this.children.push(...children); },
    appendChild(child) { this.append(child); },
    replaceChildren() { this.children = []; },
    setAttribute() {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
  });
  const input = {
    value: "먼저 확인해줘", selectionEnd: 2, focused: false,
    setRangeText(text, start, end) {
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionEnd = start + text.length;
    },
    dispatchEvent() {},
    focus() { this.focused = true; },
  };
  const draft = [], composerAttachments = element("div");
  const context = {
    ui: { messageInput: input, composerAttachments, attachmentCount: { setAttribute() {}, toggleAttribute() {} } }, Event, crypto,
    make: element, document: { createElement: element },
    URL: { createObjectURL: file => file.name, revokeObjectURL() {} },
    selectedAgent: () => ({ id: "a" }), currentAttachments: () => draft, sessionViewMode: "chat",
    t: value => value, showToast: () => {}, captureChatScroll: () => null, restoreChatScroll: () => {},
    updateComposerSendState: () => {}, uploadAttachment: () => {},
    remoteAttachmentType, remoteAttachmentSizeError, remoteAttachmentMaxBytes, remoteAttachmentIsText,
    remoteTextAttachmentExtension, remoteImageTag, replaceRemoteImageTags,
    MAX_ATTACHMENTS: 4, ATTACHMENT_EXTENSIONS: new Map(),
  };
  vm.runInNewContext(between("function insertComposerImageTags", "function readFileDataUrl")
    + between("function attachmentFileName", "function clipboardAttachmentFiles"), context);
  const png = name => new File(["png"], name, { type: "image/png" });
  context.addAttachments([png("one.png"), new File(["{}"], "data.json"), png("two.png")]);
  expect(input.value).toBe("먼저 [Image1] [Image2] 확인해줘");
  expect(draft.map(item => item.imageNumber)).toEqual([1, null, 2]);
  composerAttachments.children[0].children.at(-1).listeners.click();
  expect(input.value).not.toContain("[Image1]");
  expect(input.value).toContain("[Image2]");
  expect(draft.at(-1).imageNumber).toBe(2);
  input.selectionEnd = input.value.length;
  composerAttachments.children.at(-1).children[1].listeners.click();
  expect(input.value).toMatch(/확인해줘 \[Image2\]$/);
  expect(input.focused).toBe(true);
});
