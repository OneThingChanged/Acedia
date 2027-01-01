import fs from 'node:fs';
import vm from 'node:vm';
import { expect, it, vi } from 'vitest';
import { remoteImageTag, replaceRemoteImageTags, remoteTextAttachmentExtension } from '../shared/remote-attachments.mjs';

const source = fs.readFileSync(new URL('./app.js', import.meta.url), 'utf8');
it('keeps clipboard preview, tag insertion and removal separate while uploading multiple images', () => {
  const make = (tag, className, textContent) => ({
    tagName: tag.toUpperCase(), className, textContent, children: [],
    append(child) { this.children.push(child); }, appendChild(child) { this.append(child); },
    replaceChildren() { this.children = []; }, setAttribute() {}, addEventListener(type, fn) { this[type] = fn; },
  });
  const files = [1, 2].map(n => ({ imageNumber: n, token: String(n), preview: 'blob:' + n,
    type: 'image/png', name: 'clipboard.png', uploading: n === 2 }));
  const ui = { composerAttachments: make('div'), attachmentCount: { ...make('span'), toggleAttribute() {} },
    messageInput: { value: '[Image1] 비교 [Image2]', dispatchEvent() {} } };
  const dispatchEvent = vi.fn(), insertComposerImageTags = vi.fn(), revokeObjectURL = vi.fn();
  const context = { ui, make, document: { createElement: make, dispatchEvent }, Event, CustomEvent,
    MAX_ATTACHMENTS: 4, currentAttachments: () => files, selectedAgent: () => ({ id: 'a' }), URL: { revokeObjectURL },
    remoteImageTag, replaceRemoteImageTags, remoteTextAttachmentExtension, ATTACHMENT_EXTENSIONS: new Map(),
    captureChatScroll() {}, restoreChatScroll() {}, updateComposerSendState() {}, t: key => key, insertComposerImageTags };
  vm.runInNewContext(source.slice(source.indexOf('function renderComposerAttachments()'), source.indexOf('function readFileDataUrl(')), context);
  context.renderComposerAttachments();
  expect(ui.attachmentCount.textContent).toBe('2/4');
  const [preview, tag, , remove] = ui.composerAttachments.children[1].children;
  expect(preview.type).toBe('button');
  preview.click();
  expect(dispatchEvent.mock.calls[0][0].detail).toMatchObject({ src: 'blob:2', agentId: 'a' });
  expect(insertComposerImageTags).not.toHaveBeenCalled();
  tag.click();
  expect(insertComposerImageTags).toHaveBeenCalledWith([2], true);
  remove.click();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:2');
  expect(ui.messageInput.value.trim()).toBe('[Image1] 비교');
  expect(ui.composerAttachments.children).toHaveLength(1);
  expect(ui.attachmentCount.textContent).toBe('1/4');
});
