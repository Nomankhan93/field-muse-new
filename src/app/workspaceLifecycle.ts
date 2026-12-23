// Serialize workspace-level state writers. Only foreground jobs coalesce;
// explicit loads/navigation keep their order. Disposal invalidates queued jobs.
export function workspaceLifecycle() {
  let generation = 0;
  let tail = Promise.resolve();
  let foreground: Promise<void> | undefined;
  function run(task: () => Promise<void>) {
    const epoch = generation;
    const next = tail.then(async () => {
      if (epoch === generation) await task();
    });
    tail = next.catch(() => {});
    return next;
  }
  return {
    run,
    refresh(task: () => Promise<void>) {
      if (foreground) return foreground;
      const epoch = generation;
      const next = run(task).finally(() => {
        if (epoch === generation && foreground === next) foreground = undefined;
      });
      foreground = next;
      return next;
    },
    reset() {
      generation++;
      tail = Promise.resolve();
      foreground = undefined;
    },
  };
}

type AccessRow = Record<string, unknown>;
// Include permission-bearing values even when workspace IDs do not change.
export function workspaceAuthorityKey(role: unknown, status: unknown, scopes: string[], memberships: AccessRow[], assignments: AccessRow[]) {
  const sorted = (rows: unknown[][]) => rows.map(row => JSON.stringify(row)).sort();
  return JSON.stringify([role, status, [...new Set(scopes)].sort(),
    sorted(memberships.map(m => [m.organization_id, m.user_id, m.role, m.status])),
    sorted(assignments.map(a => [a.id, a.project_id, a.user_id, a.role, a.status, a.starts_at, a.ends_at, a.version])),
  ]);
}

// The RPC is authoritative; an inconsistent independently fetched context may
// only REMOVE scopes, never grant a scope that the RPC did not return.
export function contextWorkspaceIds(scopes: string[], organizations: AccessRow[], memberships: AccessRow[], assignments: AccessRow[], projects: AccessRow[], user: string, staffAllowed: boolean) {
  return scopes.filter(id => {
    if(id==='poem') return staffAllowed;
    if (id.startsWith('project:')) {
      const project = id.slice(8);
      return assignments.some(a => a.project_id === project && a.user_id === user && a.status === 'active') && projects.some(p => p.id === project);
    }
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      return organizations.some(o => o.id === id && o.status === 'active') && memberships.some(m => m.organization_id === id && m.user_id === user && m.role === 'ngo_admin' && m.status === 'active');
    }
    return id==='personal' || id==='onboarding' || id==='access';
  });
}
