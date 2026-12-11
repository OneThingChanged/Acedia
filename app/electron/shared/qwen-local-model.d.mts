export type QwenLocalModel = { baseUrl: string; model: string };
export function normalizeQwenLocalModel(value: unknown): QwenLocalModel | null;
export function sameQwenLocalModel(left: unknown, right: unknown): boolean;
