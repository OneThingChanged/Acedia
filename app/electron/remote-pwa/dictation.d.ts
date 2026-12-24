export type VoiceSettings = { mode: 'device' | 'base' | 'small'; terms: boolean; dictionary: string };
export type Transcribe = (request: { model: 'base' | 'small'; pcm: string }) => Promise<{ text: string }>;
export function createDictation(
  workerUrl: string, status: (phase: string, message: string, preview?: string, level?: number) => void,
  insert: (text: string) => void,
  options?: { limitSeconds?: number; settings: () => VoiceSettings; transcribe: Transcribe }
): {
  toggle(): Promise<void>; cancel(): void; stop(): void; retry(): void;
  partial(): void; destroy(): void; readonly busy: boolean;
};
