import { useCallback, useEffect, useRef, useState } from 'react';
import { legacyWorkspace, openWorkspaces, workspaceLocker, WorkspaceConflict } from './locker';
import type { Workspaces } from './storage';

type Opened = Awaited<ReturnType<typeof openWorkspaces>>;
export function useWorkspaces() {
  const [all, setAll] = useState<Workspaces>({});
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const current = useRef<Opened | null>(null);
  const opening = useRef<Promise<Opened> | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const refresh = useCallback((opened: Opened) => { current.current = opened; setAll(opened.value); setStatus('ready'); }, []);
  useEffect(() => {
    let cancelled = false;
    const task = opening.current ?? (opening.current = openWorkspaces(workspaceLocker, legacyWorkspace));
    void task.then(value => { if (!cancelled) refresh(value); }, () => { if (!cancelled) setStatus('error'); })
      .finally(() => { if (opening.current === task) opening.current = null; });
    return () => { cancelled = true; };
  }, [attempt, refresh]);
  const retry = useCallback(() => { setStatus('loading'); setAttempt(n => n + 1); }, []);
  const commit = useCallback((patch: (value: Workspaces) => Workspaces): Promise<boolean> => {
    const operation = queue.current.then(async () => {
      const opened = current.current;
      if (!opened) return false;
      try {
        const value = patch(opened.value);
        if (value === opened.value) return true;
        const revision = await workspaceLocker.write(JSON.stringify(value), opened.revision);
        refresh({ revision, value });
        return true;
      } catch (err) {
        if (err instanceof WorkspaceConflict) {
          try { refresh(await openWorkspaces(workspaceLocker, legacyWorkspace)); }
          catch { current.current = null; setStatus('error'); }
        }
        return false;
      }
    });
    queue.current = operation;
    return operation;
  }, [refresh]);
  return { all, commit, status, retry };
}
