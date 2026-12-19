import test from 'node:test';
import assert from 'node:assert/strict';
import { demoDataset, demoSquad } from '../src/domain/demo';
import { assignArmband, availability, buildLineup, chipWindows, estimate, makePlan, pricePressure, squadLineup, transferHit } from '../src/domain/analysis';
import { cost, deadlineRound, defaultRules, findPlayer, validateSquad, visibleRound, type Player } from '../src/domain/model';
import { scheduleItems } from '../src/services/reminders';
import { defaults, emptyWorkspace } from '../src/services/storage';
import { prepareLocalDraft, saveDraft } from '../src/services/workspace';
import { makeVaultKey, mergeVault, sanitizeVault, validVaultKey } from '../src/services/cloud';
import { normalizeFeed } from '../src/services/api';

const today = Date.now();
const demo = demoDataset(today);

test('deadline is selected by future timestamp without changing the input zone', () => {
  const round = deadlineRound(demo, today);
  assert.equal(round?.id, 26);
  assert.equal(deadlineRound(demo, Date.parse(round!.deadline))?.id, 27);
  assert.equal(deadlineRound(demo, today + 365 * 86400000), null);
  const moved = { ...demo, rounds: demo.rounds.map(r => r.id === 26 ? { ...r, deadline: new Date(Date.parse(demo.rounds.find(item => item.id === 27)!.deadline) + 60_000).toISOString() } : r) };
  assert.equal(deadlineRound(moved, today)?.id, 27);
  const playing = { ...demo, mode: 'live' as const, matches: demo.matches.map((m, i) => i === 0 ? { ...m, started: true, finished: false } : m) };
  assert.equal(visibleRound(playing, today)?.id, playing.matches[0].round);
  assert.equal(deadlineRound(playing, today)?.id, 26);
});

test('squad constrains budget, duplicates, position quotas and club quota', () => {
  assert.equal(cost(demoSquad, demo.players), 985);
  assert.equal(validateSquad(demoSquad, demo, true), null);
  assert.equal(validateSquad({ ...demoSquad, budget: 980 }, demo), 'budget');
  assert.equal(validateSquad({ ...demoSquad, ids: [1, 1] }, demo), 'duplicate');
  assert.equal(validateSquad({ ...demoSquad, ids: [1, 2, 23] }, demo), 'position');
  assert.equal(validateSquad({ ...demoSquad, ids: [4, 8, 22, 23] }, demo), 'club');
  assert.equal(validateSquad({ ...demoSquad, ids: [30] }, demo, true), 'incomplete');
  assert.equal(validateSquad({ ...demoSquad, ids: [999] }, demo), 'unknown');
  assert.equal(validateSquad({ ...demoSquad, ids: demoSquad.ids.slice(0, 14) }, demo, true), 'incomplete');
  assert.equal(validateSquad({ ...demoSquad, ids: [...demoSquad.ids, 999] }, demo, true), 'full');
});

test('plan finds a valid XI and ordered bench, and chooses distinct captain and vice', () => {
  const locked = 9;
  const plan = makePlan(demo, demoSquad, 26, { ...defaultRules, lockCaptain: locked })!;
  assert.ok(plan);
  assert.equal(plan.lineup.xi.length, 11);
  assert.equal(plan.lineup.bench.length, 4);
  assert.equal(plan.lineup.bench[0].pos, 'GK');
  assert.equal(plan.lineup.captain?.id, locked);
  assert.notEqual(plan.lineup.vice?.id, locked);
  assert.equal(plan.lineup.xi.filter(p => p.pos === 'GK').length, 1);
  assert.ok(plan.lineup.xi.filter(p => p.pos === 'DEF').length >= 3);
  assert.ok(plan.lineup.xi.filter(p => p.pos === 'FWD').length >= 1);
  assert.equal(validateSquad(plan.squad, demo, true), null);
  assert.ok(plan.transfers.length > 0 && plan.transfers.length <= 2);
  assert.equal(plan.hit, 0);
  assert.ok(plan.net >= 0);
  assert.equal(makePlan(demo, { ...demoSquad, ids: [3, 8, 9] }, 26, defaultRules), null);
});

