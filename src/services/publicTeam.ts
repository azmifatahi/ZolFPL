import { cost, findPlayer, type Dataset, type Player, type Round, type Squad } from '../domain/model';
import type { LineupSelection } from '../domain/analysis';
import { ApiError, fetchPicks, type PublicPicks } from './api';

export interface PublishedTeam {
  entry: number;
  season: string;
  round: number;
  squad: Squad; // Selection order is the order FPL published: XI then bench.
  bank: number | null;
}
export type PublicTeamIssue = 'entry' | 'feed' | 'round' | 'unpublished' | 'restricted' | 'limited' | 'changed' | 'network';
export class PublicTeamError extends Error {
  constructor(public issue: PublicTeamIssue, public retryMs = 0) { super(issue); }
}

export function parseEntryId(value: string) {
  const digits = value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit <= '٩' ? 0x660 : 0x6f0)));
  return /^\d{1,8}$/.test(digits) && +digits > 0 ? +digits : null;
}

export const hasPublishedFeed = (data: Dataset, now = Date.now()) =>
  (data.mode === 'live' || data.mode === 'stale') && data.updated > 0 && now - data.updated <= 24 * 3600_000;

export function publishedRounds(data: Dataset, now = Date.now()): Round[] {
  if (!hasPublishedFeed(data, now)) return [];
  return data.rounds.filter(round => Date.parse(round.deadline) <= now)
    .sort((a, b) => Date.parse(b.deadline) - Date.parse(a.deadline) || b.id - a.id);
}

function importPublished(data: Dataset, entry: number, round: number, response: PublicPicks): PublishedTeam {
  if (!Array.isArray(response?.picks) || response.picks.length !== 15 || !response.picks.every(pick =>
    pick && Number.isSafeInteger(pick.element) && pick.element > 0 && Number.isInteger(pick.position)
    && pick.position >= 1 && pick.position <= 15 && typeof pick.captain === 'boolean' && typeof pick.vice === 'boolean')) {
    throw new PublicTeamError('changed');
  }
  const picks = [...response.picks].sort((a, b) => a.position - b.position);
  const ids = picks.map(pick => pick.element);
  const captains = picks.filter(pick => pick.captain), deputies = picks.filter(pick => pick.vice);
  if (picks.some((pick, i) => pick.position !== i + 1) || new Set(ids).size !== 15
    || ids.some(id => !findPlayer(data, id)) || captains.length !== 1 || deputies.length !== 1
    || captains[0].element === deputies[0].element) {
    throw new PublicTeamError('changed');
  }
  const value = response.bank;
  const bank = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 3000 ? value : null;
  const squad: Squad = { ids, captain: captains[0].element, vice: deputies[0].element, budget: 1000 };
  squad.budget = Math.min(3000, Math.max(squad.budget, cost(squad, data.players) + (bank ?? 0)));
  return { entry, season: data.season, round, squad, bank };
}

export async function readPublishedTeam(data: Dataset, entry: number, selected?: number,
  options: { now?: number; signal?: AbortSignal; read?: typeof fetchPicks } = {}) {
  if (!Number.isInteger(entry) || entry < 1 || entry > 99_999_999) throw new PublicTeamError('entry');
  const now = options.now ?? Date.now();
  if (!hasPublishedFeed(data, now)) throw new PublicTeamError('feed');
  const eligible = publishedRounds(data, now);
  const candidates = selected == null ? eligible.slice(0, 2) : eligible.filter(round => round.id === selected);
  if (!candidates.length) throw new PublicTeamError('round');
  const read = options.read ?? fetchPicks;
  for (const candidate of candidates) {
    if (options.signal?.aborted) throw new DOMException('Lookup cancelled', 'AbortError');
    try {
      const reply = await read(entry, candidate.id, options.signal);
      if (options.signal?.aborted) throw new DOMException('Lookup cancelled', 'AbortError');
      return importPublished(data, entry, candidate.id, reply);
    } catch (error) {
      if (options.signal?.aborted) throw new DOMException('Lookup cancelled', 'AbortError');
      if (error instanceof PublicTeamError) throw error;
      if (error instanceof ApiError) {
        if (error.status === 404) continue; // Only automatic selection can try one older round.
        if (error.status === 401 || error.status === 403) throw new PublicTeamError('restricted', error.retryMs);
        if (error.status === 429) throw new PublicTeamError('limited', error.retryMs);
        throw new PublicTeamError('network', error.retryMs);
      }
      throw new PublicTeamError('network');
    }
  }
  throw new PublicTeamError('unpublished');
}

/** Render the published XI, not the app's projected or re-ordered starting lineup. */
export function publishedLineup(data: Dataset, team: PublishedTeam): LineupSelection | null {
  if ((data.mode !== 'live' && data.mode !== 'stale') || data.season !== team.season) return null;
  const players = team.squad.ids.map(id => findPlayer(data, id)).filter((p): p is Player => !!p);
  if (players.length !== 15) return null;
  const xi = players.slice(0, 11);
  return { xi, bench: players.slice(11), captain: players.find(p => p.id === team.squad.captain),
    vice: players.find(p => p.id === team.squad.vice), formation: ['DEF', 'MID', 'FWD'].map(pos => xi.filter(p => p.pos === pos).length).join('-') };
}
