import assert from 'node:assert/strict';
import test from 'node:test';
import { demoDataset } from '../src/domain/demo';
import { ApiError, type PublicPicks } from '../src/services/api';
import { parseEntryId, publishedLineup, publishedRounds, PublicTeamError, readPublishedTeam } from '../src/services/publicTeam';

const now = Date.parse('2026-12-19T12:00:00Z');
const data = { ...demoDataset(now), mode: 'live' as const, season: '2026' };
// 3-5-2 in submitted position order. Include both goalkeepers and four bench players.
const order = [1, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 2, 3, 7, 13];
const publicPicks = (): PublicPicks => ({
  picks: order.map((element, i) => ({ element, position: i + 1, captain: i === 4, vice: i === 5 })).reverse(), bank: 28,
});
const issue = (value: string, retryMs = 0) => (err: unknown) => err instanceof PublicTeamError && err.issue === value && err.retryMs === retryMs;

test('entry IDs accept Arabic and Persian digits and reject non-ID strings', () => {
  assert.equal(parseEntryId(' ١٢٣٤٥٦٧٨ '), 12345678);
  assert.equal(parseEntryId('۱۲۳۴۵۶۷۸'), 12345678);
  assert.equal(parseEntryId('00000001'), 1);
  for (const invalid of ['', '0', '٠', '000000000', '1e6', '-2', '1.0', '1 23', '100000000', '/entry/2/']) assert.equal(parseEntryId(invalid), null);
});

test('entry mode opens the most recent eligible public squad in its exact lineup order', async () => {
  assert.deepEqual(publishedRounds(data, now).slice(0, 3).map(r => r.id), [25, 24, 23]);
  const team = await readPublishedTeam({ ...data, mode: 'stale' }, 123, undefined, {
    now, read: async (entry, round) => {
      assert.equal(entry, 123); assert.equal(round, 25);
      return publicPicks();
    },
  });
  const lineup = publishedLineup(data, team);
  assert.deepEqual(lineup?.xi.map(p => p.id), order.slice(0, 11));
  assert.deepEqual(lineup?.bench.map(p => p.id), order.slice(11));
  assert.equal(lineup?.formation, '3-5-2');
  assert.equal(lineup?.captain?.id, 8);
  assert.equal(lineup?.vice?.id, 9);
  assert.equal(team.bank, 28);
  assert.equal(publishedLineup({ ...data, season: '2027' }, team), null);
  assert.equal(publishedLineup({ ...data, mode: 'demo' }, team), null);
  assert.equal(publishedLineup({ ...data, players: data.players.filter(p => p.id !== 8) }, team), null);
});

test('automatic lookup may use one older round after a 404; explicit lookup never changes the round', async () => {
  const seen: number[] = [];
  const read = async (_entry: number, round: number) => {
    seen.push(round);
    if (round === 25) throw new ApiError(404);
    return publicPicks();
  };
  assert.equal((await readPublishedTeam(data, 1, undefined, { now, read })).round, 24);
  assert.deepEqual(seen.splice(0), [25, 24]);
  await assert.rejects(readPublishedTeam(data, 1, 25, { now, read }), issue('unpublished'));
  assert.deepEqual(seen, [25]);
});

test('unsupported datasets/rounds and invalid IDs do not initiate any picks read', async () => {
  let calls = 0;
  const opts = { now, read: async () => { calls++; return publicPicks(); } };
  await assert.rejects(readPublishedTeam(data, 0, undefined, opts), issue('entry'));
  await assert.rejects(readPublishedTeam(data, 1.8, undefined, opts), issue('entry'));
  await assert.rejects(readPublishedTeam(data, 1, 26, opts), issue('round'));
  await assert.rejects(readPublishedTeam({ ...data, mode: 'demo' }, 1, 25, opts), issue('feed'));
  await assert.rejects(readPublishedTeam({ ...data, mode: 'offline' }, 1, 25, opts), issue('feed'));
  await assert.rejects(readPublishedTeam({ ...data, mode: 'stale', updated: now - 25 * 3600_000 }, 1, 25, opts), issue('feed'));
  assert.equal(calls, 0);
});

test('published squads must have 15 unique known players and unambiguous FPL positions and armbands', async () => {
  for (const mutate of [
    (picks: PublicPicks['picks']) => picks.pop(),
    (picks: PublicPicks['picks']) => { picks[0].element = 1010101; },
    (picks: PublicPicks['picks']) => { picks[0].element = picks[1].element; },
    (picks: PublicPicks['picks']) => { picks[0].position = picks[1].position; },
    (picks: PublicPicks['picks']) => { picks[0].captain = true; },
    (picks: PublicPicks['picks']) => { picks.find(p => p.captain)!.vice = true; },
  ]) {
    const reply = publicPicks(); mutate(reply.picks);
    await assert.rejects(readPublishedTeam(data, 1, 25, { now, read: async () => reply }), issue('changed'));
  }
  const reply = publicPicks(); reply.bank = -1;
  const valid = await readPublishedTeam(data, 1, 25, { now, read: async () => reply });
  assert.equal(valid.bank, null);
});

test('401/403, throttle and network failures are actionable without switching rounds or revealing error bodies', async () => {
  for (const [status, kind] of [[401, 'restricted'], [403, 'restricted'], [429, 'limited'], [503, 'network']] as const) {
    let calls = 0;
    await assert.rejects(readPublishedTeam(data, 1, undefined, { now, read: async () => {
      calls++; throw new ApiError(status, 3000);
    } }), issue(kind, 3000));
    assert.equal(calls, 1);
  }
});

test('cancelling during a native-style read discards any returned picks and prevents fallback', async () => {
  const controller = new AbortController();
  const pending = readPublishedTeam(data, 1, undefined, { now, signal: controller.signal, read: async () => {
    controller.abort();
    return publicPicks();
  } });
  await assert.rejects(pending, { name: 'AbortError' });
});
