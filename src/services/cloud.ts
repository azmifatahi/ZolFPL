import type { Draft, DraftPlan } from '../domain/model';
import { api, ApiError } from './api';
import type { Workspaces } from './storage';

export type Vault = Record<string, Draft[]>;
const bytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const base64 = (src: Uint8Array<ArrayBuffer>) => btoa(Array.from(src, n => String.fromCharCode(n)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unbase64 = (src: string) => Uint8Array.from(atob(src.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const enc = new TextEncoder();
const dec = new TextDecoder();
const digest = (src: string) => crypto.subtle.digest('SHA-256', enc.encode(src));
const associated = enc.encode('ZolFPL draft archive v1');
export const makeVaultKey = () => base64(bytes(32));
export const validVaultKey = (key: string) => /^[a-zA-Z0-9_-]{43}$/.test(key) && (base64(unbase64(key)) === key);
const safeSeason = (key: string) => /^(demo|20\d\d)$/.test(key);
function sanitizedPlan(plan?: DraftPlan) {
  if (!plan || !Array.isArray(plan.transfers) || plan.transfers.length > 3 || !Number.isFinite(plan.net)) return undefined;
  if (!plan.transfers.every(change => change && safeId(change.in) && safeId(change.out) && (change.hit === 0 || change.hit === 4))) return undefined;
  return { transfers: plan.transfers.map(change => ({ in: change.in, out: change.out, hit: change.hit })), net: plan.net };
}
const safeId = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e9;

export function sanitizeVault(input: unknown): Vault {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid vault');
  const output: Vault = {};
  let count = 0;
  for (const [season, list] of Object.entries(input)) {
    if (!safeSeason(season) || !Array.isArray(list)) continue;
    output[season] = list.filter((draft): draft is Draft => {
      return !!draft && typeof draft.id === 'string' && /^[a-f0-9-]{16,40}$/i.test(draft.id)
        && typeof draft.name === 'string' && draft.name.length <= 72 && Number.isInteger(draft.updated) && draft.updated > 0
        && draft.updated < Date.now() + 7 * 86400_000 && Array.isArray(draft.ids) && draft.ids.length <= 15
        && draft.ids.every(safeId) && new Set(draft.ids).size === draft.ids.length && Number.isInteger(draft.budget)
        && draft.budget >= 100 && draft.budget <= 3000;
    }).map(d => ({ id: d.id, name: d.name, updated: d.updated, budget: d.budget, ids: d.ids, captain: safeId(d.captain) && d.ids.includes(d.captain!) ? d.captain : undefined,
      vice: safeId(d.vice) && d.vice !== d.captain && d.ids.includes(d.vice!) ? d.vice : undefined, deleted: d.deleted === true, round: d.round && d.round >= 1 && d.round <= 38 ? d.round : undefined,
      source: d.source === 'assistant' ? 'assistant' : 'manual', plan: !d.deleted ? sanitizedPlan(d.plan) : undefined }));
    count += output[season].length;
  }
  if (count > 300) throw new Error('Vault capacity exceeded');
  return output;
}
export const fromWorkspaces = (all: Workspaces): Vault => Object.fromEntries(Object.entries(all).map(([season, work]) => [season, work.drafts]));
export function mergeVault(a: Vault, b: Vault): Vault {
  const result: Vault = {};
  for (const season of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const map = new Map<string, Draft>();
    for (const d of [...(a[season] ?? []), ...(b[season] ?? [])]) {
      const old = map.get(d.id);
      if (!old || old.updated < d.updated || (old.updated === d.updated && ((d.deleted && !old.deleted) || (d.deleted === old.deleted && JSON.stringify(d) > JSON.stringify(old))))) map.set(d.id, d);
    }
    result[season] = [...map.values()].sort((x, y) => y.updated - x.updated || x.id.localeCompare(y.id));
  }
  return result;
}
interface Envelope { revision: string | null; iv?: string; ciphertext?: string }
export async function syncCloud(secret: string, local: Vault, request = api) {
  if (!validVaultKey(secret) || !crypto.subtle) throw new Error('Invalid or unavailable key');
  const auth = Array.from(new Uint8Array(await digest(`ZolFPL.auth.v1:${secret}`)), b => b.toString(16).padStart(2, '0')).join('');
  const key = await crypto.subtle.importKey('raw', await digest(`ZolFPL.archive.v1:${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const headers = { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' };
  for (let attempts = 0; attempts < 3; attempts++) {
    const envelope = await request<Envelope>('vault', { headers, cache: 'no-store' });
    let remote: Vault = {};
    if (envelope.revision !== null) {
      if (!/^[a-f0-9]{32}$/.test(envelope.revision) || !/^[A-Za-z0-9_-]{16}$/.test(envelope.iv ?? '')
        || !/^[A-Za-z0-9_-]{22,160000}$/.test(envelope.ciphertext ?? '')) throw new Error('Invalid encrypted vault envelope');
      remote = sanitizeVault(JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unbase64(envelope.iv!),
        additionalData: associated }, key, unbase64(envelope.ciphertext!)))));
    }
    const merged = sanitizeVault(mergeVault(remote, sanitizeVault(local)));
    const iv = bytes(12);
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associated }, key, enc.encode(JSON.stringify(merged)));
    try {
      await request<Envelope>('vault', { method: 'PUT', headers, body: JSON.stringify({ revision: envelope.revision, iv: base64(iv), ciphertext: base64(new Uint8Array(cipher)) }) });
      return merged;
    } catch (e) { if (!(e instanceof ApiError) || e.status !== 409 || attempts === 2) throw e; }
  }
  throw new Error('Vault conflict');
}
