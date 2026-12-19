import { cost, findPlayer, positions, validateSquad, type Dataset, type Match, type Player, type Pos, type Rules, type Squad } from './model';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const round2 = (n: number) => Math.round(n * 100) / 100;
export const round1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
export const clubMatches = (data: Dataset, club: number, gw: number) => data.matches.filter(m => m.round === gw && (m.home === club || m.away === club));
export const fdr = (m: Match, club: number) => m.home === club ? m.homeFdr : m.awayFdr;
export const otherClub = (m: Match, club: number) => m.home === club ? m.away : m.home;

export function availability(p: Player) {
  if (['u', 's', 'n'].includes(p.status)) return 0;
  if (p.chance != null) return clamp(p.chance / 100, 0, 1);
  return p.status === 'i' ? 0.2 : p.status === 'd' ? 0.65 : 1;
}
export function expectedMinutes(p: Player, appearances: number, gw = 1) {
  if (p.minutes === 0 && gw > 3) return 0;
  const typical = p.minutes && p.starts
    ? p.minutes / Math.max(1, p.starts, p.minutes / 90)
    : p.minutes ? p.minutes / Math.max(1, Math.min(gw - 1, p.minutes / 63)) : 54;
  // Discount if season minutes are consistent with rotation rather than regular starts.
  const usage = p.starts != null && gw > 3 ? clamp(0.32 + (p.starts / (gw - 1)) * 0.78, 0.32, 1) : 0.82;
  return Math.round(clamp(typical, 15, 90) * usage * availability(p) * appearances);
}
export function projection(p: Player, fixtures: Match[], gw: number) {
  if (!fixtures.length || availability(p) === 0) return 0;
  const mins = expectedMinutes(p, 1, gw);
  if (!mins) return 0;
  const attacking = p.minutes >= 270 ? ((p.xg ?? 0) * (p.pos === 'MID' ? 5 : p.pos === 'DEF' ? 6 : 4) + (p.xa ?? 0) * 3) / (p.minutes / 90) : 0;
  const pace = p.minutes >= 180 ? p.points / Math.max(p.minutes / 85, 1) : 3;
  const base = clamp(0.58 * p.form + 0.25 * pace + 0.17 * (2.2 + attacking), 1.7, 11.8);
  return round2(fixtures.reduce((sum, m) => {
    const ease = 1 + (3 - fdr(m, p.club)) * 0.12 + (m.home === p.club ? 0.06 : -0.04);
    return sum + base * ease * (mins / 90);
  }, 0));
}
export function estimate(data: Dataset, p: Player, gw: number) { return projection(p, clubMatches(data, p.club, gw), gw); }
export function pricePressure(p: Player): 'up' | 'down' | 'steady' | 'unknown' {
  if (p.in == null || p.out == null) return 'unknown';
  const delta = p.in - p.out;
  const threshold = Math.max(8000, (p.in + p.out) * 0.23);
  return delta > threshold ? 'up' : delta < -threshold ? 'down' : 'steady';
}
export interface LineupSelection {
  xi: Player[]; bench: Player[]; captain?: Player; vice?: Player; formation: string;
}
export interface Lineup extends LineupSelection {
  points: number; scores: Record<number, number>;
}
export function buildLineup(players: Player[], scores: Record<number, number>, locked: number | null = null): Lineup {
  const ranked = [...players].sort((a, b) => (scores[b.id] ?? 0) - (scores[a.id] ?? 0) || a.id - b.id);
  const group = (pos: Pos, count: number) => {
    const groupPlayers = ranked.filter(p => p.pos === pos);
    const lockedPlayer = groupPlayers.find(p => p.id === locked);
    return lockedPlayer ? [lockedPlayer, ...groupPlayers.filter(p => p.id !== locked)].slice(0, count) : groupPlayers.slice(0, count);
  };
  const countPoints = (list: Player[]) => list.reduce((sum, p) => sum + (scores[p.id] ?? 0), 0);
  let xi: Player[] = [], points = -1, formation = '—';
  for (let d = 3; d <= 5; d++) for (let m = 2; m <= 5; m++) {
    const f = 10 - d - m;
    if (f < 1 || f > 3) continue;
    const combination = [...group('GK', 1), ...group('DEF', d), ...group('MID', m), ...group('FWD', f)];
    const value = countPoints(combination);
    if (combination.length === 11 && value > points) {
      xi = combination; points = value; formation = `${d}-${m}-${f}`;
    }
  }
  if (!xi.length) return { xi: [], bench: ranked, points: 0, formation, scores };
  const onField = ranked.filter(p => xi.includes(p));
  const captain = onField.find(p => p.id === locked) ?? onField[0];
  const vice = onField.find(p => p !== captain);
  const bench = ranked.filter(p => !xi.includes(p));
  return { xi, bench: [...bench.filter(p => p.pos === 'GK'), ...bench.filter(p => p.pos !== 'GK')], captain, vice,
    points: round2(points + (scores[captain.id] ?? 0)), formation, scores };
}
export function squadLineup(data: Dataset, squad: Squad, gw: number) {
  const players = squad.ids.map(id => findPlayer(data, id)).filter((p): p is Player => Boolean(p));
  const lineup = buildLineup(players, Object.fromEntries(players.map(p => [p.id, estimate(data, p, gw)])), squad.captain ?? null);
  const vice = lineup.xi.find(p => p.id === squad.vice && p.id !== lineup.captain?.id) ?? lineup.vice;
  return { ...lineup, vice };
}
export function assignArmband(data: Dataset, squad: Squad, round: number, id: number, role: 'captain' | 'vice'): Squad | null {
  if (!squad.ids.includes(id) || validateSquad(squad, data, true)) return null;
  const before = squadLineup(data, squad, round);
  if (role === 'vice' && (before.captain?.id === id || !before.xi.some(p => p.id === id))) return null;
  const next = role === 'captain' ? { ...squad, captain: id, vice: squad.vice === id ? undefined : squad.vice }
    : { ...squad, captain: before.captain?.id, vice: id };
  const final = squadLineup(data, next, round);
  return { ...next, captain: final.captain?.id, vice: final.vice?.id };
}
export const transferHit = (alreadyPlanned: number, free: number) => alreadyPlanned >= Math.max(0, Math.min(5, Number.isFinite(free) ? Math.floor(free) : 0)) ? 4 : 0;

