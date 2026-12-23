import { useEffect, useState } from 'react';
import { invoke } from '../platform/runtime';
import { useAppLanguage } from '../lib/appLanguage';

type Catalog = {
  projects: { id:string; name:string }[];
  connections: { id:string; name:string; projectId:string; lastSeen?:number }[];
  config?: unknown;
};

export function ExternalMailboxSettings() {
  const { text } = useAppLanguage();
  const [data, setData] = useState<Catalog>();
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const config = data?.config ? JSON.stringify(data.config, null, 2) : '';

  async function manage(action: 'register' | 'revoke' | 'list', id?:string) {
    setBusy(true);
    setError('');
    try {
      const response = await invoke<Catalog>('external_mailbox', { action, id, name, projectId });
      setData(response);
      setCopied(false);
      if (action === 'register') setName('');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => { void manage('list'); }, []);
  return <section className="app-settings-section">
    <h3>Claude Desktop · MCP</h3>
    <p className="agent-hint">{text(
      '이 PC의 Claude Desktop에서 선택한 프로젝트의 실행 중인 로컬 Codex·Claude 세션에 메시지를 보냅니다. 같은 연결을 쓰는 모든 대화가 수신함을 공유합니다. 답장은 Claude에 요청할 때 조회됩니다.',
      'Send messages to running local Codex and Claude sessions in one project. All chats using this connector share an inbox. Ask Claude to check for replies.'
    )}</p>
    {config ? <>
      <p>{text('인증 정보는 지금만 표시됩니다. Claude Desktop의 claude_desktop_config.json에 mcpServers 항목을 병합한 뒤 Claude를 완전히 종료하고 다시 실행하세요. Node.js가 필요합니다. 이 설정을 채팅이나 저장소에 공유하지 마세요.',
        'Shown once. Merge the mcpServers entry into Claude Desktop’s claude_desktop_config.json and restart Claude completely. Node.js required. Keep this secret out of chats and repositories.')}</p>
      <textarea readOnly rows={7} style={{width:'100%'}} aria-label="MCP JSON" value={config} onFocus={e => e.target.select()} />
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(config); setCopied(true); }
        catch { setError(text('설정 내용을 직접 복사하세요.', 'Select and copy the configuration manually.')); }
      }}>{copied ? text('복사됨','Copied') : text('설정 복사','Copy configuration')}</button>
      <button type="button" onClick={() => setData(prev => prev && {...prev, config:undefined})}>{text('설정 닫기','Dismiss configuration')}</button>
    </> : <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <select aria-label={text('허용 프로젝트','Allowed project')} value={projectId} onChange={e => setProjectId(e.target.value)}>
        <option value="">{text('프로젝트 선택','Select project')}</option>
        {data?.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <input maxLength={60} placeholder={text('외부 세션 이름','External session name')} value={name} onChange={e => setName(e.target.value)} />
      <button type="button" disabled={busy || !projectId || !name.trim()} onClick={() => void manage('register')}>{text('외부 세션 등록','Register external session')}</button>
      <button type="button" disabled={busy} onClick={() => void manage('list')}>{text('새로고침','Refresh')}</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {data?.connections.map(c => <div key={c.id} className="app-about-row">
      <span>{c.name} · {data.projects.find(p => p.id === c.projectId)?.name || c.projectId}
        <small style={{display:'block',overflowWrap:'anywhere'}}>{c.id} · {c.lastSeen ? new Date(c.lastSeen).toLocaleString() : text('이번 실행 중 연결 기록 없음','No calls since startup')}</small>
      </span>
      <button type="button" disabled={busy || !!config} onClick={() => {
        if (confirm(text('이 연결의 메시지 접근을 해제할까요?', 'Revoke messaging access for this connector?'))) void manage('revoke', c.id);
      }}>{text('연결 해제','Revoke')}</button>
    </div>)}
  </section>;
}
