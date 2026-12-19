export function pastedGifFiles(data: DataTransfer) {
  const gifs = (files: File[]) => files.filter(file => file.type === "image/gif" || /\.gif$/i.test(file.name));
  const files = gifs(Array.from(data.files || []));
  if (files.length) return files;
  return gifs(Array.from(data.items || []).flatMap(item => {
    const file = item.kind === "file" && item.getAsFile?.();
    return file ? [file] : [];
  }));
}

export async function readGifFile(file: File) {
  if (file.size > 25 * 1024 * 1024) throw Error("GIF exceeds 25 MB");
  return file.arrayBuffer();
}
