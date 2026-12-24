import { expect, it } from 'vitest';
import type { RecoveryRow } from './sessionRecovery';
import { recoveryTree, descendants, filterRecoveryTree } from './sessionRecoveryTree';

const row = (id: string, parentId?: string, projectId = 'pi'): RecoveryRow => ({
  id, name: id, parentId, projectId, state: 'pending', reason: null, mode: 'idle',
});
it('groups projects, keeps descendants contiguous and excludes unavailable rows from bulk selection', () => {
  const groups = recoveryTree([row('leaf', 'child'), row('other', 'parent', 'acedia'), row('child', 'parent'),
    row('parent'), { ...row('lost', 'parent'), blocked: 'missing' }]);
  expect(groups.map(g => g.id)).toEqual(['pi', 'acedia']);
  expect(groups[0].items.map(i => [i.row.id, i.depth])).toEqual([['parent', 0], ['child', 1], ['leaf', 2], ['lost', 1]]);
  expect(descendants(groups[0].items, 'parent').map(r => r.id)).toEqual(['child', 'leaf']);
  const filtered = filterRecoveryTree(groups, 'picked', 'L_E AF', new Set(['leaf']));
  expect(filtered[0].items.map(i => i.row.id)).toEqual(['parent', 'child', 'leaf']);
  expect(filtered[0].targets.map(r => r.id)).toEqual(['leaf']);
  expect(filterRecoveryTree(groups, 'attention', '', new Set())[0].targets).toEqual([]);
});
it('shows orphans and cyclic legacy relationships once without recursive traversal', () => {
  const [group] = recoveryTree([row('a', 'b'), row('b', 'a'), row('c', 'missing'), row('d', 'd')]);
  expect(group.items.map(i => i.row.id).sort()).toEqual(['a','b','c','d']);
});
