import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionFavorites } from './session-favorites.mjs';
import { LocalDashboardService, RemoteDashboardService } from './web-services.mjs';

const roots = [], services = [];
function directory() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-favorites-'));
  roots.push(folder);
  return folder;
}
afterEach(async () => {
  for (const service of services.splice(0)) await service.stop();
  for (const folder of roots.splice(0)) {
    if (path.dirname(folder) !== path.resolve(os.tmpdir()) || !path.basename(folder).startsWith('acedia-favorites-')) throw Error('Unexpected fixture');
    fs.rmSync(folder, { recursive: true });
  }
});

it('merges existing desktop stars only once and publishes only real changes', () => {
  const folder = directory(), publish = vi.fn(), store = new SessionFavorites(folder, publish);
  store.set('remote', true);
  expect(store.migrate(['old', 'old']).ids).toEqual(['remote', 'old']);
  store.set('old', false);
  store.set('remote', true);
  expect(publish).toHaveBeenCalledTimes(3);
  expect(new SessionFavorites(folder).migrate(['old']).ids).toEqual(['remote']);
  expect(store.forAgents([{ id: 'other' }]).ids).toEqual([]);
  expect(() => store.set('', true)).toThrow();
});

describe.each(['remote', 'dashboard'])('%s favorites', kind => {
  it('checks origin, membership and type and round-trips stars through the state feed', async () => {
    const baseDir = directory(), sessionFavorites = new SessionFavorites(baseDir);
    const agents = [{ id: 'sleeping', deferredStart: true, resumeEligible: true }];
    const stateProvider = () => ({ agents, favorites: sessionFavorites.forAgents(agents) });
    const service = kind === 'remote'
      ? new RemoteDashboardService({ baseDir, stateProvider, sessionFavorites })
      : new LocalDashboardService({ baseDir, configName: 'fixture.json', title: 'Fixture', defaultPort: 0, stateProvider, providers: { sessionFavorites } });
    if (kind === 'remote') service.config.server_port = 0;
    services.push(service);
    const { url } = await service.start();
    const post = (id, favorite, origin = url) => fetch(url + '/api/session/favorite', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ id, favorite }),
    });
    expect((await post('sleeping', true, 'https://example.com')).status).toBe(403);
    expect((await post('other', true)).status).toBe(404);
    expect((await post('sleeping', 'false')).status).toBe(400);
    expect((await post('sleeping', true)).status).toBe(200);
    const state = await fetch(url + '/api/state').then(r => r.json());
    expect(state.favorites.ids).toEqual(['sleeping']);
    expect((await post('sleeping', false)).status).toBe(200);
    expect(sessionFavorites.read().ids).toEqual([]);
  });
});
