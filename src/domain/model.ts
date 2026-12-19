export type Lang = 'ar' | 'en';
export type Pos = 'GK' | 'DEF' | 'MID' | 'FWD';
export const positions: Pos[] = ['GK', 'DEF', 'MID', 'FWD'];
export const quotas: Record<Pos, number> = { GK: 2, DEF: 5, MID: 5, FWD: 3 };

export interface Team { id: number; short: string; name: string; ar: string; primary: string; accent: string }
export interface Player {
  id: number; code: number; name: string; ar: string; club: number; pos: Pos;
  price: number; points: number; form: number; ownership: number; xg: number | null; xa: number | null;
  minutes: number; starts: number | null; status: string; chance: number | null; news: string;
  newsAt: string | null; in: number | null; out: number | null;
}
export interface Round { id: number; deadline: string; current: boolean; next: boolean; finished: boolean }
export interface Match {
  id: number; round: number; home: number; away: number; kickoff: string | null;
  homeScore: number | null; awayScore: number | null; started: boolean; finished: boolean; homeFdr: number; awayFdr: number;
}
export interface PressNote { playerCode: number; publishedAt: string; sourceUrl: string; ar: string; en: string; availabilityCeiling?: number }
export interface Dataset {
  mode: 'demo' | 'live' | 'stale' | 'offline'; season: string; updated: number; source?: 'official' | 'github';
  rounds: Round[]; teams: Team[]; players: Player[]; matches: Match[]; press: PressNote[];
}
export interface Squad {
  ids: number[]; budget: number;
  captain?: number; vice?: number;
}
export interface DraftPlan { transfers: { in: number; out: number; hit: 0 | 4 }[]; net: number }
export interface Draft extends Squad { id: string; name: string; updated: number; deleted?: boolean; round?: number; source?: 'assistant' | 'manual'; plan?: DraftPlan }
export type HitPolicy = 'never' | 'injured' | 'allow';
export interface Rules {
  mode: 'review' | 'draft-auto'; free: number; maxTransfers: number; hits: HitPolicy;
  lockCaptain: number | null; captainSeason?: string; lead: 30 | 60 | 180;
}
export const defaultRules: Rules = { mode: 'review', free: 2, maxTransfers: 2, hits: 'never', lockCaptain: null, lead: 60 };
export const emptySquad: Squad = { ids: [], budget: 1000 };

export const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;
export const findTeam = (data: Dataset, id: number) => data.teams.find(t => t.id === id);
export const findPlayer = (data: Dataset, id: number) => data.players.find(p => p.id === id);
export const gameweek = (round: number, lang: Lang) => lang === 'ar' ? `الجولة ${round}` : `Gameweek ${round}`;
export const matchStatus = (m: Match) => m.finished ? 'finished' : m.started ? 'live' : 'upcoming';
export const matchSort = (a: Match, b: Match) => (a.kickoff ?? 'z').localeCompare(b.kickoff ?? 'z') || a.id - b.id;

export function deadlineRound(data: Dataset, now = Date.now()) {
  let next: Round | null = null, earliest = Infinity;
  for (const round of data.rounds) {
    const deadline = Date.parse(round.deadline);
    if (!round.finished && deadline > now && deadline < earliest) { next = round; earliest = deadline; }
  }
  return next;
}
export function visibleRound(data: Dataset, now = Date.now()) {
  const live = data.mode === 'live' ? data.matches.find(m => matchStatus(m) === 'live') : undefined;
  return (live && data.rounds.find(r => r.id === live.round)) || deadlineRound(data, now) || data.rounds.find(r => r.current) || data.rounds.at(-1) || null;
}
export function cost(squad: Squad, players: Player[]) {
  const ids = new Set(squad.ids);
  return players.reduce((total, p) => ids.has(p.id) ? total + p.price : total, 0);
}
export type SquadIssue = 'duplicate' | 'unknown' | 'full' | 'position' | 'club' | 'budget' | 'armband' | 'incomplete';
export function validateSquad(squad: Squad, data: Dataset, complete = false): SquadIssue | null {
  if (new Set(squad.ids).size !== squad.ids.length) return 'duplicate';
  if (squad.ids.length > 15) return 'full';
  const players = squad.ids.map(id => findPlayer(data, id));
  if (players.some(p => !p)) return 'unknown';
  const counts: Partial<Record<Pos, number>> = {};
  const clubs: Record<number, number> = {};
  for (const p of players as Player[]) {
    if ((counts[p.pos] = (counts[p.pos] ?? 0) + 1) > quotas[p.pos]) return 'position';
    if ((clubs[p.club] = (clubs[p.club] ?? 0) + 1) > 3) return 'club';
  }
  if (!Number.isSafeInteger(squad.budget) || squad.budget < 100 || squad.budget > 3000 || cost(squad, data.players) > squad.budget) return 'budget';
  if (complete && squad.ids.length !== 15) return 'incomplete';
  if ((squad.captain != null && !squad.ids.includes(squad.captain))
    || (squad.vice != null && (!squad.ids.includes(squad.vice) || squad.vice === squad.captain))) return 'armband';
  return null;
}

