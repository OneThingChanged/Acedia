// Keep read eligibility local to the live conversation. A restart requires a fresh read.
const reads = new WeakMap();
function fail(message, statusCode = 400) {
  throw Object.assign(new Error(message), { statusCode });
}

export function eligibleInbox(mailbox, agentId, context, cutoff) {
  const entry = context?.entry;
  if (!entry || entry.ssh || !['codex', 'claude'].includes(entry.aiToolId)) return [];
  return mailbox.records.filter(r => r.targetId === agentId && r.notify && !r.held && !r.cancelledAt &&
    !r.readAt && r.delivery.status === 'queued' && r.createdAt > cutoff && !r.externalProjectId &&
    !r.notificationAttempts && !mailbox.inflight.has(r.messageId) && r.pinProvider === entry.aiToolId &&
    !['pending', 'starting'].includes(r.activation?.status) &&
    (r.pinConversationId ? r.pinConversationId === context.conversationId :
      r.pinStartedAt != null && r.pinStartedAt === entry.startedAt));
}

function preview(rows, { after = 0, limit = 50 }) {
  if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50)
    fail('Invalid inbox range');
  const pending = rows.filter(r => r.sequence > after);
  const page = pending.slice(0, limit);
  const groups = new Map();
  for (const r of page) {
    if (!groups.has(r.sourceId)) groups.set(r.sourceId, { sender: r.sourceName, sourceId: r.sourceId, messages: [] });
    groups.get(r.sourceId).messages.push({ sequence: r.sequence, createdAt: r.createdAt, preview: r.message.slice(0, 120) });
  }
  return { total: rows.length, groups: [...groups.values()], nextAfter: page.at(-1)?.sequence ?? after, hasMore: pending.length > page.length };
}

export async function handleInbox(mailbox, agentId, action, body, cutoff) {
  if (mailbox.closed) fail('Mailbox unavailable', 503);
  const context = mailbox.context(agentId);
  const rows = eligibleInbox(mailbox, agentId, context, cutoff);
  if (action === 'inbox-list') {
    if (Object.keys(body).some(k => !['after', 'limit'].includes(k))) fail('Invalid inbox options');
    // The session banner includes work that this conversation cannot batch.
    // Report only its counts, never metadata or previews of excluded records.
    const { count, held } = mailbox.queueSummary(agentId);
    return { ...preview(rows, body), sessionQueue: { count, held } };
  }
  const ids = body.sequences;
  if (Object.keys(body).length !== 1 || !Array.isArray(ids) || !ids.length || ids.length > 20 ||
      ids.some(id => !Number.isSafeInteger(id) || id < 1) || new Set(ids).size !== ids.length)
    fail('Select 1–20 distinct sequences');
  const index = new Map(rows.map(r => [r.sequence, r]));
  const selected = ids.map(id => index.get(id));
  if (selected.some(r => !r)) fail('Inbox changed. Refresh the list.', 409);
  if (action === 'inbox-read-batch') {
    if (selected.reduce((n, r) => n + Buffer.byteLength(r.message), 0) > 128 * 1024)
      fail('Request fewer messages', 413);
    return mailbox.readActivity(agentId, selected.map(r => r.sourceId), async () => ({
      messages: selected.map(r => {
        reads.set(r, { entry: context.entry, conversationId: context.conversationId });
        const { sequence, messageId, sourceId, sourceName, createdAt, message, replyTo } = r;
        return { sequence, messageId, sourceId, sourceName, createdAt, message, replyTo };
      }),
    }));
  }
  if (action !== 'inbox-ack-batch' || selected.some(r => {
    const read = reads.get(r);
    return read?.entry !== context.entry || read.conversationId !== context.conversationId;
  })) fail('Read the selected originals in this conversation first.', 409);

  const previous = selected.map(r => r.delivery);
  const at = mailbox.now();
  for (const r of selected) {
    r.readAt = at;
    r.delivery = { status: 'inbox', reason: 'batch-read' };
  }
  try { mailbox.save(selected); } catch (error) {
    selected.forEach((r, i) => { r.readAt = null; r.delivery = previous[i]; });
    throw error;
  }
  for (const r of selected) {
    reads.delete(r);
    mailbox.observe(r);
    void mailbox.view(r, { refreshReceipt: false }).then(value => mailbox.publish(value)).catch(() => {});
  }
  return { acknowledged: ids, readAt: at };
}
