import { useCallback, useEffect, useRef, useState } from 'react';
import { App as NativeApp } from '@capacitor/app';
import { api } from './api';
import { installedVersion, isAndroid, nativeTools, openExternal } from './platform';

export interface Release { version: string; code: number; size: number; apk: string; sha256: string; changelog: string; page: string }
export type CheckState = 'idle' | 'checking' | 'current' | 'no-release' | 'available' | 'error';
export function isRelease(value: Release) {
  if (!value || !/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(value.version) || !/^[a-f0-9]{64}$/.test(value.sha256)) return false;
  const [a, b, c] = value.version.split('.').map(Number);
  return Number.isInteger(value.code) && value.code === a * 1e6 + b * 1e3 + c && value.code > 0 && value.code <= 2_100_000_000
    && Number.isInteger(value.size) && value.size > 0 && value.size <= 150_000_000
    && value.apk === `https://github.com/azmifatahi/ZolFPL/releases/download/v${value.version}/ZolFPL-${value.version}.apk`
    && value.page === `https://github.com/azmifatahi/ZolFPL/releases/tag/v${value.version}`
    && typeof value.changelog === 'string';
}
export function useUpdates() {
  const [state, setState] = useState<CheckState>('idle');
  const [version, setVersion] = useState(__APP_VERSION__);
  const [release, setRelease] = useState<Release | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);
  const [handedOff, setHandedOff] = useState(false);
  const busy = useRef(false), downloading = useRef(false);
  const lastCheck = useRef(0);
  const check = useCallback(async () => {
    if (busy.current || downloading.current || Date.now() - lastCheck.current < 5000) return;
    busy.current = true; lastCheck.current = Date.now();
    setState('checking');
    try {
      const installed = await installedVersion(); setVersion(installed.name);
      const { release } = await (isAndroid ? nativeTools.checkUpdate() : api<{ release: Release | null }>('updates'));
      if (!release) { setState('no-release'); setRelease(null); return; }
      if (!isRelease(release)) throw new Error('Release not verified');
      setRelease(release.code > installed.code ? release : null);
      setState(release.code > installed.code ? 'available' : 'current');
    } catch { setRelease(null); setState('error'); }
    finally { busy.current = false; }
  }, []);
  useEffect(() => {
    // A one-shot startup check misses releases published while the app stays installed.
    // Recheck periodically and whenever Android returns to the foreground; keep a
    // quiet cooldown so rapid focus/visibility events cannot hammer GitHub.
    const timer = window.setTimeout(() => void check(), 1200);
    const periodic = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, 6 * 60 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck.current >= 15 * 60 * 1000) void check();
    };
    const onOnline = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    let handle: { remove: () => Promise<void> } | undefined;
    void NativeApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive && Date.now() - lastCheck.current >= 15 * 60 * 1000) void check();
    }).then(value => { handle = value; }).catch(() => {});
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(periodic);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      void handle?.remove();
    };
  }, [check]);
  const install = async () => {
    if (!release || !isRelease(release) || downloading.current) return;
    if (!isAndroid) { await openExternal(release.apk); return; }
    downloading.current = true;
    setInstalling(true); setInstallError(null); setHandedOff(false); setProgress(0);
    let listener: Awaited<ReturnType<typeof nativeTools.addListener>> | undefined;
    try {
      listener = await nativeTools.addListener('updateProgress', e => setProgress(e.percent));
      await nativeTools.installUpdate({ url: release.apk, sha256: release.sha256, versionCode: release.code, size: release.size });
      setHandedOff(true);
    } catch (e) { setInstallError((e as { code?: string }).code ?? 'INSTALL_FAILED'); }
    finally { await listener?.remove().catch(() => {}); downloading.current = false; setInstalling(false); }
  };
  return { state, version, release, check, install, installing, progress, installError, handedOff };
}
export type UpdateModel = ReturnType<typeof useUpdates>;
