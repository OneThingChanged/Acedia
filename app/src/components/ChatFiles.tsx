import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNativeViewOcclusion } from "../hooks/useNativeViewOcclusion";
import { ImageContextMenu } from "./ImageContextMenu";
import { copyImagePath, type ImagePathOpener } from "../lib/imageActions";
import { isChatHtmlPath, isChatImagePath } from "../lib/chatPaths";
import { useAppLanguage } from "../lib/appLanguage";
import { invoke } from "../platform/runtime";
import type { ConversationArtifact, TextFileResult } from "../platform/ipcContract";
import { ChatIcon } from "./ChatIcon";
import { ChatDiff, type DiffReviewLine } from "./ChatDiff";
import { isChangedDocument, locateReviewedLine } from "../lib/chatFiles";
import "./ChatFiles.css";

const INLINE_FILES = 3;
type ReviewNote = DiffReviewLine & { path: string; comment: string };
const reviewKey = (path: string, row: DiffReviewLine) => JSON.stringify([path, row.index, row.line.type, row.line.text]);
function displayPath(value: string, folder?: string) {
  const normalized = value.replace(/\\/g, "/"), root = folder?.replace(/\\/g, "/").replace(/\/$/, "");
  return root && normalized.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? normalized.slice(root.length + 1) : normalized;
}
function ChangeStats({ file }: { file: ConversationArtifact }) {
  const { text } = useAppLanguage();
  return file.change?.additions != null ? <span className="chat-change-stats"><span>+{file.change.additions}</span><span>−{file.change.deletions}</span></span>
    : <span className="chat-change-unknown">{file.change?.operation === "delete" ? text("삭제됨", "Deleted") : text("수정됨", "Modified")}</span>;
}
function ChangedFile({ file, folder, initiallyOpen, onOpen, onReview }: { file: ConversationArtifact; folder?: string; initiallyOpen: boolean; onOpen: (file: ConversationArtifact) => void; onReview?: (row: DiffReviewLine) => void }) {
  const { text } = useAppLanguage();
  const [expanded, setExpanded] = useState(initiallyOpen);
  return <details className="chat-changed-file" open={expanded} onToggle={event => { if (event.target === event.currentTarget) setExpanded(event.currentTarget.open); }}>
    <summary><span title={file.path}>{displayPath(file.path, folder)}</span><ChangeStats file={file} /></summary>
    {expanded && <div className="chat-change-preview">{file.change?.diff.length ? <ChatDiff diff={file.change.diff} review={onReview ? row => <button type="button" className="chat-review-add" onClick={() => onReview(row)} title={text("이 줄에 검수 의견 달기", "Review this line")} aria-label={text(`변경 줄 ${row.index + 1}에 의견 달기`, `Review diff line ${row.index + 1}`)}>＋</button> : undefined} /> : <p>{text("이 파일의 상세 수정 내역은 기록에 없습니다.", "Detailed changes are not available for this file.")}</p>}
      {file.change?.truncated && <p>{text("긴 변경 내역의 일부만 표시합니다.", "Showing part of a long change.")}</p>}
      {file.change?.operation !== "delete" && <button type="button" className="chat-files-more" onClick={() => onOpen(file)}>{text("파일 열기", "Open file")}<ChatIcon name="open" /></button>}
    </div>}
  </details>;
}
function artifactBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function FileRow({ file, folder, expanded, onOpen }: { file: ConversationArtifact; folder?: string; expanded?: boolean; onOpen: (file: ConversationArtifact, reveal?: boolean) => void }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const name = file.path.split(/[\\/]/).pop() || file.path;
  const image = isChatImagePath(file.path);
  return <><button type="button" className="chat-artifact" title={file.path} onClick={event => onOpen(file, (event.ctrlKey || event.metaKey) && (image || isChatHtmlPath(file.path)))}
    onContextMenu={event => { if (!image) return; event.preventDefault(); event.stopPropagation(); setMenu({ x: event.clientX, y: event.clientY }); }}>
    <span className="chat-artifact-icon" aria-hidden="true"><ChatIcon name="file" /></span>
    <span className="chat-artifact-copy"><span className="chat-artifact-name">{name}</span>
      {expanded && <span className="chat-file-path">{file.path}</span>}
      <span className="chat-artifact-caption">{file.kind.toUpperCase()} · {artifactBytes(file.size)}</span></span>
    <ChatIcon name="open" />
  </button>{menu && <ImageContextMenu {...menu} onClose={() => setMenu(null)} onCopy={() => copyImagePath(file.path, folder)} onOpen={() => onOpen(file)} onReveal={() => onOpen(file, true)} />}</>;
}

