import { makePlan } from '../domain/analysis';
import { deadlineRound, type Dataset, type Draft, type Rules, type Squad } from '../domain/model';
import type { Workspace } from './storage';

export function saveDraft(work: Workspace, squad: Squad, name: string, round: number | undefined, source: Draft['source'] = 'manual', replace: string | null = null, plan?: Draft['plan']): Workspace {
  const updated = Date.now();
  const existing = work.drafts.find(d => d.id === replace && !d.deleted);
  const draft: Draft = { ids: [...squad.ids], budget: squad.budget, captain: squad.ids.includes(squad.captain ?? -1) ? squad.captain : undefined, vice: squad.vice !== squad.captain && squad.ids.includes(squad.vice ?? -1) ? squad.vice : undefined, id: existing?.id ?? (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')),
    name: name.trim().slice(0, 72), round, source, plan, updated: Math.max(updated, (existing?.updated ?? 0) + 1) };
  return { ...work, working: squad, active: draft.id, drafts: [draft, ...work.drafts.filter(d => d.id !== draft.id)] };
}

/** Never operates on an external account; an approved plan is a separate, local draft. */
export function prepareLocalDraft(data: Dataset, work: Workspace, rules: Rules, now: number, visible: boolean, name: string) {
  if (!visible || rules.mode !== 'draft-auto' || data.mode !== 'live' || now - data.updated > 5 * 60_000
    || now - data.updated < -120_000 || work.drafts.length >= 75) return work;
  if (rules.lockCaptain != null && (!rules.captainSeason || rules.captainSeason === data.season)
    && !work.working.ids.includes(rules.lockCaptain)) return work;
  const round = deadlineRound(data, now);
  const lead = [30, 60, 180].includes(rules.lead) ? rules.lead : 60;
  if (!round || Date.parse(round.deadline) - now > lead * 60_000) return work;
  const key = `${data.season}:${round.id}`;
  if (work.prepared === key) return work;
  const plan = makePlan(data, work.working, round.id, rules);
  if (!plan) return work;
  const saved = saveDraft(work, plan.squad, name, round.id, 'assistant', null, {
    net: plan.net, transfers: plan.transfers.map(change => ({ in: change.in.id, out: change.out.id, hit: change.hit ? 4 : 0 })),
  });
  return { ...saved, working: work.working, active: work.active, prepared: key };
}