test('does not burn a transfer when a hit cannot be justified, and respects a zero cap', () => {
  const noHit = makePlan(demo, demoSquad, 26, { ...defaultRules, free: 0 });
  assert.equal(noHit?.transfers.length, 0);
  assert.equal(noHit?.holdReason, 'rule');
  assert.equal(makePlan(demo, demoSquad, 26, { ...defaultRules, maxTransfers: 0 })?.transfers.length, 0);
  const allStrong = demo.players.map(p => demoSquad.ids.includes(p.id) ? { ...p, form: 11 } : { ...p, form: 0, status: 'u' });
  const value = makePlan({ ...demo, players: allStrong }, demoSquad, 26, { ...defaultRules, free: 0, hits: 'allow' });
  assert.equal(value?.hit, 0);
  assert.equal(value?.holdReason, 'value');
});

test('availability reduces expected output and blank fixtures give zero', () => {
  const salah = findPlayer(demo, 8)!;
  assert.ok(estimate(demo, salah, 26) > estimate(demo, { ...salah, chance: 50 }, 26));
  assert.equal(availability({ ...salah, status: 's', chance: 100 }), 0);
  assert.equal(estimate(demo, salah, 99), 0);
  assert.equal(pricePressure({ ...salah, in: null }), 'unknown');
  assert.equal(pricePressure({ ...salah, in: 0, out: 80000 }), 'down');
  assert.equal(chipWindows(demo, demoSquad, 26).length, 4);
  assert.equal(chipWindows(demo, demoSquad, 26)[0].signal, 'double');
});

test('lineup refuses to suggest a malformed 11-player formation', () => {
  const forwards = Array.from({ length: 11 }, (_, index) => ({ ...findPlayer(demo, 13)!, id: 200 + index })) as Player[];
  assert.equal(buildLineup(forwards, {}).xi.length, 0);
});

test('reminders use the 24h, 3h and 30m offsets and respect opt-out', () => {
  const deadline = deadlineRound(demo, today)!;
  assert.equal(scheduleItems(demo, defaults, today).length, 0);
  const live = { ...demo, mode: 'live' } as const;
  const pending = scheduleItems(live, { ...defaults, reminders: true }, today);
  const relevant = pending.filter(item => String(item.id).startsWith('2626'));
  assert.deepEqual(relevant.map(item => (Date.parse(deadline.deadline) - item.fire) / 60000), [1440, 180, 30]);
  const late = scheduleItems(live, { ...defaults, reminders: true }, Date.parse(deadline.deadline) - 2 * 3600000);
  assert.equal(late.filter(item => String(item.id).startsWith('2626')).length, 1);
});

test('drafts are copied and encrypted-vault merges retain deletion markers', () => {
  const ids = [...demoSquad.ids];
  const work = saveDraft(emptyWorkspace('demo'), { ...demoSquad, ids }, '  Gameweek plan  ', 26);
  ids.pop();
  const [local] = work.drafts;
  assert.equal(local.name, 'Gameweek plan');
  assert.equal(local.ids.length, 15);
  const [merged] = mergeVault({ demo: [local] }, { demo: [{ ...local, updated: local.updated + 1, deleted: true }] }).demo;
  assert.equal(merged.deleted, true);
  const cleaned = sanitizeVault(JSON.parse(JSON.stringify({ demo: [local], invalid: [local] })));
  assert.deepEqual(Object.keys(cleaned), ['demo']);
  assert.equal(validVaultKey(makeVaultKey()), true);
  assert.equal(validVaultKey('not-a-key'), false);
});

test('normalization leaves unknown metrics null, and verified press notes never improve availability', () => {
  const feed = normalizeFeed({
    events: [{ id: 1, deadline_time: '2026-08-20T12:00:00Z', is_next: true }], teams: [{ id: 1, name: 'Liverpool', short_name: 'LIV' }, { id: 2, name: 'Arsenal', short_name: 'ARS' }],
    elements: [{ id: 1, code: 17, web_name: 'Salah', team: 1, element_type: 3, now_cost: 130, status: 'a', chance_of_playing_next_round: 75 },
      { id: 2, code: 18, web_name: 'Gabriel', team: 2, element_type: 2, now_cost: 62, status: 'a', chance_of_playing_next_round: 25 }],
    fixtures: [{ id: 3, event: 1, team_h: 1, team_a: 2, team_h_score: 0, team_a_score: 0, finished_provisional: true }],
    press: [17,18].map(playerCode => ({ playerCode, publishedAt: new Date().toISOString(), sourceUrl: 'https://example.org/press', en: 'note', ar: 'ملاحظة', availabilityCeiling: 50 })),
    updated: Date.now(), stale: true,
  });
  assert.equal(feed.mode, 'stale');
  assert.equal(feed.players[0].chance, 50);
  assert.equal(feed.players[1].chance, 25);
  assert.equal(feed.players[0].xg, null);
  assert.equal(feed.matches[0].finished, true);
  assert.equal(feed.matches[0].homeScore, 0);
});