export const clubIdentity: Record<string, [string, string, string]> = {
  ARS: ['أرسنال', '#ce2840', '#f7d586'], AVL: ['أستون فيلا', '#8d264d', '#9cd8ec'], BOU: ['بورنموث', '#be2f3c', '#242933'],
  BRE: ['برينتفورد', '#d43d45', '#f8ebd9'], BHA: ['برايتون', '#2370c6', '#e7f0ff'], BUR: ['بيرنلي', '#772449', '#94cde9'],
  CHE: ['تشيلسي', '#2552ad', '#f5e7b6'], CRY: ['كريستال بالاس', '#2b55ad', '#ed6363'], EVE: ['إيفرتون', '#2959ac', '#e1ecff'],
  FUL: ['فولهام', '#e5e5e8', '#bc3440'], LEE: ['ليدز', '#e8e4bc', '#2f59a2'], LEI: ['ليستر سيتي', '#275da7', '#f8d373'],
  LIV: ['ليفربول', '#c63241', '#f8ddab'], MCI: ['مان سيتي', '#78c5e6', '#203b66'], MUN: ['مان يونايتد', '#c5343c', '#ffd55f'],
  NEW: ['نيوكاسل', '#343943', '#d4d8df'], NFO: ['نوتنغهام', '#c62e3b', '#f2ebdf'], SOU: ['ساوثهامبتون', '#cf3445', '#eef1ee'],
  SUN: ['سندرلاند', '#c33340', '#f2e9d6'], TOT: ['توتنهام', '#e6ebf3', '#223257'], WHU: ['وست هام', '#81284c', '#acd8ed'],
  WOL: ['وولفرهامبتون', '#e9ac32', '#272927'], IPS: ['إبسويتش', '#285b9f', '#f5edf0'], COV: ['كوفنتري', '#70b8df', '#183a61'],
  HUL: ['هال سيتي', '#e4a23d', '#241d18'],
};

export const playerArabic: Record<string, string> = {
  Salah: 'محمد صلاح', Haaland: 'إيرلينغ هالاند', Saka: 'بوكايو ساكا', Palmer: 'كول بالمر', Isak: 'ألكسندر إيزاك',
  'João Pedro': 'جواو بيدرو', Gabriel: 'غابرييل', Raya: 'ديفيد رايا', Mbeumo: 'براين مبيومو', Wood: 'كريس وود',
  'Aït-Nouri': 'ريان آيت نوري', Gvardiol: 'يوشكو غفارديول', Konaté: 'إبراهيما كوناتي', Pickford: 'جوردان بيكفورد',
  Robinson: 'أنتوني روبنسون', 'Harwood-Bellis': 'تايلور هاروود بيلس', Rogers: 'مورغان روجرز', Enzo: 'إنزو فرنانديز',
  Semenyo: 'أنطوان سيمينيو', Watkins: 'أولي واتكينز', Gordon: 'أنتوني غوردون', 'Luis Díaz': 'لويس دياز',
  Alisson: 'أليسون', Saliba: 'ويليام ساليبا', Milenković: 'نيكولا ميلينكوفيتش', 'Alexander-Arnold': 'ترينت ألكسندر أرنولد',
  Fernandes: 'برونو فرنانديز', Gakpo: 'كودي خاكبو', 'D. Henderson': 'دين هندرسون', Cunha: 'ماتيوس كونيا',
  Kerkez: 'ميلوش كيركيز', Mykolenko: 'فيتالي ميكولينكو', Wissa: 'يوان ويسا', Mateta: 'جان فيليب ماتيتا', Murphy: 'جاكوب مورفي', Hall: 'لويس هول',
  Pedro: 'جواو بيدرو', Son: 'سون هيونغ مين', 'E. Martínez': 'إيميليانو مارتينيز', Bowen: 'جارود بوين',
};
