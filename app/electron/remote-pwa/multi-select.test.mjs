import fs from "node:fs";
import vm from "node:vm";
import { expect, it, vi } from "vitest";
import * as shared from "../shared/remote-attachments.mjs";

const source = fs.readFileSync(new URL("./app.js", import.meta.url), "utf8");
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const photo = name => new File(["image"], name, { type: "image/jpeg" });

function picker() {
  const control = () => ({ click: vi.fn(), addEventListener(type, listener) { this[type] = listener; } });
  const ui = {
    photoButton: control(), photoInput: control(), attachmentButton: control(), attachmentInput: control(),
    messageInput: { value: "" },
  };
  const agent = { id: "session-1" };
  const draft = [];
  const scope = {
    ...shared, ui, selectedAgent: () => agent, currentAttachments: () => draft,
    sessionViewMode: "chat", MAX_ATTACHMENTS: shared.MAX_REMOTE_ATTACHMENTS, crypto,
    showToast: vi.fn(), t: key => key, URL: { createObjectURL: file => file.name },
    uploadAttachment: vi.fn(), renderComposerAttachments: vi.fn(), insertComposerImageTags: vi.fn(),
  };
  vm.runInNewContext(between("function attachmentFileName", "function clipboardAttachmentFiles")
    + between("function bindAttachmentPicker", 'ui.messageInput.addEventListener("paste"'), scope);
  const select = (input, files) => {
    input.files = { ...files, length: files.length };
    input.value = "selection";
    input.change();
    expect(input.value).toBe("");
  };
  return { ...scope, draft, select, agent };
}

it("adds two photos and a mixed file selection to one draft, capping the total and preserving order", () => {
  const { ui, select, draft, insertComposerImageTags, uploadAttachment, showToast } = picker();
  ui.photoButton.click();
  expect(ui.photoInput.click).toHaveBeenCalledOnce();
  select(ui.photoInput, [photo("a.jpg"), photo("b.jpg")]);
  ui.attachmentButton.click();
  expect(ui.attachmentInput.click).toHaveBeenCalledOnce();
  select(ui.attachmentInput, [new File(["hi"], "메모.txt"), photo("c.jpg"), photo("d.jpg")]);
  expect(draft.map(file => file.name)).toEqual(["a.jpg", "b.jpg", "메모.txt", "c.jpg"]);
  expect(insertComposerImageTags.mock.calls).toEqual([[[1, 2]], [[3]]]);
  expect(uploadAttachment).toHaveBeenCalledTimes(4);
  expect(showToast).toHaveBeenCalledWith("파일은 최대 {0}개까지 첨부할 수 있습니다.");
});

it("ignores cancellations and never attaches a selection to a different session", () => {
  const { ui, select, agent, draft, showToast } = picker();
  ui.photoButton.click();
  ui.photoInput.cancel();
  ui.attachmentButton.click();
  select(ui.attachmentInput, []);
  expect(showToast).not.toHaveBeenCalled();
  ui.photoButton.click();
  agent.id = "session-2";
  select(ui.photoInput, [photo("first.jpg"), photo("second.jpg")]);
  expect(draft).toEqual([]);
  expect(showToast).toHaveBeenCalledOnce();
});

it("uploads one file per mobile session at a time, skips removed files and continues after a failed ZIP", async () => {
  const a = [{ name: "a.zip" }, { name: "remove.txt" }, { name: "b.txt" }];
  const b = [{ name: "c.jpg" }];
  const readFileDataUrl = vi.fn(async file => {
    if (file.name === "a.zip") throw Error("unreadable");
    return file.name;
  });
  const scope = {
    isChatOnly: () => true, selectedAgent: () => ({ id: "a" }), currentAttachments: () => a,
    attachmentDrafts: new Map([["a", a], ["b", b]]), readFileDataUrl, showToast: vi.fn(),
    t: key => key, renderComposerAttachments: vi.fn(), remotePath: path => path,
    fetch: async (_, { body }) => ({ ok: true, json: async () => ({ path: JSON.parse(body).name }) }),
  };
  vm.runInNewContext(between("const mobileUploadTails", "function attachmentFileName"), scope);
  const tasks = [...a.map(file => scope.uploadAttachment("a", file, file)), scope.uploadAttachment("b", b[0], b[0])];
  a.splice(1, 1);
  await Promise.all(tasks);
  expect(readFileDataUrl.mock.calls.map(([file]) => file.name)).toEqual(["a.zip", "c.jpg", "b.txt"]);
  expect(a[0].error).toBe("unreadable");
  expect(a[1].path).toBe("b.txt");
  expect(b[0].path).toBe("c.jpg");
  expect(vm.runInNewContext("mobileUploadTails.size", scope)).toBe(0);
});
