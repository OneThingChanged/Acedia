// Keep a plain-text file reference in the prompt. A bare image path pasted
// into Codex can become a single decoded bitmap without the source path.
export function gifReference(value) {
  if (typeof value !== 'string' || /[\x00-\x1f\x7f"]/.test(value)
    || !/^(?:[A-Za-z]:[\\/]|\/).+\.gif$/i.test(value)) return null;
  return '[GIF 원본 파일] "' + value + '" ';
}
