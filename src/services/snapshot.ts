import type { Dataset } from '../domain/model';
import { ApiError } from './api';

export const emptyDataset: Dataset = { mode: 'offline', season: 'offline', updated: 0, teams: [], players: [], rounds: [], matches: [], press: [] };
export const staleSnapshot = (data: Dataset): Dataset => data.mode === 'live' ? { ...data, mode: 'stale' } : data;
export function cachedSnapshot(value: Dataset | null, now = Date.now()) {
  if (!value || (value.mode !== 'live' && value.mode !== 'stale') || !/^20\d\d$/.test(value.season)
    || !Number.isSafeInteger(value.updated) || value.updated <= 0 || value.updated > now + 120_000
    || !value.players?.length || !value.teams?.length || !value.rounds?.length
    || ![value.players, value.teams, value.rounds, value.matches, value.press].every(Array.isArray)) return emptyDataset;
  return staleSnapshot(value);
}
export function preferSnapshot(previous: Dataset, candidate: Dataset) {
  if ((previous.mode === 'live' || previous.mode === 'stale') && previous.updated > candidate.updated) return staleSnapshot(previous);
  // An equally dated public mirror cannot change the provenance of a local official read.
  if (previous.updated === candidate.updated && previous.source === 'official' && candidate.source === 'github') return staleSnapshot(previous);
  return candidate;
}
export const retryDelay = (error: unknown) => error instanceof ApiError ? error.retryMs : 0;
export async function retryFeed(fetcher: () => Promise<Dataset>, pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))) {
  try { return await fetcher(); }
  catch (err) {
    if (err instanceof ApiError && (err.retryMs > 2500 || (err.status !== 408 && err.status < 500))) throw err;
    await pause(Math.max(1250, retryDelay(err)));
    return fetcher();
  }
}
