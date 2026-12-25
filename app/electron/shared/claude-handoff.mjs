// Keep the last actual request even if a long tool run produced many replies.
// Never forward tool output, reasoning, prior handoff envelopes or attachments.
export function claudeHandoffText(blocks) {
  const result = [];
  let requested = false;
  for (const block of blocks || []) {
    if (block.role === 'user') {
      if (block.kind === 'image') {
        result.length = 0;
        requested = false;
        continue;
      }
      if (block.kind !== 'text' || !block.text?.trim()) continue;
      result.length = 0;
      requested = !/^\s*\[(?:계정 전환 작업 인계|Account switch handoff)\]/i.test(block.text);
    }
    if (!requested || block.kind !== 'text' || !['user', 'assistant'].includes(block.role)
      || !block.text?.trim() || block.isError) continue;
    if (block.role === 'assistant' && /^(?:you(?:'|’)ve hit your .*limit|claude usage limit reached)/i.test(block.text.trim())) continue;
    if (result.length === 2) result.pop();
    result.push({ role: block.role, kind: 'text', text: block.text.slice(0, 900) });
  }
  return result[0]?.role === 'user' ? result : [];
}