function FileGroups({ files, totalFiles = files, folder, expanded, viewAllButton, onOpen }: { files: ConversationArtifact[]; totalFiles?: ConversationArtifact[]; folder?: string; expanded?: boolean; viewAllButton?: ReactNode; onOpen: (file: ConversationArtifact, reveal?: boolean) => void }) {
  const { text } = useAppLanguage();
  const groups = (["output", "reference"] as const).map(usage => {
    const group = files.filter(file => (file.usage ?? "reference") === usage);
    const count = totalFiles.filter(file => (file.usage ?? "reference") === usage).length;
    if (!count) return null;
    const label = usage === "output" ? text("생성·수정 파일", "Created or modified files") : text("관련 파일", "Related files");
    const className = `chat-file-group chat-files-${usage}`;
    const list = group.length > 0 && <div className="chat-artifact-list">{group.map(file => <FileRow key={file.path} file={file} folder={folder} expanded={expanded} onOpen={onOpen} />)}</div>;
    if (usage === "reference" && !expanded) return <details key={usage} className={className}>
      <summary className="chat-artifacts-heading">{label} · {count}</summary>
      {list}
      {viewAllButton}
    </details>;
    return <section key={usage} className={className} aria-label={label}>
      <div className="chat-artifacts-heading">{label} · {count}</div>
      {list}
    </section>;
  });
  return <>{groups}{!totalFiles.some(file => file.usage !== "output") && viewAllButton}</>;
}

