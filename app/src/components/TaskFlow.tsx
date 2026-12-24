import { useEffect, useRef, useState } from 'react';
import { createTaskFlowView } from '../../electron/remote-pwa/task-flow.js';
import { issueBoard } from '../../electron/remote-pwa/project-issues.js';
import '../../electron/remote-pwa/task-flow.css';
import { invoke } from '../platform/runtime';
import { useNativeViewOcclusion } from '../hooks/useNativeViewOcclusion';

export function ProjectIssues({ projectId, onOpenSession }: { projectId: string; onOpenSession: (id: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const openRef = useRef(onOpenSession);
  openRef.current = onOpenSession;
  useEffect(() => {
    if (!root.current) return;
    // Isolate async renders from previous mounts, including StrictMode remounts.
    const host = document.createElement('div');
    root.current.append(host);
    const view = issueBoard(host, {
      projectId,
      api: (action, body) => invoke('task_orchestration', { action, body }),
      openSession: id => openRef.current(id),
    });
    view.enter();
    return () => { view.leave(); host.remove(); };
  }, [projectId]);
  return <div className="task-flow wb-issues" ref={root} />;
}

export function TaskFlow({ ownerId, projectId, onOpenSession }: { projectId?: string; ownerId?: string; onOpenSession?: (id: string) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const openRef = useRef(onOpenSession); openRef.current = onOpenSession;
  useEffect(() => {
    if (!root.current) return;
    const view = createTaskFlowView(root.current, { ownerId, projectId,
      api: (action, body) => invoke('task_orchestration', { action, body }),
      openSession: id => openRef.current ? openRef.current(id) : window.dispatchEvent(new CustomEvent('acedia:open-task-session', { detail: id })),
    });
    view.enter(); return () => view.destroy();
  }, [ownerId, projectId]);
  return <div ref={root} style={{ height: '100%', minHeight: 0 }} />;
}

export function TaskFlowDialog({ ownerId, projectId, onOpenSession, onClose }: { projectId?: string; onOpenSession?: (id: string) => void; ownerId?: string; onClose: () => void }) {
  useNativeViewOcclusion();
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return <section className="task-dialog" role="dialog" aria-label="작업 분담"><button className="task-dialog-close" onClick={onClose}>닫기</button><TaskFlow ownerId={ownerId} projectId={projectId} onOpenSession={onOpenSession}/></section>;
}

export function TaskFlowButton({ ownerId }: { ownerId: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="chat-task-control" onClick={() => setOpen(true)}>작업 흐름</button>{open && <TaskFlowDialog ownerId={ownerId} onClose={() => setOpen(false)}/>}</>;
}
