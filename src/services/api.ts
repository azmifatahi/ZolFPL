import { isAndroid as android, nativeTools } from './platform';
import { clubIdentity, playerArabic, positions, type Dataset, type Match, type Player, type PressNote, type Round, type Team } from '../domain/model';

const hasOrigin = () => Boolean(import.meta.env?.VITE_API_ORIGIN?.trim());
function origin() {
  if (!android) return '';
  const configured = import.meta.env.VITE_API_ORIGIN?.trim();
  if (!configured) throw new Error('Native API not configured');
  const url = new URL(configured);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Invalid native API origin');
  return url.origin;
}
export class ApiError extends Error {
  constructor(public status: number, public retryMs = 0) { super(`API HTTP ${status}`); }
}
export async function api<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  // Controller fallback also works on Android WebViews without AbortSignal.timeout().
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), endpoint === 'fpl/snapshot' ? 12_000 : 10_000);
  try {
    const headers = new Headers(options.headers);
    headers.set('Accept', 'application/json');
    const res = await fetch(`${origin()}/api/${endpoint}`, { ...options, credentials: 'omit', signal: controller.signal, headers });
    if (!res.ok) {
      const header = res.headers.get('Retry-After');
      const delay = header && /^\d+$/.test(header) ? Number(header) * 1000 : header ? Date.parse(header) - Date.now() : 0;
      throw new ApiError(res.status, Number.isFinite(delay) ? Math.max(0, Math.min(delay, 86400_000)) : 0);
    }
    return await res.json();
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
}

type Raw = Record<string, unknown>;
const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? n :
  typeof n === 'string' && n.trim() && Number.isFinite(Number(n)) ? Number(n) : null;
