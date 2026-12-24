import { queueAction } from './queue-tools.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

const digest = key => createHash('sha256').update(key).digest('hex');
const allowed = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj)
  && Object.keys(obj).every(k => names.includes(k));
const secret = () => randomBytes(32).toString('hex');
const publicMessage = r => ({
  messageId: r.messageId, sequence: r.sequence, requestKey: r.requestKey, replyTo: r.replyTo,
  sourceId: r.sourceId, sourceName: r.sourceName, targetId: r.targetId, targetName: r.targetName,
  createdAt: r.createdAt, message: r.message, readAt: r.readAt,
  status: r.delivery?.status, startedAt: r.delivery?.startedAt,
});

// Only this registry can create an external identity. It never creates a PTY,
// impersonates a workspace session or exposes the host's general MCP endpoint.
export class ExternalMailbox {
  constructor({ file, script, catalog, active, messages }) {
    Object.assign(this, { file, script, catalog, active, messages });
    this.lastSeen = new Map();
    this.rows = [];
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(data.rows) || data.rows.some(row => !/^desktop-[a-f0-9-]{36}$/.test(row.id) ||
        typeof row.name !== 'string' || !row.projectId || !/^[a-f0-9]{64}$/.test(row.hash)) || !/^[a-f0-9]{64}$/.test(data.pipe)) throw Error('Invalid registry');
      this.rows = data.rows;
      this.pipe = data.pipe;
    } catch (e) {
      if (e.code !== 'ENOENT') this.invalid = true;
    }
    this.pipe ||= secret();
    this.address = process.platform === 'win32' ? '\\\\.\\pipe\\acedia-mail-' + this.pipe
      : path.join(path.dirname(file), 'mail-' + this.pipe.slice(0, 12) + '.sock');
  }
  save(rows) {
    const tmp = this.file + '.' + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify({ pipe: this.pipe, rows }), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, this.file);
    this.rows = rows;
  }
  lookup(id) {
    const row = this.rows.find(r => r.id === id);
    if (!row) return null;
    return { id, name: 'Claude Desktop · ' + row.name, projectId: row.projectId, externalMailbox: true };
  }
  async manage({ action, id, projectId, name }) {
    if (this.invalid) throw Error('External mailbox registry is unavailable.');
    const projects = (this.catalog().projects || []).filter(p => !p.sshHostId && p.local !== false)
      .map(({id, name}) => ({id, name}));
    let config;
    if (action === 'register') {
      if (!projects.some(p => p.id === projectId) || typeof name !== 'string' || !name.trim() ||
          name.length > 60 || /[\x00-\x1f\x7f]/.test(name) || this.rows.length >= 20)
        throw Error('Choose a local project and a valid name (20 connections maximum).');
      await this.start();
      if (this.rows.some(r => r.name === name.trim() && r.projectId === projectId) || this.rows.length >= 20) throw Error('Check existing connections.');
      const token = secret(), id = 'desktop-' + randomUUID();
      this.save([...this.rows, { id, projectId, name: name.trim(), hash: digest(token) }]);
      config = { mcpServers: { ['acedia_' + id.slice(8,16)]: {
        command: 'node', args: [this.script],
        env: { ACEDIA_MAIL_PIPE: this.address, ACEDIA_MAIL_ID: id, ACEDIA_MAIL_TOKEN: token },
      } } };
    } else if (action === 'revoke') {
      if (!this.lookup(id)) throw Error('Unknown connection.');
      this.save(this.rows.filter(r => r.id !== id));
      this.lastSeen.delete(id);
      if (!this.rows.length) this.close();
    } else if (action !== 'list') throw Error('Unknown operation.');
    if (this.rows.length) await this.start();
    return { projects, config, connections: this.rows.map(({id, name, projectId}) =>
      ({ id, name, projectId, lastSeen: this.lastSeen.get(id) })) };
  }
  async call(row, tool, args) {
    if (!this.rows.includes(row)) throw Error('Connection revoked.');
    const { agents = [], projects = [] } = this.catalog();
    const project = projects.find(p => p.id === row.projectId && !p.sshHostId && p.local !== false);
    if (!project) throw Error('Project unavailable.');
    const targets = agents.filter(a => a.projectId === row.projectId && !a.sshHostId && ['codex','claude'].includes(a.aiToolId));
    const invoke = (action, body) => this.messages().handle({ agentId: row.id, action, body });
    this.lastSeen.set(row.id, Date.now());
    const action = queueAction(tool);
    if (action) return invoke(action, args);
    if (tool === 'acedia_sessions_list' && allowed(args, [])) return {
      caller: this.lookup(row.id), project: project.name,
      sessions: targets.map(({id, name, aiToolId}) => ({id, name, aiToolId, active: this.active(id)})),
    };
    if (tool === 'acedia_session_message_send' && allowed(args, ['sessionId','message','requestKey','replyTo'])) {
      if (!targets.some(a => a.id === args.sessionId) || typeof args.message !== 'string')
        throw Error('Select a session in the registered project and provide text.');
      const sent = await invoke('message-send', { ...args, notify:true, waitMs:0 });
      return { ...publicMessage(sent), saved:true };
    }
    if (tool === 'acedia_session_message_receive' && allowed(args, ['direction','messageId','unreadOnly','after','limit','markRead'])) {
      const result = await invoke('message-receive', args);
      return { direction:result.direction, messages:result.messages.map(publicMessage), nextAfter:result.nextAfter, hasMore:result.hasMore };
    }
    throw Error('Unsupported tool or arguments.');
  }
  start() {
    if (this.server) return this.ready;
    const server = this.server = http.createServer(async (req, res) => {
      const reply = (status, data) => { res.writeHead(status, { 'Content-Type':'application/json', Connection:'close' }); res.end(JSON.stringify(data)); };
      try {
        const token = req.headers.authorization || '';
        const row = this.rows.find(r => r.id === req.headers['x-acedia-id'] && r.hash === digest(token));
        if (!row || req.method !== 'POST' || req.url !== '/') return reply(403, {error:'Invalid or revoked registration.'});
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          if ((size += chunk.length) > 256 * 1024) return reply(413, {error:'Request too large.'});
          chunks.push(chunk);
        }
        const {name, arguments: args = {}} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        reply(200, await this.call(row, name, args));
      } catch (e) {
        reply(400, { error: e.statusCode && e.statusCode < 500 ? e.message : 'Check project, session, message and request key.' });
      }
    });
    server.maxConnections = 24;
    server.requestTimeout = 15000;
    this.ready = new Promise((resolve, reject) => {
      server.on('error', () => { if (this.server === server) this.server = null; reject(Error('Mailbox unavailable.')); });
      server.listen(this.address, resolve);
    });
    return this.ready;
  }
  close() {
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
  }
}
