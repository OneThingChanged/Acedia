import { expect, it, vi } from 'vitest';
import { gitCommitFiles } from './workspace-git.mjs';
import { runGit } from './git-command.mjs';

vi.mock('electron', () => ({ shell: {} }));
vi.mock('./git-command.mjs', () => ({ runGit: vi.fn(), isGitRepository: vi.fn() }));

it('loads commit details using the shared text and binary change counts', async () => {
  runGit.mockImplementation(async (_root, args) => {
    if (args.includes('--numstat')) return '12\t3\tsrc/a.js\n-\t-\tart.png\n';
    if (args.includes('--name-status')) return 'M\tsrc/a.js\nA\tart.png\n';
    return ['deadbeef','dead','abc123','Author','email','date','today','subject'].join('\x1f');
  });
  const detail = await gitCommitFiles('.', 'deadbeef');
  expect(detail.message).toBe('subject');
  expect(detail.files).toMatchObject([
    { relative_path: 'src/a.js', additions: 12, deletions: 3 },
    { relative_path: 'art.png', additions: 0, deletions: 0 },
  ]);
});
