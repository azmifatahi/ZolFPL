import { useCallback, useRef, useState, type SetStateAction } from 'react';
import { defaultRules, emptySquad, type Draft, type Lang, type Rules, type Squad } from '../domain/model';
import { demoSquad } from '../domain/demo';

const prefix = 'zolfpl.v1.';
export const WORKSPACES_LEGACY_KEY = prefix + 'workspaces';
export function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(prefix + key); return raw == null ? fallback : JSON.parse(raw) as T; }
  catch { return fallback; }
}
export function store<T>(key: string, value: T) {
  try { localStorage.setItem(prefix + key, JSON.stringify(value)); return true; }
  catch { return false; }
}
export function useStored<T>(key: string, initial: T, recover: (value: T) => T = value => value) {
  const [value, setValue] = useState(() => recover(load(key, initial)));
  const current = useRef(value);
  const setStored = useCallback((change: SetStateAction<T>) => {
    const next = typeof change === 'function' ? (change as (prev: T) => T)(current.current) : change;
    if (next === current.current) return true;
    if (!store(key, next)) return false;
    current.current = next;
    setValue(next);
    return true;
  }, [key]);
  return [value, setStored] as const;
}
export interface Preferences {
  lang: Lang; theme: 'light' | 'dark'; reminders: boolean; offsets: number[]; rules: Rules;
}
export const defaults: Preferences = { lang: 'ar', theme: 'light', reminders: false, offsets: [1440, 180, 30], rules: defaultRules };
export function restorePreferences(value: Preferences): Preferences {
  const rules = value?.rules;
  return { lang: value?.lang === 'en' ? 'en' : 'ar', theme: value?.theme === 'dark' ? 'dark' : 'light',
    reminders: value?.reminders === true,
    offsets: Array.isArray(value?.offsets) ? [...new Set(value.offsets.filter(n => [1440, 180, 30].includes(n)))] : defaults.offsets,
    rules: { ...defaultRules, mode: rules?.mode === 'draft-auto' ? 'draft-auto' : 'review',
      free: Number.isInteger(rules?.free) && rules.free >= 0 && rules.free <= 5 ? rules.free : defaultRules.free,
      maxTransfers: Number.isInteger(rules?.maxTransfers) && rules.maxTransfers >= 0 && rules.maxTransfers <= 3 ? rules.maxTransfers : defaultRules.maxTransfers,
      hits: rules?.hits === 'allow' || rules?.hits === 'injured' ? rules.hits : 'never',
      lockCaptain: Number.isSafeInteger(rules?.lockCaptain) ? rules.lockCaptain : null,
      captainSeason: typeof rules?.captainSeason === 'string' ? rules.captainSeason : undefined,
      lead: rules?.lead === 30 || rules?.lead === 180 ? rules.lead : 60 },
  };
}
export interface Workspace {
  working: Squad; baseline: Squad | null; baselineName?: string; active: string | null; drafts: Draft[]; prepared?: string;
}
export type Workspaces = Record<string, Workspace>;
export function emptyWorkspace(season: string): Workspace {
  return { working: season === 'demo' ? demoSquad : emptySquad, baseline: season === 'demo' ? demoSquad : null, active: null, drafts: [] };
}
export const currentWorkspace = (all: Workspaces, season: string) => all[season] ?? emptyWorkspace(season);
