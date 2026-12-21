import fs from 'node:fs';
import path from 'node:path';

const validId = id => typeof id === 'string' && !!id.trim() && id.length <= 256 && !/[\x00-\x1f]/.test(id);

// One writer in the Electron main process. Individual edits never replace another client's list.
export class SessionFavorites {
  constructor(directory, publish = () => {}) {
    this.file = path.join(directory, 'session-favorites.json');
    this.publish = publish;
  }
  read() {
    if (!this.state) {
      try {
        const state = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (!Array.isArray(state.ids) || !state.ids.every(validId) || !Number.isSafeInteger(state.revision)) throw Error('Invalid favorites');
        this.state = state;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        this.state = { ids: [], revision: 0, migrated: false };
      }
    }
    return this.state;
  }
  forAgents(agents) {
    try {
      const { ids, revision } = this.read();
      const visible = new Set(agents.map(agent => agent.id));
      return { revision, ids: ids.filter(id => visible.has(id)) };
    } catch { return null; } // A damaged preference file must not break the terminal feed.
  }
  migrate(ids) {
    const current = this.read();
    if (current.migrated) return current;
    if (!Array.isArray(ids) || !ids.every(validId)) throw Error('Invalid favorite IDs');
    return this.commit(new Set([...current.ids, ...ids]), true);
  }
  set(id, favorite) {
    if (!validId(id) || typeof favorite !== 'boolean') throw Error('Invalid session favorite');
    const current = this.read(), ids = new Set(current.ids);
    if (ids.has(id) === favorite) return current;
    if (favorite) ids.add(id); else ids.delete(id);
    return this.commit(ids, current.migrated);
  }
  commit(ids, migrated) {
    const next = { revision: this.state.revision + 1, ids: [...ids], migrated };
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(next), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
    this.state = next;
    this.publish(next);
    return next;
  }
}
