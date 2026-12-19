import { it, expect } from 'vitest';
import { pastedGifFiles, readGifFile } from './clipboardGif';

it('prefers the GIF file over the bitmap clipboard representation and keeps its original bytes', async () => {
  const gif = new File(['GIF89a'], 'original.GIF', { type: 'application/octet-stream' });
  const png = new File(['png'], 'image.png', { type: 'image/png' });
  const data = { files: [gif], items: [{ kind: 'file', getAsFile: () => png }] } as unknown as DataTransfer;
  expect(pastedGifFiles(data)).toEqual([gif]);
  expect(new TextDecoder().decode(await readGifFile(gif))).toBe('GIF89a');
  expect(pastedGifFiles({ files: [png], items: [] } as unknown as DataTransfer)).toEqual([]);
});
