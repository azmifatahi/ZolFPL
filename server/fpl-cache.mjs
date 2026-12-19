import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';

export const CACHE_TAG = 'fpl-public-cache';
export const CACHE_MAX_AGE = 24 * 3600_000;
const prefix = 'ZOLFPL_FPL_CACHE_V1:';
const limit = 100_000;
const inflated = 2_800_000;

export function snapshotTimestamp(feed, now = Date.now()) {
  if (!feed || typeof feed !== 'object' || !Number.isSafeInteger(feed.updated) || feed.updated < now - CACHE_MAX_AGE || feed.updated > now + 120_000
      || !Array.isArray(feed.events) || !feed.events.length || feed.events.length > 38
      || !Array.isArray(feed.teams) || feed.teams.length !== 20
      || !Array.isArray(feed.elements) || !feed.elements.length || feed.elements.length > 2400
      || !Array.isArray(feed.fixtures) || feed.fixtures.length > 400) throw new Error('Invalid or expired public FPL snapshot');
  return feed.updated;
}
export function encodeSnapshot(feed, now = Date.now()) {
  snapshotTimestamp(feed, now);
  if (feed.stale) throw new Error('Refusing to publish a stale FPL snapshot');
  const { events, teams, elements, fixtures, updated } = feed;
  const plaintext = Buffer.from(JSON.stringify({ events, teams, elements, fixtures, updated }));
  if (plaintext.length > inflated) throw new Error('Public snapshot too large');
  const packed = brotliCompressSync(plaintext, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }).toString('base64url');
  if (packed.length > limit) throw new Error('Compressed snapshot too large');
  return `Public FPL snapshot · captured ${new Date(updated).toISOString()}\n\nThis prerelease contains public data, not an Android update.\n\n${prefix}${packed}\n`;
}
export function decodeSnapshot(text, now = Date.now()) {
  if (typeof text !== 'string' || text.length > limit + 500) throw new Error('Invalid public snapshot envelope');
  const contents = text.split('\n').find(line => line.startsWith(prefix))?.slice(prefix.length);
  if (!contents || !/^[A-Za-z0-9_-]+$/.test(contents) || contents.length > limit) throw new Error('Invalid public snapshot contents');
  const parsed = JSON.parse(brotliDecompressSync(Buffer.from(contents, 'base64url'), { maxOutputLength: inflated }).toString('utf8'));
  snapshotTimestamp(parsed, now);
  return { ...parsed, stale: true, source: 'github', press: [] };
}