export interface Transfer { out: Player; in: Player; net: number; gain: number; hit: number }
export interface Plan {
  squad: Squad; lineup: Lineup; transfers: Transfer[]; hit: number; net: number; holdReason: 'rule' | 'value' | null;
}
export function makePlan(data: Dataset, squad: Squad, gw: number, rules: Rules): Plan | null {
  if (validateSquad(squad, data, true) || !data.matches.some(m => m.round === gw && m.kickoff)) return null;
  const locked = !rules.captainSeason || rules.captainSeason === data.season ? rules.lockCaptain : null;
  const fixturesByClub = Object.fromEntries(data.teams.map(t => [t.id, clubMatches(data, t.id, gw).filter(m => m.kickoff)]));
  const scores = Object.fromEntries(data.players.map(p => [p.id, projection(p, fixturesByClub[p.club] ?? [], gw)]));
  const candidates = Object.fromEntries(positions.map(pos => [pos, data.players.filter(p => p.pos === pos && availability(p) >= 0.75 && scores[p.id] > 0)
    .sort((a, b) => scores[b.id] - scores[a.id] || a.price - b.price)])) as Record<Pos, Player[]>;
  const original = squad.ids.map(id => findPlayer(data, id)!);
  const initial = buildLineup(original, scores, locked);
  const likelyStarters = rules.hits === 'injured' ? buildLineup(original, Object.fromEntries(original.map(p => [p.id,
    projection({ ...p, chance: 100, status: 'a' }, fixturesByClub[p.club] ?? [], gw)])), locked).xi : [];
  let players = original, lineup = initial, holdReason: Plan['holdReason'] = null;
  const transfers: Transfer[] = [];
  for (let step = 0; step < clamp(rules.maxTransfers, 0, 3); step++) {
    const hit = transferHit(step, rules.free);
    if (hit && rules.hits === 'never') { holdReason = 'rule'; break; }
    const bank = squad.budget - players.reduce((sum, p) => sum + p.price, 0);
    const clubCounts: Record<number, number> = {};
    players.forEach(p => clubCounts[p.club] = (clubCounts[p.club] ?? 0) + 1);
    let best: { transfer: Transfer; xi: Lineup; list: Player[] } | null = null;
    for (const out of players) {
      if (out.id === locked || !original.includes(out)) continue;
      if (hit && rules.hits === 'injured' && (availability(out) > 0.5 || !['i', 'd'].includes(out.status) || !likelyStarters.includes(out))) continue;
      for (const incoming of candidates[out.pos]) {
        if (scores[incoming.id] <= scores[out.id]) break;
        if (incoming.price > bank + out.price || players.includes(incoming) || original.includes(incoming)) continue;
        if (incoming.club !== out.club && clubCounts[incoming.club] >= 3) continue;
        const list = players.map(p => p === out ? incoming : p);
        const xi = buildLineup(list, scores, locked);
        const gain = round2(xi.points - lineup.points), net = round2(gain - hit);
        if (net <= 0.35 || (best && best.transfer.net >= net)) continue;
        best = { transfer: { out, in: incoming, gain, hit, net }, xi, list };
      }
    }
    if (!best) { holdReason = 'value'; break; }
    transfers.push(best.transfer); lineup = best.xi; players = best.list;
  }
  const hit = transfers.reduce((sum, t) => sum + t.hit, 0);
  return { squad: { ids: players.map(p => p.id), budget: squad.budget, captain: lineup.captain?.id, vice: lineup.vice?.id },
    lineup, transfers, hit, net: round2(lineup.points - initial.points - hit), holdReason };
}

