export const MAX_REMOTE_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_REMOTE_ZIP_BYTES = 32 * 1024 * 1024;
export const MAX_REMOTE_DOCUMENT_BYTES = 8 * 1024 * 1024;
export const MAX_REMOTE_ATTACHMENTS = 4;
const PASTED_TEXT_ATTACHMENT_BYTES = 4 * 1024;

const imageTypes = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"]);
const zipTypes = new Set(["application/zip", "application/x-zip-compressed", "application/x-zip"]);
const genericTextTypes = new Set(["", "application/octet-stream", "text/plain"]);
const textFormats = [
  [[".txt", ".log"], "text/plain"],
  [[".md", ".markdown"], "text/markdown", "text/x-markdown"],
  [[".html", ".htm"], "text/html", "application/xhtml+xml"],
  [[".json", ".jsonc"], "application/json", "text/json", "application/jsonc"],
  [[".jsonl", ".ndjson"], "application/x-ndjson", "application/ndjson", "application/jsonl", "application/json"],
  [[".csv"], "text/csv", "application/csv", "application/vnd.ms-excel"],
  [[".tsv"], "text/tab-separated-values", "text/tsv"],
  [[".yaml", ".yml"], "application/yaml", "text/yaml", "application/x-yaml", "text/x-yaml"],
  [[".toml"], "application/toml", "text/toml", "application/x-toml"],
  [[".xml"], "application/xml", "text/xml"],
  [[".ini", ".cfg", ".conf", ".properties"], "text/plain", "application/x-ini", "text/x-ini", "text/x-properties"],
  [[".sql"], "application/sql", "text/x-sql"],
  [[".diff", ".patch"], "text/x-diff", "text/x-patch"],
];
const textExtensions = new Map(textFormats.flatMap(([extensions, ...types]) => extensions.map(extension => [extension, types])));
const textTypes = new Set(textFormats.map(([, type]) => type));

export const REMOTE_ATTACHMENT_ACCEPT = [...imageTypes, ".zip", ...zipTypes,
  ...textExtensions.keys(), ...textTypes].join(",");

export function remoteTextAttachmentExtension(name) {
  const extension = String(name || "").trim().match(/\.[a-z0-9]+$/i)?.[0].toLowerCase();
  return textExtensions.has(extension) ? extension : "";
}

export function remoteAttachmentIsText(type) {
  return textTypes.has(type);
}

export function shouldAttachPastedText(text, availableCharacters = Infinity) {
  return text.length > availableCharacters || text.length >= PASTED_TEXT_ATTACHMENT_BYTES
    || new TextEncoder().encode(text).byteLength >= PASTED_TEXT_ATTACHMENT_BYTES;
}

export function remoteAttachmentType(file) {
  const type = String(file?.type || "").split(";", 1)[0].trim().toLowerCase();
  const name = String(file?.name || "").trim();
  // Browsers can report ZIPs with an empty or generic MIME type. The host
  // verifies the actual bytes before storing a file with this classification.
  if (zipTypes.has(type) || /\.zip$/i.test(name)) return "application/zip";
  // Android document providers can return generic MIME types for gallery files.
  if (!type || type === "application/octet-stream") {
    const image = name.match(/\.(png|jpe?g|gif|webp|bmp)$/i)?.[1].toLowerCase();
    if (image) return "image/" + (image === "jpg" ? "jpeg" : image);
  }
  const text = textExtensions.get(remoteTextAttachmentExtension(name));
  if (text) return genericTextTypes.has(type) || text.includes(type) ? text[0] : "";
  return imageTypes.has(type) ? type : "";
}

export function remoteAttachmentMaxBytes(type) {
  if (type === "image/gif") return 25 * 1024 * 1024;
  return type === "application/zip" ? MAX_REMOTE_ZIP_BYTES
    : remoteAttachmentIsText(type) ? MAX_REMOTE_DOCUMENT_BYTES : MAX_REMOTE_IMAGE_BYTES;
}

export function remoteAttachmentSizeError(type) {
  if (type === "image/gif") return "GIF는 25MB 이하여야 합니다.";
  return type === "application/zip" ? "ZIP 파일은 32MB 이하여야 합니다."
    : remoteAttachmentIsText(type) ? "문서 파일은 8MB 이하여야 합니다." : "이미지는 8MB 이하여야 합니다.";
}

export function remoteImageTag(number) {
  return `[Image${number}]`;
}

export function replaceRemoteImageTags(message, replace) {
  return message.replace(/\[Image[ \t]*#?[ \t]*([1-9]\d*)\]/gi, (tag, number) => replace(tag, Number(number)));
}

export function remoteAttachmentMessage(message, attachments) {
  const images = new Map(), files = [];
  let imageCount = 0;
  for (const attachment of attachments) {
    const image = String(attachment.type).startsWith("image/");
    if (image) imageCount += 1;
    if (!attachment.path || attachment.error) continue;
    const quoted = `"${String(attachment.path).replaceAll('"', '\\"')}"`;
    if (image) images.set(attachment.imageNumber ?? imageCount, /\.gif$/i.test(attachment.path) ? quoted + " (GIF)" : quoted);
    else files.push(quoted);
  }
  const body = replaceRemoteImageTags(message, (tag, number) => {
    const image = images.get(number);
    if (!image) return tag;
    images.delete(number);
    return `${tag} ${image}`;
  });
  const unplaced = [...images].map(([number, image]) => `${remoteImageTag(number)} ${image}`).join("\n");
  return [body, unplaced,
    files.length ? `첨부 파일:\n${files.join("\n")}` : ""].filter(Boolean).join("\n\n");
}
