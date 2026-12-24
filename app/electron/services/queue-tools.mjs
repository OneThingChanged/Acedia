// Shared by the standalone MCP clients and the host.
const id = { type: 'string', minLength: 1, maxLength: 256 };
const sequence = { type: 'integer', minimum: 1 };
function tool(action, description, properties, required = Object.keys(properties)) {
  return { name: 'acedia_session_queue_' + action, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
export const queueTools = [
  tool('list', 'Preview your own unread queued outgoing messages and waiting reasons. Optionally filter by destination sessionId. Page with nextAfter. No read receipts.',
    { sessionId: id, after: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, []),
  tool('cancel', 'Cancel one of your own waiting messages by messageId when authorized. Erases the queued text. Cannot interrupt delivery.', { messageId: id }),
  tool('clear', 'When explicitly authorized, erase your own waiting messages to one destination up to and including through from queue_list. Includes earlier pages. Skips in-flight messages.',
    { sessionId: id, through: sequence }),
  tool('retry', 'Try delivery of your own waiting message once using its original ID. Respects readiness, ordering and rate limits. Do not poll or resend.', { messageId: id }),
];
export const queueAction = name => queueTools.some(t => t.name === name)
  ? 'queue-' + name.slice('acedia_session_queue_'.length) : null;

const sequences = { type: 'array', items: sequence, minItems: 1, maxItems: 20, uniqueItems: true };
function inboxTool(action, description, properties, required) {
  return { name: 'acedia_inbox_' + action, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
export const inboxTools = [
  inboxTool('list', 'Preview this conversation’s waiting handoffs grouped by sender. Page with nextAfter. No read receipts.',
    { after: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, []),
  inboxTool('read_batch', 'Fetch exact queued originals by sequence without marking read. Up to 20 and 128 KiB. Review before acknowledging.',
    { sequences }, ['sequences']),
  inboxTool('ack_batch', 'Mark only reviewed originals from read_batch as read. Stops individual notifications for these records. Does not mean work completed.',
    { sequences }, ['sequences']),
];
export const inboxAction = name => inboxTools.some(t => t.name === name)
  ? 'inbox-' + name.slice('acedia_inbox_'.length).replace('_', '-') : null;
