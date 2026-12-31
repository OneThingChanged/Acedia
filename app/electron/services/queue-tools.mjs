// Shared by the standalone MCP clients and the host.
const id = { type: 'string', minLength: 1, maxLength: 256 };
const sequence = { type: 'integer', minimum: 1 };
function tool(action, description, properties, required = Object.keys(properties)) {
  return { name: 'acedia_session_queue_' + action, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
export const queueTools = [
  tool('list', 'Preview your own unread queued outgoing messages and waiting reasons. Optionally filter by destination sessionId. Page with nextAfter. No read receipts. Leaving the queue does not prove delivery or deletion. Check acedia_session_message_receive with direction "outbox" and the original messageId before considering any retry. Never duplicate a potentially sent request.',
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
  inboxTool('list', 'Preview incoming handoffs grouped by sender. total counts only items eligible for batch reading in this conversation. sessionQueue.count matches the session banner, including sessionQueue.held. If total is zero but count is positive, report pending work, not an empty queue. Page with nextAfter. No read receipts.',
    { after: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, []),
  inboxTool('read_batch', 'Fetch exact queued originals by sequence without marking read. Up to 20 and 128 KiB. Review before acknowledging.',
    { sequences }, ['sequences']),
  inboxTool('ack_batch', 'Mark only reviewed originals from read_batch as read. Stops individual notifications for these records. Does not mean work completed.',
    { sequences }, ['sequences']),
];
export const inboxAction = name => inboxTools.some(t => t.name === name)
  ? 'inbox-' + name.slice('acedia_inbox_'.length).replace('_', '-') : null;

const issueId = { id: sequence };
const versioned = { ...issueId, version: sequence };
const note = { type: 'string', minLength: 1, maxLength: 4000 };
function issue(op, description, properties, required = Object.keys(properties)) {
  return { name: 'acedia_issue_' + op, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false } };
}
export const issueTools = [
  issue('list', 'List this project’s issues, 50 at a time. Use mine for assigned or review work.', {
    mine: { type: 'boolean' }, offset: { type: 'integer', minimum: 0 }, state: { type: 'string' } }, []),
  issue('get', 'Read criteria, history, evidence and current version.', issueId),
  issue('create', 'Create an issue. Assignment alone sends no notification. Reviewer defaults to creator.', {
    requestKey: {type:'string', pattern:'^[a-zA-Z0-9_-]{1,128}$', description:'Reuse this key for retries of the same creation.'},
    paths: {type:'array',items:{type:'string'},maxItems:64,description:'Project-relative files or directories modified by this issue.'},
    build: {type:'boolean',description:'Reserve the project Unity build slot.'},
    autoDispatch: {type:'boolean',description:'Only when authorized, allow the enabled scheduler to reserve and notify a selected worker.'},
    title: { type: 'string', maxLength: 180 }, criteria: note, epic: { type: 'string', maxLength: 100 },
    priority: { enum: ['urgent','high','normal','low'], type: 'string' }, assignee: id, reviewer: id,
    dependsOn: { type: 'array', items: sequence, maxItems: 32 } }, ['title','criteria','requestKey']),
  issue('assign', 'Creator assigns a project session.', { ...versioned, assignee: id }),
  issue('dispatch', 'When authorized, creator sends the assigned session a deduplicated issue handoff.', versioned),
  issue('claim', 'Claim a ready issue or resume rework or blocked work.', versioned),
  issue('block', 'Record a blocker for your running issue.', { ...versioned, note }),
  issue('submit', 'Submit results and verification evidence for review.', { ...versioned, note }),
  issue('review', 'Reviewer approves or returns work. Rejection requires a note.', {
    ...versioned, approve: { type: 'boolean' }, note }, ['id','version','approve']),
];
