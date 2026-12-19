import { gifReference } from '../shared/gif-reference.mjs';
import { it, expect } from 'vitest';
import { terminalClipboardText, readClipboardGif, gifClipboardHtml } from './clipboard-gif.mjs';
import { remoteAttachmentMessage } from '../shared/remote-attachments.mjs';

// 1x1 GIF89a, two frames with different palette indices and 100 ms delay.
const frame = '21f904000a0000002c0000000001000100000202';
const bytes = Buffer.from('47494638396101000100800000000000ffffff' +
  frame + '440100' + frame + '4c01003b', 'hex');
const url = 'data:image/gif;base64,' + bytes.toString('base64');
const limit = bytes.length;

it('retains the entire animated file from paste, native GIF and viewer copy with bitmap fallback', () => {
  expect(readClipboardGif(null, Uint8Array.from(bytes).buffer, limit)).toEqual(bytes);
  expect(readClipboardGif({ availableFormats: () => ['image/png', 'image/gif'],
    readBuffer: name => name === 'image/gif' ? bytes : Buffer.alloc(0) }, null, limit)).toEqual(bytes);
  const html = gifClipboardHtml(url, limit);
  expect(readClipboardGif({ availableFormats: () => ['text/html','image/png'],
    readHTML: () => '<html><body>' + html + '</body></html>' }, null, limit)).toEqual(bytes);
  expect(remoteAttachmentMessage('before [Image1] after', [
    { type: 'image/*', imageNumber: 1, path: 'C:/folder name/paste.gif' },
  ])).toBe('before [Image1] "C:/folder name/paste.gif" (GIF) after');
});

it('leaves ordinary screenshots alone and does not load external clipboard URLs', () => {
  for (const src of ['https://example.org/test.gif', 'file:///private.gif', 'data:image/png;base64,AA==']) {
    expect(readClipboardGif({ availableFormats: () => ['text/html','image/png'],
      readHTML: () => '<img src="' + src + '">' }, null, limit)).toBeNull();
  }
});

it('rejects oversize, forged and injected GIF data', () => {
  expect(() => readClipboardGif(null, Uint8Array.from(bytes).buffer, limit - 1)).toThrow();
  expect(() => gifClipboardHtml(url + '" onload="x', 1024)).toThrow();
  expect(() => gifClipboardHtml('data:image/gif;base64,' + Buffer.alloc(100).toString('base64'), 1024)).toThrow();
});

it('uses a labeled original path for Explorer, Copy as path and terminal drops', async () => {
  const path = String.raw`C:\Downloads\NAVER WORKS\Honeycam 2026-12-16 - Cartoon 30fps.gif`;
  const expected = '[GIF 원본 파일] "' + path + '" ';
  const clip = {
    readText: () => '', availableFormats: () => ['image/png'],
    readBuffer: format => format === 'FileNameW' ? Buffer.from(path + '\0', 'utf16le') : Buffer.alloc(0),
  };
  expect(await terminalClipboardText(clip, limit, null, true)).toBe(expected);
  expect(await terminalClipboardText({ readText: () => '"' + path + '"' }, limit, null, true)).toBe(expected);
  expect(gifReference(path)).toBe(expected);
  expect(await terminalClipboardText(clip, limit, null, false)).toBe('');
});

it('keeps normal text and PNG paste behavior and rejects control characters', async () => {
  const text = 'Please review C:\\icons\\test.gif';
  expect(await terminalClipboardText({ readText: () => text }, limit, null, true)).toBe(text);
  for (const value of ['C:\\test.png','C:\\foo\rtest.gif','C:\\a.gif\0D:\\b.gif','C:\\a"\ntest.gif']) {
    const clip = { readText: () => '', availableFormats: () => ['image/png'],
      readBuffer: () => Buffer.from(value + '\0', 'utf16le') };
    expect(await terminalClipboardText(clip, limit, null, true)).toBe('');
  }
});

it('passes the original GIF bytes from viewer copy to the terminal attachment writer', async () => {
  const clip = { readText: () => '', availableFormats: () => ['text/html','image/png'],
    readHTML: () => gifClipboardHtml(url, limit) };
  const text = await terminalClipboardText(clip, limit, async value => {
    expect(value).toEqual(bytes);
    return 'C:\\Temp\\paste.gif';
  }, true);
  expect(text).toBe('[GIF 원본 파일] "C:\\Temp\\paste.gif" ');
});
