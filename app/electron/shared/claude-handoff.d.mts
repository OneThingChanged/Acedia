type TextBlock = { role: "user" | "assistant" | "tool"; kind: string; text?: string; isError?: boolean };
export function claudeHandoffText(blocks: readonly TextBlock[]): { role: "user" | "assistant"; kind: "text"; text: string }[];
