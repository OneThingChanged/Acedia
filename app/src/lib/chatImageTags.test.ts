import { it, expect } from "vitest";
import { insertChatSnippet, lastImageNumber } from "./chatImageTags";
import { splitChatImagePaths } from "./chatPaths";
import { remoteAttachmentMessage, replaceRemoteImageTags } from "../../electron/shared/remote-attachments.mjs";

const images = [
  { type: "image/png", imageNumber: 1, path: "C:/한글 폴더/하나.png" },
  { type: "image/png", imageNumber: 2, path: "C:/두번째.png" },
];
it("keeps the caret and quoted image references in the middle of Korean text", () => {
  const result = insertChatSnippet("앞뒤", 1, "[Image1]");
  expect(result.text).toBe("앞 [Image1] 뒤");
  expect(result.text.slice(result.caret)).toBe("뒤");
  const sent = remoteAttachmentMessage(result.text, images.slice(0, 1));
  expect(sent).toBe('앞 [Image1] "C:/한글 폴더/하나.png" 뒤');
  expect(splitChatImagePaths(sent)).toEqual({ rest: result.text, images: [images[0].path] });
});
it("respects reordered references and only removes the selected image", () => {
  const draft = "[Image2] 먼저 [Image1] 다음 [Image2] 반복";
  expect(remoteAttachmentMessage(draft, images)).toBe('[Image2] "C:/두번째.png" 먼저 [Image1] "C:/한글 폴더/하나.png" 다음 [Image2] 반복');
  expect(replaceRemoteImageTags(draft, (tag, n) => n === 2 ? "" : tag)).toBe(" 먼저 [Image1] 다음  반복");
  expect(lastImageNumber("[Image #3]", [{ kind: "image", imageNumber: 2 }])).toBe(3);
  expect(lastImageNumber("", [{ kind: "image", imageNumber: 2 }])).toBe(2);
});
it("keeps an image when only the editable tag is erased", () => {
  expect(remoteAttachmentMessage("설명", images.slice(0, 1))).toBe('설명\n\n[Image1] "C:/한글 폴더/하나.png"');
  expect(insertChatSnippet("", 0, "[Image1] [Image2]").text).toBe("[Image1] [Image2] ");
});
