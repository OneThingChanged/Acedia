import fs from 'node:fs';
import path from 'node:path';
import { AccountPoolRpc } from './account-pool-rpc.mjs';
import { verifyNativeStartupHooks } from './startup-hook-proof.mjs';
import { findExecutableOnPath } from './executable-path.mjs';

function scoped(proof, allowedRoot) {
  const root = allowedRoot();
  if (!root || !path.isAbsolute(root)) return false;
  const relative = path.relative(fs.realpathSync(root), proof.cwd);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

// A direct TUI has no live hooks/list connection. Never drive its Trust all
// button from another process's inventory. Bind individual key/hash pairs
// for this launch only, leaving any extra or subsequently edited hooks pending.
export async function directHookArgs({ capture, allowedRoot, env, executable, createRpc = (command, cwd) =>
  new AccountPoolRpc(command, env, cwd) }) {
  let rpc;
  try {
    const proof = capture();
    if (!proof || !scoped(proof, allowedRoot) || /['\x00-\x1f]/.test(proof.cwd)) return [];
    const file = executable || findExecutableOnPath('codex.exe', { env });
    if (!file || !path.isAbsolute(file) || path.basename(file).toLowerCase() !== 'codex.exe') return [];
    // Use the already authorized folder only in this read-only inventory
    // process so Codex can include its hooks before first folder confirmation.
    rpc = createRpc({ file, args: ['app-server', '-c', "projects={'" + proof.cwd + "'={trust_level='trusted'}}"] }, proof.cwd);
    await rpc.call('initialize', { clientInfo: { name: 'acedia_hooks', title: 'Acedia Hooks', version: '1.0.0' } }, 3500);
    rpc.send({ method: 'initialized' });
    const { data } = await rpc.call('hooks/list', { cwds: [proof.cwd] }, 3500);
    const current = capture();
    if (!current || current.cwd !== proof.cwd || current.home !== proof.home || current.fingerprint !== proof.fingerprint
      || !scoped(current, allowedRoot) || !verifyNativeStartupHooks(data, current)) return [];
    const entries = [];
    for (const hook of data[0].hooks) {
      if (!['modified', 'untrusted'].includes(hook.trustStatus)) continue;
      if (!hook.enabled || /['\x00-\x1f]/.test(hook.key) || !hook.key.startsWith(hook.sourcePath + ':')) return [];
      entries.push("'" + hook.key + "'={trusted_hash='" + hook.currentHash + "'}");
    }
    const override = 'hooks.state={' + entries.join(',') + '}';
    return entries.length && override.length < 6000 ? ['-c', override] : [];
  } catch {
    // Unsupported Codex, missing evidence or timeout: leave native review intact.
    return [];
  } finally { rpc?.close(); }
}
