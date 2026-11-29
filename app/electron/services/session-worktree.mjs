import fs from 'node:fs/promises';
import path from 'node:path';
import { runGit } from './git-command.mjs';

const leases = new Map();

export async function createSessionWorktree(projectFolder, sessionId) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(sessionId)) throw new TypeError('Invalid session ID');
  const project = await fs.realpath(projectFolder);
  const root = await fs.realpath((await runGit(project, ['rev-parse', '--show-toplevel'])).trim());
  const relativeProject = path.relative(root, project);
  if (path.isAbsolute(relativeProject) || relativeProject.split(path.sep)[0] === '..') throw new Error('The project folder is outside the repository.');
  const destination = path.join(path.dirname(root), '.acedia-worktrees');
  const folder = path.join(destination, sessionId);
  const branch = `acedia/session-${sessionId}`;
  const leaseKey = JSON.stringify([root, folder]);
  let pending = leases.get(leaseKey);
  const create = async () => {
    await fs.mkdir(destination, { recursive: true });
    if (path.relative(destination, await fs.realpath(destination))) throw new Error('The worktree destination must be a local directory.');
    const worktrees = (await runGit(root, ['worktree', 'list', '--porcelain', '-z'])).split('\0\0');
    const existing = worktrees.find(value => {
      const worktree = value.split('\0')[0];
      return worktree.startsWith('worktree ') && path.relative(folder, worktree.slice(9)) === '';
    });
    if (existing) {
      if (!existing.split('\0').includes(`branch refs/heads/${branch}`) || path.relative(folder, await fs.realpath(folder)) || !(await fs.stat(folder)).isDirectory()) throw new Error('The session worktree is no longer attached to its original branch.');
    } else {
      await runGit(root, ['worktree', 'add', '-b', branch, '--', folder, 'HEAD'], 180000);
    }
  };
  if (!pending) {
    pending = create().finally(() => leases.delete(leaseKey));
    leases.set(leaseKey, pending);
  }
  await pending;
  const workingFolder = path.join(folder, relativeProject);
  if (path.relative(workingFolder, await fs.realpath(workingFolder)) || !(await fs.stat(workingFolder)).isDirectory()) throw new Error('The registered project folder is missing from the worktree.');
  return { folder: workingFolder, branch };
}
