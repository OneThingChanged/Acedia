// A feed refresh or local rename replaces the input arrays. Reuse the merged
// rows, project index and lookup map for every consumer of that snapshot.
export function createSessionIndex() {
  let cached;
  return state => {
    const { agents, view } = state;
    if (cached && cached.live === agents && cached.saved === view?.agents && cached.projects === view?.projects) return cached;
    const byId = new Map();
    for (const agent of view?.agents || []) if (agent?.id) byId.set(agent.id, { ...agent });
    for (const agent of agents || []) if (agent?.id) byId.set(agent.id, { ...byId.get(agent.id), ...agent });
    cached = { live: agents, saved: view?.agents, projects: view?.projects, byId,
      projectMap: new Map((view?.projects || []).map(p => [p.id, p])) };
    return cached;
  };
}

export function normalizeChildSessionVisibility(value) {
  return Object.fromEntries(['idle', 'stopped', 'sleeping'].map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : true]));
}

// Use the current editable parent, never the session that originally created it.
// Invalid, archived and cross-project parents leave a session at the root.
export function buildSessionFamilies(visible, all, { includeDescendants = false, showInactiveChildren = null, isChildVisible = () => true, prioritizeMatches = false } = {}) {
  const catalog = new Map(all.filter(agent => agent?.id && !agent.sidebarArchived).map(agent => [agent.id, agent]));
  const parentById = new Map();
  for (const agent of catalog.values()) {
    const parent = catalog.get(agent.sessionHierarchy?.parentId);
    if (parent && parent.projectId === agent.projectId && parent.id !== agent.id) parentById.set(agent.id, parent.id);
  }
  for (const id of [...parentById.keys()]) {
    const seen = new Set([id]);
    let parent = parentById.get(id);
    while (parent) {
      if (seen.has(parent)) { parentById.delete(id); break; }
      seen.add(parent); parent = parentById.get(parent);
    }
  }
  const descendants = new Map();
  for (const agent of catalog.values()) {
    const parent = parentById.get(agent.id);
    if (!parent) continue;
    if (!descendants.has(parent)) descendants.set(parent, []);
    descendants.get(parent).push(agent);
  }
  const candidates = new Set(visible.filter(agent => catalog.has(agent.id)).map(agent => agent.id));
  const included = new Set(candidates);
  for (const id of [...included]) {
    let parent = parentById.get(id);
    while (parent && !included.has(parent)) { included.add(parent); parent = parentById.get(parent); }
  }
  const showInactive = id => {
    if (typeof showInactiveChildren === 'boolean') return showInactiveChildren;
    while (id) {
      const value = catalog.get(id)?.sidebarShowInactiveChildren;
      if (typeof value === 'boolean') return value;
      id = parentById.get(id);
    }
    return false;
  };
  if (includeDescendants) {
    const pending = [...included], visited = new Set();
    while (pending.length) {
      const id = pending.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      if (!showInactive(id)) continue;
      for (const child of descendants.get(id) || []) { included.add(child.id); candidates.add(child.id); pending.push(child.id); }
    }
  }
  // Keep the full parent chain, even for hidden intermediaries. In search,
  // the first matching descendant determines the order of its entire branch.
  const shown = new Set();
  for (const id of candidates) {
    if (parentById.has(id) && !isChildVisible(catalog.get(id))) continue;
    for (let current = id; current && !shown.has(current); current = parentById.get(current)) shown.add(current);
  }
  const agents = prioritizeMatches ? [...shown].map(id => catalog.get(id))
    : [...catalog.values()].filter(agent => shown.has(agent.id));
  const roots = [], children = new Map();
  for (const agent of agents) {
    const parent = parentById.get(agent.id);
    if (!parent || !shown.has(parent)) { roots.push(agent); continue; }
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(agent);
  }
  return { roots, children, agents, parentById };
}
