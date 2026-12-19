import { gifReference } from '../shared/gif-reference.mjs';
// Keep the original bytes alongside the bitmap used by other clipboard clients.
// Never fetch URLs or open paths found inside clipboard markup.
const prefix = 'data:image/gif;base64,';
function checkedGif(bytes, limit) {
  if (bytes.length > limit || bytes.length < 14 ||
      !['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6)) ||
      !bytes.readUInt16LE(6) || !bytes.readUInt16LE(8)) throw Error('Invalid or oversized GIF');
  return bytes;
}

function decodeGif(url, limit) {
  if (typeof url !== 'string' || url.length > prefix.length + 4 * Math.ceil(limit / 3)
    || !url.toLowerCase().startsWith(prefix)) throw Error('Invalid GIF data URL');
  const encoded = url.slice(prefix.length);
  const bytes = checkedGif(Buffer.from(encoded, 'base64'), limit);
  if (bytes.toString('base64') !== encoded) throw Error('Invalid GIF encoding');
  return bytes;
}

export function gifClipboardHtml(url, limit) {
  const bytes = decodeGif(url, limit);
  return '<img src="' + prefix + bytes.toString('base64') + '">';
}

export function readClipboardGif(clipboard, file, limit) {
  if (file != null) {
    if (!(file instanceof ArrayBuffer)) throw Error('Invalid GIF bytes');
    return checkedGif(Buffer.from(file), limit);
  }
  const formats = clipboard.availableFormats();
  for (const type of formats) {
    if (!/^(?:image\/gif|gif|gif image)$/i.test(type)) continue;
    const bytes = clipboard.readBuffer(type);
    if (bytes.length) return checkedGif(bytes, limit);
  }
  if (!formats.includes('text/html')) return null;
  const html = clipboard.readHTML();
  if (html.length > 4 * Math.ceil(limit / 3) + 4096 || !/data:image\/gif;base64,/i.test(html)) return null;
  const match = /<img\s+src=["'](data:image\/gif;base64,[^"']+)["']/i.exec(html);
  return match ? decodeGif(match[1], limit) : null;
}

export function explorerGifPath(clipboard) {
  // Explorer advertises a UTF-16 filename separately from the image bitmap.
  // Return only the filename, never read a file named by clipboard metadata.
  try {
    const raw = clipboard.readBuffer('FileNameW');
    if (!raw?.length || raw.length % 2 || raw.length > 65536) return null;
    const value = raw.toString('utf16le').replace(/\0+$/, '');
    return gifReference(value) ? value : null;
  } catch { return null; }
}

export async function terminalClipboardText(clipboard, limit, save, windows) {
  const text = clipboard.readText();
  if (text) {
    const value = text.trim();
    const unquoted = value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
    return gifReference(unquoted) ?? text;
  }
  const path = windows && explorerGifPath(clipboard);
  if (path) return gifReference(path);
  const bytes = readClipboardGif(clipboard, null, limit);
  return bytes ? gifReference(await save(bytes)) : '';
}
