import { afterEach, expect, it, vi } from 'vitest';
import { renderAssistantTurn, renderChatUser } from './chat-render.js';
import { renderFiles } from './chat-files.js';
import { setLanguage } from './i18n.js';

afterEach(() => { vi.unstubAllGlobals(); setLanguage('en'); });
class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.attributes = {}; this.dataset = {}; }
  append(...nodes) { this.children.push(...nodes); }
  appendChild(node) { this.children.push(node); }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(key, value) { this.listeners[key] = value; }
}
it('renders and copies the Korean body on Remote/Dashboard without exposing technical instructions by default', async () => {
  setLanguage('ko');
  vi.stubGlobal('document', { createElement: tag => new Element(tag) });
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const block = { text: '[Acedia handoff: internal]', sessionMessage: {
    sourceName: '<img onerror=bad>', targetName: 'PW_검수',
    message: '**검수 요청**\n\n[문서](Docs/Task.md)\n\n<script>bad()</script>',
  } };
  const node = renderChatUser(block.text, { id: 'qa', projectId: 'project' }, block);
  const [head, route, body, details] = node.children;
  expect(node.tagName).toBe('section');
  expect(route.children[0].textContent).toBe('<img onerror=bad>');
  expect(route.children[0].innerHTML).toBeUndefined();
  expect(body.innerHTML).toContain('<strong>검수 요청</strong>');
  expect(body.innerHTML).toContain('data-chat-file-path="Docs/Task.md"');
  expect(body.innerHTML).not.toContain('<script>');
  expect(details.tagName).toBe('details'); expect(details.open).toBeUndefined();
  const copy = head.children[2]; await copy.listeners.click();
  expect(writeText).toHaveBeenCalledExactlyOnceWith(block.sessionMessage.message);
  expect(copy.textContent).toBe('복사했습니다');
});

it('provides a clear fallback when the original mailbox record is unavailable', () => {
  vi.stubGlobal('document', { createElement: tag => new Element(tag) });
  const node = renderChatUser('original reference', {}, { text: 'original reference', sessionMessage: { sourceName: 'A', targetName: 'B', message: null } });
  expect(node.children[0].children).toHaveLength(2);
  expect(node.children[2].textContent).toBe('The stored message body is unavailable.');
  expect(node.children[3].children[2].textContent).toBe('original reference');
});

it('keeps one collapsed work details row and opens the records in their original order', () => {
  vi.stubGlobal('document', { createElement: tag => new Element(tag), createTextNode: text => text });
  const node = renderAssistantTurn([
    { kind: 'text', text: 'Checking now.' },
    { kind: 'reasoning', text: 'First summary' },
    { kind: 'tool-call', name: 'check', callId: 'check-1' },
    { kind: 'tool-result', callId: 'check-1', output: 'Failed check', isError: true },
    { kind: 'reasoning', text: 'Second summary' },
    { kind: 'text', text: 'Check finished.' },
  ]);
  const [, start, finish, group] = node.children;
  expect(node.children).toHaveLength(4);
  expect(start.innerHTML).toContain('Checking now.');
  expect(finish.innerHTML).toContain('Check finished.');
  expect(group.tagName).toBe('details');
  expect(group.open).toBeUndefined();
  expect(group.children[0].textContent).toBe('Work details');
  expect(group.children[0].children[0].textContent).toBe('Errors 1');
  const list = group.children[1];
  expect(list.children).toHaveLength(0);
  group.open = true;
  group.listeners.toggle();
  expect(list.children.map(item => item.children[1].textContent)).toEqual([
    'First summary',
    'Failed check',
    'Second summary',
  ]);
});

it('shows output cards while related files and their full list start collapsed', () => {
  vi.stubGlobal('document', { createElement: tag => new Element(tag) });
  const files = [
    { path: 'output.html', usage: 'output' },
    { path: 'one.ts', usage: 'reference' },
    { path: 'two.ts', usage: 'reference' },
    { path: 'old-record.ts' },
  ];
  const [outputs, references] = renderFiles(files, { id: 'fixture' }).children;
  expect(outputs.children[0].textContent).toBe('Created or modified files · 1');
  expect(outputs.children[1].dataset.chatFilePath).toBe('output.html');
  expect(references.tagName).toBe('details');
  expect(references.open).toBeUndefined();
  expect(references.children[0].textContent).toBe('Related files · 3');
  const [first, second, more] = references.children[1].children;
  expect([first.dataset.chatFilePath, second.dataset.chatFilePath]).toEqual(['one.ts', 'two.ts']);
  expect(more.textContent).toBe('View all files');
});
