import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { launchOptionsProblem, normalizeLaunchOptions } from '../shared/launch-options.mjs';
import { normalizeQwenLocalModel } from '../shared/qwen-local-model.mjs';
import { createQwenLocalModelStartup, probeQwenLocalModel, qwenLocalModelLaunchArgs } from './qwen-local-model.mjs';

const model = { baseUrl: 'http://127.0.0.1:8080/v1', model: 'qwen3.5:9b-q4_K_M' };
const refused = { ready: false, reason: 'unreachable', connectionRefused: true };
const ready = { ready: true, reason: 'ready', models: [model.model] };
const registration = {
  connection: model, powerShellPath: 'C:/Program Files/PowerShell/7/pwsh.exe',
  scriptPath: 'D:/LocalLLM/scripts/start-acedia-llama.ps1',
};
const registrations = [];

afterEach(() => {
  for (const file of registrations.splice(0)) {
    fs.unlinkSync(file);
    fs.rmdirSync(path.dirname(file));
  }
});

function startupFixture(probe, run, config = registration) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acedia-qwen-startup-'));
  const file = path.join(dir, 'qwen-local-model-startup.json');
  fs.writeFileSync(file, JSON.stringify(config));
  registrations.push(file);
  return createQwenLocalModelStartup({ file, platform: 'win32', probe, run });
}

it('stores a canonical loopback connection and keeps ordinary launch options intact', () => {
  const qwenLocalModel = { ...model, baseUrl: 'http://localhost:8080/' };
  expect(normalizeLaunchOptions({ qwenLocalModel, args: ['--debug'], env: [{ name: 'EXPERIMENT', value: '1' }] }))
    .toMatchObject({ qwenLocalModel: model, args: ['--debug'], env: [{ name: 'EXPERIMENT', value: '1' }] });
  expect(launchOptionsProblem({ qwenLocalModel, args: ['--openai-base-url=https://another.invalid'] })).toBe('qwenLocalModelArgs');
  expect(launchOptionsProblem({ args: ['--model=existing-qwen'] })).toBeNull();
});

it.each(['https://example.com/v1', 'http://127.0.0.1.example.com/v1', 'http://user@127.0.0.1/v1', 'http://127.0.0.1/v1?q=1'])
('rejects a non-loopback or credential-bearing address %s', baseUrl => {
  expect(normalizeQwenLocalModel({ ...model, baseUrl })).toBeNull();
});

it('checks the advertised model through a direct, no-redirect request and reports connection errors', async () => {
  const fetch = vi.fn(async () => Response.json({ data: [{ id: model.model }] }));
  expect(await probeQwenLocalModel(model, fetch)).toEqual({ ready: true, reason: 'ready', models: [model.model] });
  expect(fetch).toHaveBeenCalledWith(model.baseUrl + '/models', expect.objectContaining({ redirect: 'error' }));
  expect(await probeQwenLocalModel({ ...model, model: 'missing' }, fetch)).toMatchObject({ ready: false, reason: 'model-not-found' });
  fetch.mockRejectedValueOnce(new Error('connection refused'));
  expect(await probeQwenLocalModel(model, fetch)).toEqual({ ready: false, reason: 'unreachable' });
  fetch.mockRejectedValueOnce(new Error('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
  expect(await probeQwenLocalModel(model, fetch)).toEqual(refused);
});

it('shares one cold start and waits for the registered model before completing both launches', async () => {
  const probe = vi.fn().mockResolvedValueOnce(refused).mockResolvedValue(ready);
  let finish;
  const launch = vi.fn(() => new Promise(resolve => { finish = resolve; }));
  const startup = startupFixture(probe, launch);
  expect(startup.configured(model)).toBe(true);
  const first = startup.ensure(model);
  const second = startup.ensure(model);
  await Promise.resolve();
  expect(launch).toHaveBeenCalledExactlyOnceWith(registration);
  expect(probe).toHaveBeenCalledTimes(1);
  finish();
  await expect(Promise.all([first, second])).resolves.toEqual([ready, ready]);
  await expect(startup.ensure(model)).resolves.toEqual(ready);
  expect(launch).toHaveBeenCalledTimes(1);
  expect(probe).toHaveBeenCalledTimes(3);
});

it('starts only the exact registered connection and leaves reachable servers alone', async () => {
  const probe = vi.fn().mockResolvedValue(refused);
  const run = vi.fn();
  const startup = startupFixture(probe, run);
  const different = { ...model, model: 'another-model' };
  expect(startup.configured(different)).toBe(false);
  await expect(startup.ensure(different)).resolves.toEqual(refused);
  await expect(startup.ensure({ ...model, baseUrl: 'http://127.0.0.1:8081/v1' })).resolves.toEqual(refused);
  for (const status of [ready, { ready: false, reason: 'model-not-found' },
    { ready: false, reason: 'http-error', statusCode: 503 }, { ready: false, reason: 'unreachable' }]) {
    probe.mockResolvedValueOnce(status);
    await expect(startup.ensure(model)).resolves.toEqual(status);
  }
  expect(run).not.toHaveBeenCalled();
});

it('reports the helper failure and permits a later launch to retry', async () => {
  const probe = vi.fn().mockResolvedValue(refused);
  const run = vi.fn().mockRejectedValueOnce(new Error('startup helper failed')).mockResolvedValue(undefined);
  const startup = startupFixture(probe, run);
  await expect(startup.ensure(model)).rejects.toThrow('startup helper failed');
  probe.mockResolvedValueOnce(refused).mockResolvedValueOnce(ready);
  await expect(startup.ensure(model)).resolves.toEqual(ready);
  expect(run).toHaveBeenCalledTimes(2);
});

it('rejects an invalid registration before running a helper', async () => {
  const run = vi.fn();
  const startup = startupFixture(vi.fn().mockResolvedValue(refused), run, { ...registration, scriptPath: '//host/share/start.ps1' });
  expect(startup.configured(model)).toBe(false);
  await expect(startup.ensure(model)).rejects.toThrow('PowerShell');
  expect(run).not.toHaveBeenCalled();
});

it('binds Qwen launch to the selected model and leaves the parent environment alone', () => {
  const parent = { OpenAI_API_KEY: 'existing', OPENAI_BASE_URL: 'https://existing.invalid', HTTPS_PROXY: 'http://proxy.invalid', KEEP: '1' };
  const child = { ...parent };
  expect(qwenLocalModelLaunchArgs(model, child)).toEqual(expect.arrayContaining([
    '--auth-type=openai', '--openai-api-key=acedia-local', '--openai-base-url=' + model.baseUrl, '--model=' + model.model,
  ]));
  expect(child).not.toHaveProperty('OpenAI_API_KEY');
  expect(child).not.toHaveProperty('OPENAI_BASE_URL');
  expect(child).not.toHaveProperty('HTTPS_PROXY');
  expect(child.KEEP).toBe('1');
  expect(parent.OpenAI_API_KEY).toBe('existing');
});
