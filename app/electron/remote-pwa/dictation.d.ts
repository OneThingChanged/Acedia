export function createDictation(workerUrl: string, status: (phase: string, message: string) => void,
  insert: (text: string) => void): { toggle(): Promise<void>; cancel(): void; readonly busy: boolean };
