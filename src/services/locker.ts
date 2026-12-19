import { isAndroid, nativeTools } from './platform';
import { WORKSPACES_LEGACY_KEY, type Workspaces } from './storage';

export interface WorkspaceRecord { revision: string; value: string }
export interface WorkspaceLocker {
  read(): Promise<WorkspaceRecord | null>;
  write(value: string, previous: string | null): Promise<string>;
}
export interface LegacyWorkspace {
  read(): string | null;
  remove(raw: string): void;
}
export class WorkspaceConflict extends Error {}
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
export const maxWorkspaceBytes = 750_000;
const revisionPattern = /^[a-f0-9]{32}$/;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const validIds = (ids: unknown) => Array.isArray(ids) && ids.length <= 15 && ids.every(id => Number.isSafeInteger(id) && id > 0);
const squad = (value: unknown) => object(value) && validIds(value.ids) && Number.isSafeInteger(value.budget);
const isDraft = (d: unknown) => object(d) && squad(d) && typeof d.id === 'string' && typeof d.name === 'string' && Number.isSafeInteger(d.updated);
const aad = (revision: string) => enc.encode(`ZolFPL device workspace v1:${revision}`);
const newRevision = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

export function parseWorkspaces(raw: string): Workspaces {
  if (enc.encode(raw).length > maxWorkspaceBytes) throw new Error('Workspace capacity exceeded');
  const data: unknown = JSON.parse(raw);
  if (!object(data) || Object.entries(data).some(([season, work]) => !/^(demo|offline|20\d{2})$/.test(season)
    || !object(work) || !squad(work.working) || !(work.baseline === null || squad(work.baseline))
    || !(work.active === null || typeof work.active === 'string') || !Array.isArray(work.drafts) || !work.drafts.every(isDraft))) {
    throw new Error('Invalid saved workspaces');
  }
  return data as Workspaces;
}

/** Preserve old data on any failure; delete legacy plaintext only after durable, authenticated recovery. */
export async function openWorkspaces(locker: WorkspaceLocker, legacy: LegacyWorkspace) {
  let record = await locker.read();
  const raw = legacy.read();
  if (!record && raw != null) {
    const value = JSON.stringify(parseWorkspaces(raw));
    try {
      const started = await locker.write(value, null);
      record = await locker.read();
      if (!record || record.revision !== started || record.value !== value) throw new Error('Workspace migration could not be verified');
    } catch (error) {
      // Another tab may have performed the migration first.
      if (!(error instanceof WorkspaceConflict)) throw error;
      record = await locker.read();
      if (!record) throw error;
    }
  }
  const value = record ? parseWorkspaces(record.value) : {};
  if (record && raw != null) legacy.remove(raw);
  return { value, revision: record?.revision ?? null };
}

export async function sealWorkspace(key: CryptoKey, value: string, revision: string) {
  if (!revisionPattern.test(revision)) throw new Error('Invalid workspace revision');
  const bytes = enc.encode(value);
  if (bytes.length > maxWorkspaceBytes) throw new Error('Workspace capacity exceeded');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(revision) }, key, bytes);
  return { revision, iv, ciphertext };
}
type Envelope = Awaited<ReturnType<typeof sealWorkspace>>;
export async function unsealWorkspace(key: CryptoKey, record: Envelope) {
  if (!revisionPattern.test(record.revision) || record.iv?.byteLength !== 12 || !(record.ciphertext instanceof ArrayBuffer)
    || record.ciphertext.byteLength <= 16 || record.ciphertext.byteLength > maxWorkspaceBytes + 16) throw new Error('Invalid workspace envelope');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: aad(record.revision) }, key, record.ciphertext));
}

const database = 'zolfpl.secure.v1', table = 'workspace', entry = 'archive';
interface BrowserRecord extends Envelope { key: CryptoKey }
let connection: Promise<IDBDatabase> | undefined;
function openDatabase() {
  if (!globalThis.isSecureContext || !globalThis.indexedDB || !globalThis.crypto?.subtle) {
    return Promise.reject(new Error('Encrypted storage requires a secure origin and IndexedDB'));
  }
  if (!connection) connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = undefined; }; resolve(request.result); };
    request.onerror = () => reject(request.error);
  }).catch(err => { connection = undefined; throw err; });
  return connection;
}
async function browserRecord(): Promise<BrowserRecord | undefined> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(table).objectStore(table).get(entry);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const browser: WorkspaceLocker = {
  async read() {
    const record = await browserRecord();
    return record ? { revision: record.revision, value: await unsealWorkspace(record.key, record) } : null;
  },
  async write(value, previous) {
    const original = await browserRecord();
    if ((original?.revision ?? null) !== previous) throw new WorkspaceConflict();
    const key = original ? original.key : await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const envelope = await sealWorkspace(key, value, newRevision());
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
      const read = store.get(entry);
      let conflict = false;
      read.onsuccess = () => {
        if ((read.result?.revision ?? null) !== previous) { conflict = true; tx.abort(); }
        else store.put({ ...envelope, key }, entry);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(conflict ? new WorkspaceConflict() : (tx.error ?? new Error('Workspace commit failed')));
    });
    return envelope.revision;
  },
};
export const workspaceLocker: WorkspaceLocker = isAndroid ? {
  async read() { return (await nativeTools.readWorkspace()).record ?? null; },
  async write(value, previous) {
    try { return (await nativeTools.writeWorkspace({ value, previous })).revision; }
    catch (e) { if ((e as { code?: string })?.code === 'WORKSPACE_CONFLICT') throw new WorkspaceConflict(); throw e; }
  },
} : browser;
export const legacyWorkspace: LegacyWorkspace = {
  read: () => localStorage.getItem(WORKSPACES_LEGACY_KEY),
  remove: raw => { if (localStorage.getItem(WORKSPACES_LEGACY_KEY) === raw) localStorage.removeItem(WORKSPACES_LEGACY_KEY); },
};
