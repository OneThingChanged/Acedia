import { expect, it, vi } from 'vitest';
import { launchOptionsProblem, normalizeLaunchOptions } from '../shared/launch-options.mjs';
import { normalizeQwenLocalModel } from '../shared/qwen-local-model.mjs';
import { probeQwenLocalModel, qwenLocalModelLaunchArgs } from './qwen-local-model.mjs';

const model = { baseUrl: 'http://127.0.0.1:8080/v1', model: 'qwen3.5:9b-q4_K_M' };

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