const text = (v: unknown, max = 500) => typeof v === 'string' ? v.slice(0, max) : '';
const date = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
export interface Feed { events: Raw[]; teams: Raw[]; fixtures: Raw[]; elements: Raw[]; updated: number; stale: boolean; source?: 'official' | 'github'; press?: PressNote[] }
export function normalizeFeed(feed: Feed): Dataset {
  if (!Array.isArray(feed?.events) || !Array.isArray(feed.teams) || !Array.isArray(feed.elements) || !Array.isArray(feed.fixtures)) throw new Error('Invalid FPL feed');
  const updated = num(feed.updated);
  if (updated == null || updated <= 0 || updated > Date.now() + 120_000) throw new Error('Invalid FPL capture timestamp');
  if (feed.events.length > 38 || feed.teams.length > 32 || feed.elements.length > 2400 || feed.fixtures.length > 500) throw new Error('Oversized FPL feed');
  const rounds = feed.events.filter(x => x && typeof x === 'object').flatMap((x): Round[] => {
    const deadline = date(x.deadline_time), id = num(x.id);
    return deadline && id && Number.isInteger(id) && id > 0 && id <= 38 ? [{ id, deadline, current: x.is_current === true, next: x.is_next === true, finished: x.finished === true }] : [];
  }).sort((a, b) => a.id - b.id);
  const teams = feed.teams.filter(x => x && typeof x === 'object').flatMap((x): Team[] => {
    const id = num(x.id), name = text(x.name, 70), short = text(x.short_name, 5).toUpperCase();
    const [ar, primary, accent] = clubIdentity[short] ?? [name, '#4a6b60', '#f2cd64'];
    return id && name ? [{ id, name, short, ar, primary, accent }] : [];
  });
  const players = feed.elements.filter(x => x && typeof x === 'object').flatMap((x): Player[] => {
    const id = num(x.id), club = num(x.team), name = text(x.web_name, 80), price = num(x.now_cost);
    const pos = positions[(num(x.element_type) ?? 0) - 1];
    if (!id || !Number.isSafeInteger(id) || id <= 0 || !club || !name || !pos || price == null || !Number.isSafeInteger(price) || price < 0 || !teams.some(t => t.id === club)) return [];
    return [{ id, code: num(x.code) ?? id, name, ar: Object.hasOwn(playerArabic, name) ? playerArabic[name] : name, club, pos, price, points: num(x.total_points) ?? 0,
      form: num(x.form) ?? 0, ownership: num(x.selected_by_percent) ?? 0, xg: num(x.expected_goals), xa: num(x.expected_assists),
      minutes: num(x.minutes) ?? 0, starts: num(x.starts), status: text(x.status, 1), chance: num(x.chance_of_playing_next_round),
      news: text(x.news), newsAt: date(x.news_added), in: num(x.transfers_in_event), out: num(x.transfers_out_event) }];
  });
  const matches = feed.fixtures.filter(x => x && typeof x === 'object').flatMap((x): Match[] => {
    const id = num(x.id), round = num(x.event), home = num(x.team_h), away = num(x.team_a);
    return id && round && home && away ? [{ id, round, home, away, kickoff: date(x.kickoff_time),
      homeScore: num(x.team_h_score), awayScore: num(x.team_a_score), started: x.started === true || x.finished === true || x.finished_provisional === true,
      finished: x.finished === true || x.finished_provisional === true, homeFdr: num(x.team_h_difficulty) || 3, awayFdr: num(x.team_a_difficulty) || 3 }] : [];
  });
  if (!players.length || teams.length < 2 || !rounds.length) throw new Error('Empty FPL feed');
  const press = Array.isArray(feed.press) ? feed.press.filter(note => note && /^https:\/\//i.test(note.sourceUrl) && !!date(note.publishedAt)) : [];
  // An explicitly curated, recent note may downgrade official availability. It never clears an official flag.
  const latest = Date.now();
  for (const p of players) {
    const caps = press.filter(note => note.playerCode === p.code && typeof note.availabilityCeiling === 'number'
      && Date.parse(note.publishedAt) >= Math.max(latest - 4 * 86400_000, p.newsAt ? Date.parse(p.newsAt) : 0)
      && Date.parse(note.publishedAt) <= latest + 300_000).map(note => note.availabilityCeiling!);
    if (caps.length) {
      const official = p.chance ?? (p.status === 'i' ? 20 : p.status === 'd' ? 65 : 100);
      p.chance = Math.max(0, Math.min(official, ...caps));
    }
  }
  if ([players, teams, rounds, matches].some(items => new Set(items.map(item => item.id)).size !== items.length)) throw new Error('Duplicate FPL records');
  return { mode: feed.stale || feed.source === 'github' || Date.now() - updated > 5 * 60_000 ? 'stale' : 'live',
    season: rounds[0].deadline.slice(0, 4), updated, source: feed.source === 'github' ? 'github' : 'official', teams, players, rounds, matches, press };
}

async function publicNative<T>(kind: 'snapshot' | 'picks', entry?: number, round?: number) {
  const result = await nativeTools.readFpl({ kind, entry, round });
  if (result.status !== 200 || !result.payload) throw new ApiError(result.status, result.retryMs);
  return result.payload as T;
}
export async function fetchDataset() {
  if (!android) return normalizeFeed(await api<Feed>('fpl/snapshot', { cache: 'no-store' }));
  let candidate: Dataset | undefined;
  if (hasOrigin()) {
    try {
      candidate = normalizeFeed(await api<Feed>('fpl/snapshot', { cache: 'no-store' }));
      if (candidate.mode === 'live') return candidate;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 429 || error.retryMs >= 60_000)) throw error;
    }
  }
  try {
    const official = normalizeFeed(await publicNative<Feed>('snapshot'));
    return candidate && candidate.updated > official.updated ? candidate : official;
  } catch (error) { if (candidate) return candidate; throw error; }
}
export interface PublicPicks { picks: { element: number; position: number; captain: boolean; vice: boolean }[]; bank: number | null }
export async function fetchPicks(entry: number, round: number, signal?: AbortSignal) {
  if (!Number.isInteger(entry) || entry < 1 || entry > 99999999 || !Number.isInteger(round) || round < 1 || round > 38) throw new Error('Invalid picks');
  if (signal?.aborted) throw new DOMException('Lookup cancelled', 'AbortError');
  if (android && !hasOrigin()) return publicNative<PublicPicks>('picks', entry, round);
  try { return await api<PublicPicks>(`fpl/entry/${entry}/${round}`, { signal, cache: 'no-store' }); }
  catch (error) {
    if (signal?.aborted || !android || (error instanceof ApiError && (error.status < 500 || error.retryMs >= 60_000))) throw error;
    return publicNative<PublicPicks>('picks', entry, round);
  }
}