test('assigning captain or vice keeps both in the XI, distinct and in the squad', () => {
  const original = squadLineup(demo, demoSquad, 26);
  assert.equal(validateSquad({ ...demoSquad, vice: demoSquad.captain }, demo, true), 'armband');
  assert.equal(validateSquad({ ...demoSquad, captain: 999999 }, demo, true), 'armband');
  assert.equal(assignArmband(demo, demoSquad, 26, original.captain!.id, 'vice'), null);
  assert.equal(assignArmband(demo, demoSquad, 26, original.bench[0].id, 'vice'), null);
  const switched = assignArmband(demo, demoSquad, 26, original.vice!.id, 'captain')!;
  assert.equal(switched.captain, original.vice!.id);
  assert.notEqual(switched.captain, switched.vice);
  for (const id of [switched.captain, switched.vice]) assert.ok(squadLineup(demo, switched, 26).xi.some(p => p.id === id));
});

test('each transfer beyond the free allowance costs four, only a justified eligible hit is taken', () => {
  assert.deepEqual([0, 1, 2, 3].map(used => transferHit(used, 2)), [0, 0, 4, 4]);
  assert.equal(transferHit(0, 0), 4);
  const out = findPlayer(demo, demoSquad.captain!)!;
  const incoming: Player = { ...out, id: 9991, form: 20, status: 'a', chance: 100, minutes: 2250, starts: 25, points: 210 };
  const withFlag = (status: string) => ({ ...demo, players: [...demo.players.filter(p => demoSquad.ids.includes(p.id))
    .map(p => p.id === out.id ? { ...p, status, chance: 0 } : p), incoming] });
  const rule = { ...defaultRules, maxTransfers: 1, free: 0 };
  assert.equal(makePlan(withFlag('i'), demoSquad, 26, rule)?.hit, 0);
  const paid = makePlan(withFlag('i'), demoSquad, 26, { ...rule, hits: 'injured' })!;
  assert.equal(paid.transfers[0].out.id, out.id);
  assert.equal(paid.transfers[0].hit, 4);
  assert.equal(paid.hit, 4);
  assert.equal(paid.net, +(paid.transfers[0].gain - 4).toFixed(2));
  assert.equal(validateSquad(paid.squad, withFlag('i'), true), null);
  assert.equal(makePlan(withFlag('s'), demoSquad, 26, { ...rule, hits: 'injured' })?.hit, 0);
  assert.equal(makePlan(withFlag('s'), demoSquad, 26, { ...rule, hits: 'allow' })?.hit, 4);
  assert.equal(makePlan(withFlag('i'), demoSquad, 26, { ...rule, free: 1, hits: 'allow' })?.hit, 0);
});

test('auto-draft requires opt-in, fresh live data, a visible app, and the chosen deadline window', () => {
  const work = { ...emptyWorkspace('2026'), working: demoSquad };
  const deadline = Date.parse(deadlineRound(demo, today)!.deadline);
  const now = deadline - 25 * 60_000;
  const live = { ...demo, mode: 'live', season: '2026', updated: now } as const;
  const opts = { ...defaultRules, mode: 'draft-auto', lead: 30, lockCaptain: 9 } as const;
  const prepare = (data = live, rules = opts, nowAt = now, visible = true) => prepareLocalDraft(data, work, rules, nowAt, visible, 'My plan');
  assert.equal(prepareLocalDraft(live, work, defaultRules, now, true, 'Manual'), work);
  assert.equal(prepare(live, opts, now, false), work);
  assert.equal(prepare({ ...live, updated: now - 6 * 60_000 }), work);
  assert.equal(prepare({ ...live, updated: now - 10 * 60_000 }, opts, now - 10 * 60_000), work);
  assert.equal(prepare({ ...live, updated: deadline }, opts, deadline), work);
  for (const mode of ['demo', 'stale', 'offline'] as const) {
    assert.equal(prepareLocalDraft({ ...live, mode }, work, opts, now, true, 'Do not save'), work);
  }
  const saved = prepare();
  assert.equal(saved.working, work.working);
  assert.equal(saved.active, work.active);
  assert.equal(saved.drafts.length, 1);
  assert.equal(saved.drafts[0].captain, 9);
  assert.equal(saved.prepared, '2026:26');
  assert.equal(prepareLocalDraft(live, saved, opts, now + 1000, true, 'Duplicate'), saved);
});
