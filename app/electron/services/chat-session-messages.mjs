import { createHash } from 'node:crypto';
import { normalizeHandoffText } from './session-delivery.mjs';
import { isSessionMessageNotification } from './session-messages.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const envelope = /^\[Acedia handoff: ([0-9a-f-]{36})\]\nFrom: ([^\n]*)\n\n([\s\S]*)$/;
const namedMailbox = /^\[Acedia handoff: ([0-9a-f-]{36})\] From: ([^\n]+) \| (Acedia session message [^\n]*)$/;
const handoff = /^\[Acedia handoff: ([0-9a-f-]{36})\]/;
const reference = /^Acedia session message ([0-9a-f-]{36})\./;

/** Read-only presentation of a received envelope. Never call inbox.receive():
 * a person viewing Chat is not evidence that the receiving AI read or started.
 * Resolve only this page, and keep the stored/provider text and cursor intact.
 */
export function presentChatSessionMessages(result, { agentId, messages, deliveries }) {
  if (!result?.blocks?.some(b => b.role === 'user' && b.kind === 'text' && b.text?.trimStart().startsWith('[Acedia handoff: '))) return result;
  const incoming = new Map((messages?.unavailable ? [] : messages?.records || [])
    .filter(r => r.targetId === agentId).map(r => [r.messageId, r]));
  const receipts = new Map([...(deliveries?.unavailable ? [] : deliveries?.records?.values() || [])]
    .filter(r => r.targetId === agentId).map(r => [r.deliveryId, r]));
  let changed = false;
  const blocks = result.blocks.map(block => {
    if (block.role !== 'user' || block.kind !== 'text' || typeof block.text !== 'string') return block;
    const text = normalizeHandoffText(block.text);
    const deliveryId = handoff.exec(text)?.[1];
    if (!deliveryId) return block;
    let delivery = receipts.get(deliveryId);
    if (delivery && (delivery.messageHash !== hash(text)
      || delivery.conversationId && result.sessionId && delivery.conversationId !== result.sessionId)) return block;
    // Read from the recorded local file, never from a path in transcript text.
    const content = delivery?.inputFile ? deliveries.readInputFile(delivery) || '' : text;
    const named = namedMailbox.exec(content);
    const match = named || envelope.exec(content);
    if (!match && !delivery?.inputFile) return block;
    const [, originalDeliveryId, from, body] = match || [];
    if (match && originalDeliveryId !== deliveryId) return block;
    const id = body?.match(reference)?.[1];
    const stored = id && isSessionMessageNotification(body, id) ? incoming.get(id) || (!messages?.unavailable && messages?.findRecord?.(id)) : null;
    const record = stored?.targetId === agentId ? stored : null;
    // Completed delivery receipts rotate out of the hot history. The inbox
    // still pins the exact notification/delivery and conversation; no archive
    // scan or provider transcript mutation is needed for old chat pages.
    if (!delivery && record?.notify && record.delivery?.deliveryId === deliveryId
      && from === (named ? record.delivery.terminalFrom ?? record.delivery.notificationFrom : 'Acedia session')
      && record.notificationKey === 'text_' + id.replace(/-/g, '') && isSessionMessageNotification(body, id)) {
      delivery = { ...record, conversationId: record.pinConversationId, requestKey: record.notificationKey };
    }
    if (!delivery
      || delivery.conversationId && result.sessionId && delivery.conversationId !== result.sessionId) return block;
    let message = body ?? null, messageId;
    if (id) {
      // A UUID in arbitrary prose is not an inbox reference. Check the entire
      // generated notification and its durable source/target/request binding.
      if (!isSessionMessageNotification(body, id)) return block;
      if (record && (record.sourceId !== delivery.sourceId || record.notificationKey !== delivery.requestKey)) return block;
      message = record?.message ?? null;
      messageId = id;
    }
    changed = true;
    return { ...block, sessionMessage: {
      deliveryId, ...(messageId ? { messageId } : {}),
      sourceId: delivery.sourceId, sourceName: delivery.sourceName || delivery.sourceId,
      targetId: delivery.targetId, targetName: delivery.targetName || delivery.targetId,
      message, createdAt: record?.createdAt ?? delivery.createdAt,
      ...(record?.transport === 'native' ? { transport: 'native' } : {}),
      ...(!record?.readAt ? {} : { readAt: record.readAt }),
      ...((delivery.startedAt || record?.delivery?.startedAt) ? { startedAt: delivery.startedAt || record.delivery.startedAt } : {}),
    } };
  });
  return changed ? { ...result, blocks } : result;
}
