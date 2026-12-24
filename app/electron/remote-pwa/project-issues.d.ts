import type { createTaskFlowView } from './task-flow.js';

export function issueBoard(root: HTMLElement, options: Parameters<typeof createTaskFlowView>[1]): {
  enter(): void;
  leave(): void;
};