export interface ChipWindow { chip: 'TC' | 'BB' | 'FH' | 'WC'; round?: number; signal: 'double' | 'bench' | 'blank' | 'rebuild' | 'wait'; value?: number }
export function chipWindows(data: Dataset, squad: Squad, gw: number): ChipWindow[] {
  const players = squad.ids.map(id => findPlayer(data, id)).filter((p): p is Player => !!p);
  const future = data.rounds.filter(r => r.id >= gw && r.id <= gw + 5 && data.matches.some(m => m.round === r.id && m.kickoff));
  let tc: ChipWindow = { chip: 'TC', signal: 'wait' }, bb: ChipWindow = { chip: 'BB', signal: 'wait' }, fh: ChipWindow = { chip: 'FH', signal: 'wait' };
  for (const { id } of future) {
    const byPlayer = players.map(p => ({ p, matches: clubMatches(data, p.club, id).filter(m => m.kickoff) }));
    const scores = Object.fromEntries(byPlayer.map(({ p, matches }) => [p.id, projection(p, matches, id)]));
    const doubles = byPlayer.filter(({ p, matches }) => matches.length > 1 && availability(p) >= 0.9);
    const peak = Math.max(0, ...doubles.map(({ p }) => scores[p.id]));
    if (peak > (tc.value ?? 6)) tc = { chip: 'TC', signal: 'double', round: id, value: peak };
    const xi = buildLineup(players, scores);
    const bench = xi.bench.reduce((sum, p) => sum + scores[p.id], 0);
    if (xi.bench.length === 4 && xi.bench.every(p => scores[p.id] >= 1.2) && bench > (bb.value ?? 9)) bb = { chip: 'BB', signal: 'bench', round: id, value: bench };
    const blanks = byPlayer.filter(({ matches }) => !matches.length).length;
    if (blanks >= 4 && blanks > (fh.value ?? 0)) fh = { chip: 'FH', signal: 'blank', round: id, value: blanks };
  }
  const issues = players.filter(p => availability(p) < 0.6 || p.form < 2).length;
  const wc: ChipWindow = issues >= 4 ? { chip: 'WC', signal: 'rebuild', round: gw, value: issues } : { chip: 'WC', signal: 'wait' };
  return [tc, bb, fh, wc];
}
export function budgetDelta(before: Squad, after: Squad, data: Dataset) { return cost(after, data.players) - cost(before, data.players); }
