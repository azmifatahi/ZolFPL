import { clubIdentity, playerArabic, type Dataset, type Player, type Pos, type Team, type Squad } from './model';

const entries = [
  ['ARS', 'Arsenal'], ['AVL', 'Aston Villa'], ['BOU', 'Bournemouth'], ['BRE', 'Brentford'], ['BHA', 'Brighton'],
  ['CHE', 'Chelsea'], ['CRY', 'Crystal Palace'], ['EVE', 'Everton'], ['FUL', 'Fulham'], ['IPS', 'Ipswich'],
  ['LEI', 'Leicester'], ['LIV', 'Liverpool'], ['MCI', 'Man City'], ['MUN', 'Man United'], ['NEW', 'Newcastle'],
  ['NFO', 'Nottingham Forest'], ['SOU', 'Southampton'], ['TOT', 'Spurs'], ['WHU', 'West Ham'], ['WOL', 'Wolves'],
] as const;
const teams: Team[] = entries.map(([short, name], i) => {
  const [ar, primary, accent] = clubIdentity[short];
  return { id: i + 1, name, short, ar, primary, accent };
});
const club = (short: string) => teams.find(t => t.short === short)!.id;
// Fictional sample statistics; not a snapshot of the real season.
const seed: [string, string, Pos, number, number, number, number, number, number, number?][] = [
  ['Raya','ARS','GK',55,104,5.7,27.5,0,0], ['Pickford','EVE','GK',43,88,3.5,13.8,0,0],
  ['Gabriel','ARS','DEF',62,107,5.6,32.9,2.9,0.4], ['Konaté','LIV','DEF',51,87,2.9,8.7,1.1,0.5,75],
  ['Aït-Nouri','WOL','DEF',48,68,4.6,11.7,1.8,2.4], ['Robinson','FUL','DEF',47,98,4.1,20.3,0.1,4.3],
  ['Harwood-Bellis','SOU','DEF',40,53,2.6,10.4,0.6,0.2],
  ['Salah','LIV','MID',136,231,9.3,66.4,16.8,8.2], ['Palmer','CHE','MID',108,182,7.4,58.1,12.6,7.9],
  ['Mbeumo','BRE','MID',78,142,6.4,30.2,10.6,4.5], ['Rogers','AVL','MID',55,105,4.9,25.3,5.5,3.2],
  ['Enzo','CHE','MID',48,71,3.3,3.9,2.0,4.1], ['Isak','NEW','FWD',93,159,7.8,46.2,13.7,3.4],
  ['Wood','NFO','FWD',69,136,4.4,35,10.4,1.0], ['João Pedro','BHA','FWD',52,85,4.2,16.9,6.3,3.6],
  ['Haaland','MCI','FWD',147,191,8.1,37.5,21.3,1.8], ['Saka','ARS','MID',102,149,6.8,20.9,8.4,7.4,25],
  ['Gvardiol','MCI','DEF',60,105,5.6,27.8,3.2,0.7], ['Watkins','AVL','FWD',89,148,6.7,23.5,11.9,4.4],
  ['Semenyo','BOU','MID',56,111,6.2,12.4,6.9,3.1], ['Gordon','NEW','MID',71,108,6.1,14.2,5.6,5.4],
  ['Luis Díaz','LIV','MID',75,117,6.0,16.2,7.6,3.6], ['Alisson','LIV','GK',55,96,4.9,9.1,0,0],
  ['Saliba','ARS','DEF',61,94,4.6,24.8,1.3,0.2], ['Milenković','NFO','DEF',49,92,6.8,13.3,2.0,0.8],
  ['Alexander-Arnold','LIV','DEF',73,121,6.2,26.2,1.9,6.7], ['Fernandes','MUN','MID',83,136,7.0,14.8,7.3,9.0],
  ['Gakpo','LIV','FWD',76,101,5.4,12.4,7.5,2.8], ['D. Henderson','CRY','GK',45,83,4.5,8.2,0,0],
  ['Cunha','WOL','FWD',72,121,5.9,19.2,7.8,5.1], ['Son','TOT','MID',98,143,5.2,18.0,9.0,5.8],
  ['E. Martínez','AVL','GK',50,89,4.2,7.5,0,0], ['Bowen','WHU','MID',74,105,5.7,8.9,7.7,4.3],
  ['Kerkez','BOU','DEF',46,81,5.7,10.2,1.4,3.1], ['Mykolenko','EVE','DEF',43,70,4.0,7.9,0.4,1.4],
  ['Wissa','BRE','FWD',61,113,5.4,7.2,10.3,1.4], ['Mateta','CRY','FWD',63,112,5.8,12.8,10.9,0.9],
  ['Murphy','NEW','MID',49,81,5.0,2.5,3.2,5.4], ['Hall','NEW','DEF',50,84,4.8,9.1,0.9,3.8],
];
const players: Player[] = seed.map(([name, short, pos, price, points, form, ownership, xg, xa, chance], i) => ({
  id: i + 1, code: i + 100, name, ar: playerArabic[name] ?? name, club: club(short), pos, price, points, form, ownership, xg, xa,
  minutes: 2150 - (i * 37 % 590) - (name === 'João Pedro' ? 300 : 0), starts: 24 - i % 5,
  chance: chance ?? 100, status: chance && chance < 50 ? 'i' : chance ? 'd' : 'a',
  news: chance ? (chance === 75 ? 'Fitness will be assessed before kickoff.' : 'Not expected to start in the sample round.') : '',
  newsAt: null, in: Math.round(form ** 2 * 3125), out: Math.round((chance ? 11.3 : 9.2 - form / 2.5) ** 2 * 1040),
}));
export const demoSquad: Squad = { ids: Array.from({ length: 15 }, (_, i) => i + 1), budget: 1000, captain: 8, vice: 9 };
export const DEMO_ROUND = 26;
const week = 7 * 86400_000;
const pairs = [
  ['LIV','WOL'], ['ARS','CHE'], ['MCI','NEW'], ['AVL','BOU'], ['MUN','TOT'], ['BHA','EVE'], ['FUL','NFO'], ['BRE','WHU'], ['CRY','LEI'], ['SOU','IPS'],
];
export function demoDataset(anchor = Date.now()): Dataset {
  const deadline = anchor + (1 * 86400 + 14 * 3600 + 28 * 60 + 46) * 1000;
  const rounds = Array.from({ length: 38 }, (_, i) => ({
    id: i + 1, deadline: new Date(deadline + (i + 1 - DEMO_ROUND) * week).toISOString(), current: i === DEMO_ROUND - 2,
    next: i === DEMO_ROUND - 1, finished: i < DEMO_ROUND - 2,
  }));
  const matches = rounds.flatMap(({ id, deadline: d }) => {
    const clubs = entries.map(([s]) => s as string);
    const offset = ((id - DEMO_ROUND) % 19 + 19) % 19;
    const rotation = [clubs[0], ...clubs.slice(1 + offset), ...clubs.slice(1, 1 + offset)];
    const line = id === DEMO_ROUND ? pairs : Array.from({ length: 10 }, (_, i) => [rotation[i], rotation[19 - i]]);
    const schedule = [...line, ...(id === DEMO_ROUND + 2 ? [['LIV','AVL']] : [])];
    return schedule.map(([home, away], i) => {
      const started = id < DEMO_ROUND;
      return {
        id: id * 100 + i + 1, round: id, home: club(home), away: club(away),
        kickoff: new Date(Math.ceil((Date.parse(d) + (90 + i * 30 + (i > 5 ? 1440 : 0)) * 60000) / 1800000) * 1800000).toISOString(),
        homeScore: started ? (i + id) % 4 : null, awayScore: started ? (id + i * 2) % 3 : null,
        started, finished: started && !(id === DEMO_ROUND - 1 && i === 9), homeFdr: id === DEMO_ROUND && i === 0 ? 2 : 2 + (i + id) % 3,
        awayFdr: id === DEMO_ROUND && i === 0 ? 5 : 2 + (i + id + 1) % 3,
      };
    });
  });
  return {
    mode: 'demo', season: 'demo', updated: anchor, teams, players, rounds, matches,
    press: [{ playerCode: 103, publishedAt: new Date(anchor).toISOString(), sourceUrl: 'https://www.premierleague.com/en/news',
      ar: 'مثال توضيحي: الجهاز الفني ينتظر نتيجة اختبار الجاهزية قبل إعلان القائمة.', en: 'Illustrative note: the staff would wait for a fitness check before naming the squad.' }],
  };
}
