import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { runGit } from './git-command.mjs';
import { createSessionWorktree } from './session-worktree.mjs';

it('isolates changes from the project and reuses the same worktree on a retry', async () => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'acedia-session-worktree-'));
  try {
    const project = path.join(temporary, 'project');
    await fs.mkdir(project);
    await runGit(project, ['init', '-q', '-b', 'main']);
    await fs.writeFile(path.join(project, 'tracked.txt'), 'committed');
    await fs.mkdir(path.join(project, 'nested'));
    await fs.writeFile(path.join(project, 'nested', 'file.txt'), 'nested');
    await runGit(project, ['add', '--', 'tracked.txt', 'nested/file.txt']);
    await runGit(project, ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial']);
    await fs.writeFile(path.join(project, 'tracked.txt'), 'local development');
    const id = randomUUID();
    const [first, same] = await Promise.all([createSessionWorktree(project, id), createSessionWorktree(project, id)]);
    expect(same).toEqual(first);
    expect(await createSessionWorktree(project, id)).toEqual(first);
    expect((await runGit(first.folder, ['branch', '--show-current'])).trim()).toBe(first.branch);
    expect(await fs.readFile(path.join(first.folder, 'tracked.txt'), 'utf8')).toBe('committed');
    expect(await fs.readFile(path.join(project, 'tracked.txt'), 'utf8')).toBe('local development');
    const nested = await createSessionWorktree(path.join(project, 'nested'), id);
    expect(nested).toEqual({ folder: path.join(first.folder, 'nested'), branch: first.branch });
    await expect(createSessionWorktree(project, '../bad/path')).rejects.toThrow('Invalid session ID');
  } finally {
    if (path.dirname(temporary) !== path.resolve(os.tmpdir())) throw new Error('Unexpected fixture path');
    await fs.rm(temporary, { recursive: true });
  }
});
