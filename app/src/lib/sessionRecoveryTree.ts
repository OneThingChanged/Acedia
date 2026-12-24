import type { RecoveryRow } from './sessionRecovery';

export type RecoveryFilter = 'all' | 'working' | 'attention' | 'picked';
export type RecoveryItem = { row: RecoveryRow; depth: number; hasChildren: boolean };
type Group = { id: string; name: string; items: RecoveryItem[] };

// Traverse iteratively so a deep hierarchy (or an old cyclic parent link)
// cannot hide a session or overflow the picker.
export function recoveryTree(rows: RecoveryRow[]): Group[] {
  const groups = new Map<string, RecoveryRow[]>();
  for (const row of rows) {
    const key = row.projectId || row.projectName || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return Array.from(groups, ([id, members]) => {
    const ids = new Set(members.map(r => r.id));
    const children = new Map<string, RecoveryRow[]>();
    const roots: RecoveryRow[] = [];
    for (const row of members) {
      if (!row.parentId || !ids.has(row.parentId)) { roots.push(row); continue; }
      if (!children.has(row.parentId)) children.set(row.parentId, []);
      children.get(row.parentId)!.push(row);
    }
    const seen = new Set<string>();
    const items: RecoveryItem[] = [];
    const stack: { row: RecoveryRow; depth: number }[] = [];
    for (const root of [...roots, ...members]) {
      if (seen.has(root.id)) continue;
      stack.push({ row: root, depth: 0 });
      while (stack.length) {
        const { row, depth } = stack.pop()!;
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const kids = (children.get(row.id) || []).filter(child => !seen.has(child.id));
        items.push({ row, depth, hasChildren: kids.length > 0 });
        for (let i = kids.length - 1; i >= 0; i--) stack.push({ row: kids[i], depth: depth + 1 });
      }
    }
    return { id, name: members[0].projectName || '', items };
  });
}

export function descendants(items: RecoveryItem[], id: string) {
  const start = items.findIndex(item => item.row.id === id);
  const result: RecoveryRow[] = [];
  if (start >= 0) for (let i = start + 1; i < items.length && items[i].depth > items[start].depth; i++) {
    if (!items[i].row.blocked) result.push(items[i].row);
  }
  return result;
}

export const needsAttention = (r: RecoveryRow) => !!r.blocked || r.mode === 'waiting';
const normalize = (s: string) => s.toLowerCase().replace(/[\s_]/g, '');
export function filterRecoveryTree(groups: Group[], filter: RecoveryFilter, query: string, picked: Set<string>) {
  const q = normalize(query);
  const matches = (r: RecoveryRow) => filter === 'all' || (filter === 'working' && r.mode === 'working')
    || (filter === 'attention' && needsAttention(r)) || (filter === 'picked' && picked.has(r.id));
  return groups.flatMap(group => {
    const ancestors: RecoveryItem[] = [], included = new Set<RecoveryItem>();
    const targets: RecoveryRow[] = [];
    for (const item of group.items) {
      const r = item.row;
      ancestors.length = item.depth;
      if (matches(r) && (!q || normalize(group.name + ' ' + r.name).includes(q))) {
        included.add(item);
        for (let i = ancestors.length - 1; i >= 0 && !included.has(ancestors[i]); i--) included.add(ancestors[i]);
        if (!r.blocked) targets.push(r);
      }
      ancestors.push(item);
    }
    return included.size ? [{ ...group, items: group.items.filter(item => included.has(item)), targets }] : [];
  });
}
