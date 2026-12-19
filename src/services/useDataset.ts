import { App } from '@capacitor/app';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { demoDataset } from '../domain/demo';
import type { Dataset } from '../domain/model';
import { fetchDataset } from './api';
import { isAndroid } from './platform';
import { cachedSnapshot, preferSnapshot, retryDelay, retryFeed, staleSnapshot } from './snapshot';
import { load, store } from './storage';

const pollEvery = 75_000;
export function useDataset() {
  const [snapshot, setSnapshot] = useState(() => cachedSnapshot(load<Dataset | null>('snapshot', null)));
  const [demoRequested, setDemoRequested] = useState(false);
  const demo = demoRequested && snapshot.mode === 'offline';
  const setDemo = (enabled: boolean) => setDemoRequested(enabled && snapshot.mode === 'offline');
  const [refreshing, setRefreshing] = useState(true);
  const [failed, setFailed] = useState(false);
  const snapshotRef = useRef(snapshot);
  const nextAllowed = useRef(0), hardBackoff = useRef(0), busy = useRef(false), failures = useRef(0);
  const refresh = useCallback(async (manual = false) => {
    const now = Date.now();
    if (snapshotRef.current.mode === 'live' && now - snapshotRef.current.updated > 5 * 60_000) {
      snapshotRef.current = staleSnapshot(snapshotRef.current); setSnapshot(snapshotRef.current);
    }
    if (busy.current || now < hardBackoff.current || (!manual && now < nextAllowed.current)) return;
    busy.current = true;
    // Keep cached content visible throughout the bounded read and retry.
    setRefreshing(true);
    try {
      const next = await retryFeed(fetchDataset);
      const chosen = preferSnapshot(snapshotRef.current, next);
      snapshotRef.current = chosen; setSnapshot(chosen); setDemoRequested(false);
      store('snapshot', chosen); setFailed(false); failures.current = 0;
      nextAllowed.current = Date.now() + (next.mode === 'stale' ? 60_000 : 55_000);
      hardBackoff.current = Date.now() + 5_000;
    } catch (error) {
      const now = Date.now();
      const last = staleSnapshot(snapshotRef.current);
      snapshotRef.current = last; setSnapshot(last); setFailed(true);
      failures.current = Math.min(failures.current + 1, 4);
      const retryMs = retryDelay(error);
      nextAllowed.current = now + Math.max(retryMs, 20_000 * (2 ** (failures.current - 1)));
      hardBackoff.current = now + Math.max(5_000, retryMs);
    } finally { busy.current = false; setRefreshing(false); }
  }, []);
  useEffect(() => {
    void refresh();
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const online = () => { if (document.visibilityState === 'visible') void refresh(true); };
    const timer = window.setInterval(visible, pollEvery);
    const native = isAndroid ? App.addListener('appStateChange', ({ isActive }) => { if (isActive) void refresh(); }) : null;
    document.addEventListener('visibilitychange', visible); window.addEventListener('online', online);
    return () => {
      window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); window.removeEventListener('online', online);
      void native?.then(handle => handle.remove()).catch(() => {});
    };
  }, [refresh]);
  const sample = useMemo(() => {
    if (!demo) return null;
    const saved = load('demo-anchor', 0), now = Date.now();
    const anchor = saved > now - 6 * 86400_000 ? saved : now;
    if (anchor !== saved) store('demo-anchor', anchor);
    return demoDataset(anchor);
  }, [demo]);
  return { data: sample ?? snapshot, snapshot, demo, setDemo, refreshing, failed, refresh };
}
