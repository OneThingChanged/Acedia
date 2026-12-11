export function normalizeQwenLocalModel(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || Object.keys(raw).some(key => !['baseUrl', 'model'].includes(key))
    || typeof raw.baseUrl !== 'string' || typeof raw.model !== 'string') return null;
  const model = raw.model.trim(), address = raw.baseUrl.trim();
  if (!model || model.length > 256 || /[\x00-\x1f\x7f]/.test(raw.model)
    || !address || address.length > 512 || /[\s\\]/.test(address)) return null;
  let url;
  try { url = new URL(address); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash || /[?#]/.test(address)) return null;
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  const basePath = url.pathname.replace(/\/+$/, '') || '/v1';
  return { baseUrl: url.origin + basePath, model };
}

export function sameQwenLocalModel(left, right) {
  const a = normalizeQwenLocalModel(left), b = normalizeQwenLocalModel(right);
  return a?.baseUrl === b?.baseUrl && a?.model === b?.model;
}
