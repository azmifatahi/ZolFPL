import test from 'node:test';
import assert from 'node:assert/strict';
import { demoDataset, demoSquad } from '../src/domain/demo';
import { availability, buildLineup, chipWindows, estimate, makePlan, pricePressure } from '../src/domain/analysis';
import { cost, deadlineRound, defaultRules, findPlayer, validateSquad, type Player } from '../src/domain/model';
import { scheduleItems } from '../src/services/reminders';
import { defaults, emptyWorkspace } from '../src/services/storage';
import { saveDraft } from '../src/services/workspace';
import { makeVaultKey, mergeVault, sanitizeVault, validVaultKey } from '../src/services/cloud';
import { normalizeFeed } from '../src/services/api';

const today = Date.now();
const demo = demoDataset(today);

test('deadline is selected by future timestamp without changing the input zone', () => {
  const round = deadlineRound(demo, today);
  assert.equal(round?.id, 26);
  assert.equal(deadlineRound(demo, Date.parse(round!.deadline))?.id, 27);
  assert.equal(deadlineRound(demo, today + 365 * 86400000), null);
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
