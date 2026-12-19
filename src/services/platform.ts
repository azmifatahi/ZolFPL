import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const isAndroid = Capacitor.getPlatform() === 'android';
export const OFFICIAL_FPL = 'https://fantasy.premierleague.com/';
export const OFFICIAL_TEAM = `${OFFICIAL_FPL}en/my-team`;
// Custom Tabs is a separate user agent. No auth callbacks, cookies or tokens are read by ZolFPL.
export const openOfficialTeam = () => Browser.open({ url: OFFICIAL_TEAM, toolbarColor: '#124733' });
export const RELEASES = 'https://github.com/azmifatahi/ZolFPL/releases';
export const NEWS = 'https://www.premierleague.com/en/news';

export async function openExternal(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return;
  if (isAndroid) {
    try { await Browser.open({ url: parsed.href }); } catch { window.open(parsed.href, '_blank', 'noopener,noreferrer'); }
  } else window.open(parsed.href, '_blank', 'noopener,noreferrer');
}
export const openFpl = () => { void openExternal(OFFICIAL_FPL); };
export const openFinalFpl = (transfers = false) => { void openExternal(OFFICIAL_FPL + (transfers ? 'transfers' : 'my-team')); };

export interface NativeTools {
  syncReminders(options: { enabled: boolean; lang: string; offsets: number[]; plan: number; captured: number; events: { id: number; deadline: number }[] }): Promise<{ exact: boolean }>;
  readFpl(options: { kind: 'snapshot' | 'picks'; entry?: number; round?: number }): Promise<{ status: number; retryMs?: number; payload?: unknown }>;
  checkUpdate(): Promise<{ release: import('./updates').Release | null }>;
  installUpdate(options: { url: string; sha256: string; versionCode: number; size: number }): Promise<void>;
  addListener(event: 'updateProgress', listener: (event: { percent: number }) => void): Promise<PluginListenerHandle>;
  readWorkspace(): Promise<{ record?: { revision: string; value: string } }>;
  writeWorkspace(options: { value: string; previous: string | null }): Promise<{ revision: string }>;
  storeVaultKey(options: { key: string }): Promise<void>;
  readVaultKey(): Promise<{ key?: string }>;
  forgetVaultKey(): Promise<void>;
}
export const nativeTools = registerPlugin<NativeTools>('ZolTools');
export async function installedVersion(): Promise<{ name: string; code: number }> {
  if (isAndroid) {
    const info = await App.getInfo();
    return { name: info.version, code: Number(info.build) };
  }
  const name = __APP_VERSION__;
  const [a, b, c] = name.split('.').map(Number);
  return { name, code: a * 1e6 + b * 1e3 + c };
}
