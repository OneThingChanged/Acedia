import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { savePastedText, saveTerminalInputReference } from "./pasted-text.mjs";

it("stores concurrent clipboard pastes in distinct TXT files without altering UTF-8 text", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-pasted-text-"));
  try {
    const text = "\ufeff  한글🙂\r\n".repeat(900) + "\n마지막  \r\n";
    const files = await Promise.all([savePastedText(root, text), savePastedText(root, text)]);
    expect(new Set(files).size).toBe(2);
    for (const file of files) {
      expect(path.dirname(file)).toBe(root);
      expect(path.extname(file)).toBe(".txt");
      expect(await fs.readFile(file)).toEqual(Buffer.from(text, "utf8"));
    }
    await expect(savePastedText(root, "가".repeat(3 * 1024 * 1024))).rejects.toThrow(/8 MiB/);
    expect(await fs.readdir(root)).toHaveLength(2);
  } finally {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("acedia-pasted-text-")) {
      throw new Error("Unexpected paste test directory");
    }
    await fs.rm(root, { recursive: true });
  }
});

it("provides an ASCII terminal reference to unchanged UTF-8 bytes even under a Unicode profile path", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "acedia-input-reference-"));
  try {
    const directory = path.join(root, "한글 사용자 #100% 🚀");
    const original = "\ufeff  한글🙂\r\n  들여쓰기\n마지막  \r\n";
    const { reference: input } = await saveTerminalInputReference(directory, original);
    expect(input).toMatch(/^[\x20-\x7e]+$/);
    const file = fileURLToPath(input.match(/file:\/\/\/\S+$/)[0]);
    expect(path.dirname(file)).toBe(directory);
    expect(await fs.readFile(file)).toEqual(Buffer.from(original, "utf8"));
  } finally {
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith("acedia-input-reference-")) {
      throw new Error("Unexpected input reference test directory");
    }
    await fs.rm(root, { recursive: true });
  }
});
