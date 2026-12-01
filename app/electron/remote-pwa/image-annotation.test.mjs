import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { createImageAnnotation } from './image-annotation.js';

function setupPreview({ maxBytes = 8 * 1024 * 1024 } = {}) {
  const drawing = Object.fromEntries(
    ['beginPath', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill', 'clearRect'].map(name => [name, vi.fn()]),
  );
  const controls = Object.fromEntries(
    ['canvas', 'toggle', 'tools', 'color', 'width', 'undo', 'attach'].map(name => [name, new EventTarget()]),
  );
  const { canvas, toggle, undo, attach } = controls;
  const drawImage = vi.fn();
  const output = { getContext: () => ({ drawImage }), toBlob: vi.fn() };
  Object.assign(canvas, {
    ownerDocument: { createElement: () => output },
    getContext: () => drawing,
    classList: { toggle: vi.fn() },
    getBoundingClientRect: () => ({ left: -50, top: 30, width: 400, height: 200 }),
    setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn(),
  });
  toggle.setAttribute = vi.fn();
  controls.color.value = '#ff4747';
  controls.width.value = '8';
  const image = { naturalWidth: 800, naturalHeight: 400 };
  const onAttach = vi.fn();
  const onError = vi.fn();
  const controller = createImageAnnotation({ ...controls, image, maxBytes, onAttach, onError });
  const click = element => element.dispatchEvent(new Event('click'));
  function pointer(type, x, y) {
    canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, button: 0, clientX: x, clientY: y,
    }));
  }
  function stroke(x, y) {
    pointer('pointerdown', 0, 60);
    pointer('pointermove', x, y);
    pointer('pointerup', x, y);
  }
  click(toggle);
  return { canvas, toggle, undo, attach, click, stroke, controller, drawing, output, drawImage, image, onAttach, onError };
}

it('maps strokes through the current zoom, undoes one stroke and exports the combined PNG at image size', async () => {
  const { canvas, toggle, undo, attach, click, stroke, drawing, output, drawImage, image, onAttach } = setupPreview();
  expect(attach.disabled).toBe(true);
  stroke(150, 130);
  expect(drawing.moveTo).toHaveBeenLastCalledWith(100, 60);
  expect(drawing.lineTo).toHaveBeenLastCalledWith(400, 200);
  stroke(250, 190);
  click(undo);
  expect(drawing.clearRect).toHaveBeenCalledWith(0, 0, 800, 400);
  expect(drawing.lineTo).toHaveBeenLastCalledWith(400, 200);
  click(toggle);
  expect(canvas.hidden).toBe(false);
  expect(toggle.setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'false');
  click(attach);
  expect(attach.disabled).toBe(true);
  expect(drawImage.mock.calls).toEqual([[image, 0, 0, 800, 400], [canvas, 0, 0]]);
  const png = new Blob(['png'], { type: 'image/png' });
  expect(output.toBlob.mock.calls[0][1]).toBe('image/png');
  output.toBlob.mock.calls[0][0](png);
  await vi.waitFor(() => expect(onAttach).toHaveBeenCalledExactlyOnceWith(png));
});

it('keeps the drawing after an export failure and ignores a later export if the preview is closed', async () => {
  const { attach, click, stroke, output, controller, onAttach, onError } = setupPreview();
  stroke(20, 70);
  click(attach);
  output.toBlob.mock.calls[0][0](null);
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
  expect(attach.disabled).toBe(false);
  click(attach);
  controller.clear();
  output.toBlob.mock.calls[1][0](new Blob(['png']));
  await new Promise(resolve => setImmediate(resolve));
  expect(attach.disabled).toBe(true);
  expect(onAttach).not.toHaveBeenCalled();
});

it('scales the combined image down when its PNG exceeds the attachment limit', async () => {
  const { canvas, attach, click, stroke, output, onAttach } = setupPreview({ maxBytes: 100_000 });
  const drawImage = vi.fn();
  const smaller = { getContext: () => ({ drawImage }), toBlob: vi.fn() };
  canvas.ownerDocument.createElement = vi.fn().mockReturnValueOnce(output).mockReturnValueOnce(smaller);
  stroke(20, 70);
  click(attach);
  output.toBlob.mock.calls[0][0](new Blob([new Uint8Array(100_001)]));
  await vi.waitFor(() => expect(drawImage).toHaveBeenCalledExactlyOnceWith(output, 0, 0, 200, 100));
  const png = new Blob(['smaller png'], { type: 'image/png' });
  smaller.toBlob.mock.calls[0][0](png);
  await vi.waitFor(() => expect(onAttach).toHaveBeenCalledExactlyOnceWith(png));
});

it('adds the PNG to the originating chat draft and keeps the preview open if the draft rejects it', () => {
  const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  const start = source.indexOf('const remoteImageAnnotation =');
  const end = source.indexOf('async function openRemoteHtmlPreview(', start);
  let onAttach;
  const scope = {
    createImageAnnotation: options => { onAttach = options.onAttach; },
    remoteAttachmentMaxBytes: () => 8 * 1024 * 1024,
    File, $: vi.fn(), t: String, showToast: vi.fn(), addAttachments: vi.fn(),
    filePreviewImageAgentId: 'origin', selectedAgent: vi.fn(() => ({ id: 'other' })),
    closeFilePreview: vi.fn(), sessionViewMode: 'chat', isMobile: () => false,
    ui: { filePreviewTitle: { textContent: 'hover.png' }, messageInput: { focus: vi.fn() } },
  };
  runInNewContext(source.slice(start, end), scope);
  const png = new Blob(['png']);
  onAttach(png);
  expect(scope.addAttachments).not.toHaveBeenCalled();

  scope.selectedAgent.mockReturnValue({ id: 'origin' });
  scope.addAttachments.mockReturnValueOnce(0).mockReturnValueOnce(1);
  onAttach(png);
  expect(scope.closeFilePreview).not.toHaveBeenCalled();
  onAttach(png);
  const [[file], options] = scope.addAttachments.mock.lastCall;
  expect(file).toMatchObject({ name: 'hover-annotated.png', type: 'image/png', size: png.size });
  expect(options).toEqual({ source: 'annotation' });
  expect(scope.closeFilePreview).toHaveBeenCalledOnce();
  expect(scope.ui.messageInput.focus).toHaveBeenCalledOnce();
});