function FileDialog({ files, onOpen, onClose, error, changes, folder, selectedPath, notes, onNotes, onSendReview }: { files: ConversationArtifact[]; onOpen: (file: ConversationArtifact, reveal?: boolean) => void; onClose: () => void; error: string; changes?: boolean; folder?: string; selectedPath?: string; notes: Record<string, ReviewNote>; onNotes: (notes: Record<string, ReviewNote>) => void; onSendReview?: (message: string) => boolean }) {
  const { text } = useAppLanguage();
  useNativeViewOcclusion();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewConfirmation, setReviewConfirmation] = useState("");
  const [activeNote, setActiveNote] = useState<string>();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    search.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); onClose(); }
      if (event.key !== "Tab") return;
      const elements = [...root.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, summary, [tabindex="0"]')].filter(element => element.getClientRects().length > 0);
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keys, true);
    return () => { document.removeEventListener("keydown", keys, true); if (previous?.isConnected) previous.focus(); };
  }, [onClose]);
  const filtered = files.filter(file => file.path.toLowerCase().includes(query.trim().toLowerCase()));
  const selectedNote = activeNote ? notes[activeNote] : undefined;
  const readyNotes = Object.entries(notes).filter(([, note]) => note.comment.trim());
  const noteLocation = (note: ReviewNote) => `${displayPath(note.path, folder)}${note.newLine !== undefined ? `:${note.newLine}` : note.oldLine !== undefined ? text(` (이전 ${note.oldLine}행)`, ` (old line ${note.oldLine})`) : text(` (변경 내역 ${note.index + 1}행)`, ` (diff row ${note.index + 1})`)}`;
  const openNote = (path: string, row: DiffReviewLine) => {
    const key = reviewKey(path, row);
    if (!notes[key]) onNotes({ ...notes, [key]: { ...row, path, comment: "" } });
    setActiveNote(key);
    setReviewError("");
  };
  const sendNotes = async () => {
    if (reviewBusy || !readyNotes.length) return;
    if (readyNotes.length > 20) {
      setReviewError(text("한 번에 최대 20개의 검수 의견을 보낼 수 있습니다.", "Send up to 20 review notes at a time."));
      return;
    }
    setReviewBusy(true);
    setReviewError("");
    const currentFiles = new Map<string, Promise<string[] | null>>();
    let changed = false;
    const anchored = await Promise.all(readyNotes.map(async ([, note]) => {
      if (!folder || note.newLine === undefined) return { note, location: noteLocation(note) };
      const path = displayPath(note.path, folder);
      if (!currentFiles.has(path)) currentFiles.set(path, /^[a-z]:|^[\\/]|(?:^|\/)\.\.(?:\/|$)/i.test(path) ? Promise.resolve(null)
        : invoke<TextFileResult>("read_text_file", { folder, relativePath: path }).then(value => value.kind === "text" ? value.content.split(/\r?\n/) : null).catch(() => null));
      const { currentLine, changed: moved } = locateReviewedLine(await currentFiles.get(path), note.newLine, note.line.text);
      if (!moved) return { note, location: noteLocation(note) };
      changed = true;
      return { note, location: currentLine !== null
        ? text(`${path}:${currentLine} (검수 당시 ${note.newLine}행)`, `${path}:${currentLine} (reviewed at line ${note.newLine})`)
        : text(`${noteLocation(note)} (현재 위치 미확인)`, `${noteLocation(note)} (current location unverified)`) };
    }));
    const message = [text("이 세션의 변경 내역에 대한 검수 의견입니다. 각 위치와 원본 코드를 현재 파일과 대조한 후 반영해 주세요.", "Review feedback for this session's changes. Match each quoted line against the current file before applying the feedback."),
      ...anchored.map(({ note, location }) => `- ${location}\n  ${text("검수한 줄", "Reviewed line")} ${JSON.stringify(note.line.text)}\n  ${note.comment.trim()}`)].join("\n\n");
    setReviewBusy(false);
    if (changed && reviewConfirmation !== message) {
      setReviewConfirmation(message);
      setReviewError(text(`검수 이후 파일의 줄이 바뀌었어요. 위치를 확인한 뒤 다시 눌러 주세요. ${anchored.map(({ location }) => location).join(' · ')}`, `Reviewed lines have changed. Check these locations, then click again. ${anchored.map(({ location }) => location).join(' · ')}`));
      return;
    }
    if (message.length > 16384 || !onSendReview?.(message)) {
      setReviewError(message.length > 16384 ? text("의견을 16,384자 이하로 나누어 보내 주세요.", "Send review notes in batches of up to 16,384 characters.") : text("같은 대화가 활성화되어야 의견을 전달할 수 있습니다.", "Open the active conversation to send these notes."));
      return;
    }
    onNotes({});
    onClose();
  };
  return <div className="chat-files-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={root} className="chat-files-dialog chat-view-modern" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
      <header className="chat-files-header"><div><h2 id={`${id}-title`}>{changes ? text("이 답변의 변경 파일", "Changes from this response") : text("이 답변의 파일", "Files from this response")}</h2><p>{changes ? text("이 답변에서 수행한 수정 내역입니다. 같은 파일의 여러 수정은 합산합니다.", "Edits made in this response. Multiple edits to the same file are added together.") : text("생성·수정 파일과 참고한 파일을 모았습니다.", "Created or modified files and files referenced in this response.")}</p></div>
        <button type="button" className="chat-files-close" aria-label={text("닫기", "Close")} onClick={onClose}>×</button></header>
      <input ref={search} className="chat-files-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={text("파일명 또는 경로 검색", "Search filenames or paths")} aria-label={text("파일 검색", "Search files")} />
      <div className="chat-files-count" role="status">{query.trim() ? text(`검색 결과 ${filtered.length}개 · 전체 ${files.length}개`, `${filtered.length} matches · ${files.length} files total`) : text(`전체 ${files.length}개`, `${files.length} files total`)}</div>
      <div className="chat-files-body">{changes ? filtered.map(file => <ChangedFile key={file.path} file={file} folder={folder} initiallyOpen={file.path === selectedPath} onOpen={onOpen} onReview={onSendReview ? row => openNote(file.path, row) : undefined} />) : <FileGroups files={filtered} folder={folder} expanded onOpen={onOpen} />}{!filtered.length && <p className="chat-files-empty">{text("검색 결과가 없습니다.", "No matching files.")}</p>}</div>
      {changes && onSendReview && (selectedNote || readyNotes.length > 0) && <section className="chat-review-notes">
        {readyNotes.length > 0 && <div className="chat-review-list">{readyNotes.map(([key, note]) => <button key={key} type="button" onClick={() => setActiveNote(key)}>{noteLocation(note)}</button>)}</div>}
        {selectedNote && activeNote && <label><span>{noteLocation(selectedNote)}</span><textarea key={activeNote} autoFocus disabled={reviewBusy} maxLength={2048} aria-label={text("검수 의견", "Review note")} value={selectedNote.comment} onChange={event => { setReviewConfirmation(""); onNotes({ ...notes, [activeNote]: { ...selectedNote, comment: event.target.value } }); }} /></label>}
        <button type="button" disabled={!readyNotes.length || reviewBusy} onClick={() => void sendNotes()}>{text(`검수 의견 ${readyNotes.length}건 전달 대기열에 넣기`, `Queue ${readyNotes.length} review notes`)}</button>
      </section>}
      {(error || reviewError) && <div className="chat-composer-error" role="alert">{error || reviewError}</div>}
    </div>
  </div>;
}

