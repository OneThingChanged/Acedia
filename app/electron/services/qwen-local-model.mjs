import { normalizeQwenLocalModel } from '../shared/qwen-local-model.mjs';

const localKey = 'acedia-local';

export async function probeQwenLocalModel(value, fetchImpl = fetch) {
  const config = normalizeQwenLocalModel(value);
  if (!config) return { ready: false, reason: 'invalid-settings' };
  let response;
  try {
    response = await fetchImpl(config.baseUrl + '/models', {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + localKey },
      redirect: 'error', signal: AbortSignal.timeout(3500),
    });
  } catch { return { ready: false, reason: 'unreachable' }; }
  if (!response.ok) {
    await response.body?.cancel();
    return { ready: false, reason: 'http-error', statusCode: response.status };
  }
  let catalog;
  try { catalog = await response.json(); } catch { return { ready: false, reason: 'invalid-model-list' }; }
  if (!Array.isArray(catalog?.data)) return { ready: false, reason: 'invalid-model-list' };
  const models = catalog.data.map(item => item?.id).filter(id => typeof id === 'string' && id.length <= 256);
  const ready = models.includes(config.model);
  return { ready, reason: ready ? 'ready' : 'model-not-found', models: models.slice(0, 100) };
}

export function qwenLocalModelLaunchArgs(config, environment) {
  // Use the explicitly selected loopback provider and a placeholder key.
  // Inherited cloud credentials, proxies and auxiliary models must not take over.
  for (const key of Object.keys(environment)) {
    if (/^(?:openai_(?:api_key|base_url|model)|(?:https?|all|no)_proxy|qwen_code_models_dev)$/i.test(key)) delete environment[key];
  }
  environment.NO_PROXY = '*';
  environment.QWEN_CODE_MODELS_DEV = '0';
  return ['--auth-type=openai', '--openai-api-key=' + localKey, '--openai-base-url=' + config.baseUrl,
    '--model=' + config.model, '--advisor=off', '--telemetry=false'];
}