export function ChatFiles({ files, folder, onOpenPath, onSendReview }: { files: ConversationArtifact[]; folder?: string; onOpenPath?: ImagePathOpener; onSendReview?: (message: string) => boolean }) {
  const { text } = useAppLanguage();
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string>();
  const [notes, setNotes] = useState<Record<string, ReviewNote>>({});
  const root = useRef<HTMLElement>(null);
  const close = useCallback(() => { setOpen(false); setChangesOpen(false); }, []);
  const openFile = async (file: ConversationArtifact, reveal = false) => {
    setError("");
    try {
      if (onOpenPath) await onOpenPath(file.path, reveal);
      else await invoke(reveal ? "reveal_local_path" : "open_local_path", { path: file.path });
      close();
    } catch { setError(text("파일을 열지 못했습니다. 경로를 확인해 주세요.", "Could not open the file. Check its path.")); }
  };
  if (!files.length) return null;
  const changed = files.filter(isChangedDocument), previews = files.filter(file => !isChangedDocument(file));
  const counted = changed.length > 0 && changed.every(file => file.change?.additions != null);
  const showChanges = (path?: string) => { setSelectedPath(path); setError(""); setChangesOpen(true); };
  const viewAllButton = previews.length > INLINE_FILES && <button type="button" className="chat-files-more" aria-haspopup="dialog" onClick={() => { setError(""); setOpen(true); }}>{text(`파일 ${previews.length}개 전체 보기`, `View all ${previews.length} files`)}<span>+{previews.length - INLINE_FILES}</span></button>;
  return <section ref={root} className="chat-artifacts" aria-label={text("이 답변의 파일", "Files from this response")}>
    {changed.length > 0 && <section className="chat-changes-card" aria-label={text("변경 파일", "Changed files")}>
      <header><ChatIcon name="file" /><div><strong>{text(`파일 ${changed.length}개 수정`, `Edited ${changed.length} files`)}</strong>{counted && <span className="chat-change-stats"><span>+{changed.reduce((sum, file) => sum + file.change!.additions!, 0)}</span><span>−{changed.reduce((sum, file) => sum + file.change!.deletions!, 0)}</span></span>}</div><button type="button" className="chat-changes-view" onClick={() => showChanges(changed[0]?.path)} aria-haspopup="dialog">{text("변경 보기", "View changes")}</button></header>
      {changed.slice(0, INLINE_FILES).map(file => <button type="button" className="chat-change-row" key={file.path} title={file.path} onClick={() => showChanges(file.path)}><span>{displayPath(file.path, folder)}</span><ChangeStats file={file} /></button>)}
      {changed.length > INLINE_FILES && <button type="button" className="chat-changes-more" aria-haspopup="dialog" onClick={() => showChanges()}>{text(`${changed.length - INLINE_FILES}개 파일 더 보기`, `Show ${changed.length - INLINE_FILES} more files`)}<ChatIcon name="chevron" /></button>}
    </section>}
    <FileGroups files={previews.slice(0, INLINE_FILES)} totalFiles={previews} folder={folder} viewAllButton={viewAllButton} onOpen={(file, reveal) => { void openFile(file, reveal); }} />
    {error && !open && <div className="chat-composer-error" role="alert">{error}</div>}
    {(open || changesOpen) && createPortal(<FileDialog files={changesOpen ? changed : previews} changes={changesOpen} folder={folder} selectedPath={selectedPath} error={error} notes={notes} onNotes={setNotes} onSendReview={onSendReview} onClose={close} onOpen={(file, reveal) => { void openFile(file, reveal); }} />, root.current?.closest(".app") || document.body)}
  </section>;
}
