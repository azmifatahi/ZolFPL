import { CACHE_TAG, decodeSnapshot } from './fpl-cache.mjs';
import { readFile } from 'node:fs/promises';

export const REPO = 'azmifatahi/ZolFPL';
export const PACKAGE = 'com.zolfpl.app';
const FPL = 'https://fantasy.premierleague.com/api/';
const githubHosts = new Set(['github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);
const UA = 'ZolFPL/1.0 (read-only fantasy football dashboard; github.com/azmifatahi/ZolFPL)';

/** Coalesces concurrent reads, caps cache size and honors upstream Retry-After. */
async function readJson(response, max) {
  if (!response.body || Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel();
    throw new Error('Response exceeds the public read limit');
  }
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('Response exceeds the public read limit'); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } finally { reader.releaseLock(); }
}

export function cachedSources(fetcher = fetch, clock = Date.now, timeoutFor = options => options.github || options.redirects === 'follow' ? 4_500 : 5_000) {
  const slots = new Map();
  return async function get(key, ttl, load, staleFor = 21600_000) {
    const now = clock();
    let slot = slots.get(key);
    if (!slot) {
      if (slots.size >= 350) {
        const evictable = [...slots].find(([, v]) => !v.pending);
        if (!evictable) throw new Error('Source cache busy');
        slots.delete(evictable[0]);
      }
      slot = { time: 0, retry: 0, failed: false };
      slots.set(key, slot);
    }
    // Negative entry lookups must not hide newly published picks around a deadline.
    const freshFor = typeof ttl === 'function' ? ttl(slot.payload) : ttl;
    if (!slot.failed && slot.time && now - slot.time < freshFor) return { payload: slot.payload, time: slot.time, stale: false };
    const old = () => {
      if (slot.time && clock() - slot.time < staleFor) return { payload: slot.payload, time: slot.time, stale: true };
      throw Object.assign(new Error('Source unavailable', { cause: slot.error }), { wait: Math.max(0, slot.retry - clock()), upstreamStatus: slot.error?.upstreamStatus });
    };
    if (slot.pending) return slot.pending;
    if (now < slot.retry) return old();
    async function fetchJson(address, { allow404 = false, github = false, redirects = 'error' } = {}) {
      const signal = AbortSignal.timeout(timeoutFor({ github, redirects }));
      let url = new URL(address);
      for (let hops = 0; hops <= 5; hops++) {
        if (redirects === 'follow' && (url.protocol !== 'https:' || url.port || url.username || url.password || !githubHosts.has(url.hostname))) throw new Error('Unexpected GitHub asset origin');
        const response = await fetcher(url.href, { signal, redirect: redirects === 'follow' ? 'manual' : 'error',
          headers: { Accept: github ? 'application/vnd.github+json' : 'application/json', 'User-Agent': UA } });
        if (redirects === 'follow' && [301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get('location');
          await response.body?.cancel();
          if (!location) throw new Error('Missing redirect location');
          url = new URL(location, url);
          continue;
        }
        if (allow404 && response.status === 404) { await response.body?.cancel(); return null; }
        if (!response.ok) {
          const header = response.headers.get('retry-after');
          const supplied = header && (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - clock());
          const cooldown = response.status === 429 || response.status === 403 ? 300_000 : 30_000;
          await response.body?.cancel();
          const error = new Error(`Upstream HTTP ${response.status}`);
          error.wait = Math.min(86_400_000, Math.max(cooldown, Number.isFinite(supplied) ? supplied : 0));
          error.upstreamStatus = response.status;
          error.global = response.status === 429 || response.status === 403;
          throw error;
        }
        return readJson(response, redirects === 'follow' ? 8192 : github ? 350_000 : 3_800_000);
      }
      throw new Error('Too many asset redirects');
    }
    slot.pending = Promise.resolve().then(() => load(fetchJson)).then(payload => {
      slot.payload = payload; slot.time = clock(); slot.retry = 0; slot.failed = false; slot.error = undefined;
      return { payload, time: slot.time, stale: false };
    }).catch(error => {
      slot.failed = true; slot.error = error; slot.retry = clock() + (error.wait ?? 30_000);
      return old();
    }).finally(() => { slot.pending = undefined; });
    return slot.pending;
  };
}

const ints = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const versionCode = version => {
  const [major, minor, patch] = version.split('.').map(Number);
  return major * 1_000_000 + minor * 1_000 + patch;
};

export function createSources({ fetcher, config }) {
  const get = cachedSources(fetcher);
  let upstreamHoldUntil = 0, upstreamHoldStatus = 0;
  let entryStarts = [];
  // Aggregate limits prevent many distinct entry IDs from bypassing a provider cooldown.
  const fpl = (key, ttl, path, convert, stale) => get(key, ttl, async read => {
    const now = Date.now();
    if (now < upstreamHoldUntil) throw Object.assign(new Error('FPL cooldown'), { wait: upstreamHoldUntil - now, upstreamStatus: upstreamHoldStatus });
    const entry = key.startsWith('entry:');
    if (entry) {
      entryStarts = entryStarts.filter(at => now - at < 60_000);
      if (entryStarts.length >= 24) throw new Error('Entry request budget reached');
      entryStarts.push(now);
    }
    try { return convert(await read(`${FPL}${path}`, { allow404: entry })); }
    catch (e) {
      if (e.global && Date.now() + e.wait > upstreamHoldUntil) {
        upstreamHoldUntil = Date.now() + e.wait; upstreamHoldStatus = e.upstreamStatus;
      }
      throw e;
    }
  }, stale);
  const notes = async season => {
    if (!config.PRESS_NOTES_FILE) return [];
    try {
      const text = await readFile(config.PRESS_NOTES_FILE, 'utf8');
      const input = JSON.parse(text);
      return Array.isArray(input) ? input.filter(p => p?.season === season && ints(p.playerCode, 1, 1e9)
        && Number.isFinite(Date.parse(p.publishedAt)) && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(p.sourceUrl)
        && typeof p.en === 'string' && typeof p.ar === 'string').slice(0, 300)
        .map(p => ({ playerCode: p.playerCode, publishedAt: p.publishedAt, sourceUrl: p.sourceUrl.slice(0, 900), ar: p.ar.slice(0, 700), en: p.en.slice(0, 700), availabilityCeiling: ints(p.availabilityCeiling, 0, 100) ? p.availabilityCeiling : undefined })) : [];
    } catch { return []; }
  };
  async function mirroredSnapshot() {
    const { payload } = await get('fpl-public-cache', 120_000, async read => {
      const release = await read(`https://api.github.com/repos/${REPO}/releases/tags/${CACHE_TAG}`, { github: true });
      if (!release?.prerelease || release.draft || release.tag_name !== CACHE_TAG) throw new Error('Public snapshot not published');
      // Validate on every read as the release or the server-side copy can age out.
      decodeSnapshot(release.body);
      return release.body;
    }, 6 * 3600_000);
    const data = decodeSnapshot(payload);
    return { ...data, press: await notes(data.events[0]?.deadline_time?.slice(0, 4)) };
  }
  async function officialSnapshot() {
      const [base, fixtures] = await Promise.all([
        fpl('bootstrap', 120_000, 'bootstrap-static/', payload => {
          if (![payload?.events, payload?.teams, payload?.elements].every(items => Array.isArray(items) && items.length)
            || payload.events.length > 38 || payload.teams.length > 32 || payload.elements.length > 2400) throw new Error('Invalid bootstrap');
          const { events, teams, elements } = payload;
          const select = (rows, fields) => rows.map(row => Object.fromEntries(fields.map(f => [f, row[f]])));
          return {
            events: select(events, ['id','deadline_time','is_current','is_next','finished']),
            teams: select(teams, ['id','name','short_name']),
            elements: select(elements, ['id','code','web_name','team','element_type','now_cost','total_points','form','selected_by_percent','expected_goals','expected_assists','minutes','starts','status','chance_of_playing_next_round','news','news_added','transfers_in_event','transfers_out_event']),
          };
        }),
        fpl('fixtures', 60_000, 'fixtures/', payload => {
          if (!Array.isArray(payload) || payload.length > 500) throw new Error('Invalid fixtures');
          return payload.map(({ id, event, team_h, team_a, kickoff_time, team_h_score, team_a_score, started, finished, finished_provisional, team_h_difficulty, team_a_difficulty }) =>
            ({ id, event, team_h, team_a, kickoff_time, team_h_score, team_a_score, started, finished, finished_provisional, team_h_difficulty, team_a_difficulty }));
        }),
      ]);
      const season = base.payload.events[0]?.deadline_time?.slice(0, 4);
      return { ...base.payload, fixtures: fixtures.payload, press: await notes(season), updated: Math.min(base.time, fixtures.time), stale: base.stale || fixtures.stale, source: 'official' };
  }
  return {
    async snapshot() {
      if (config.FPL_DEMO_ONLY === '1') throw new Error('Public feed disabled');
      if (config.FPL_SOURCE === 'github') return mirroredSnapshot();
      let official, failure;
      try { official = await officialSnapshot(); } catch (error) { failure = error; }
      if (config.FPL_SOURCE === 'official' || (official && !official.stale)) {
        if (!official) throw failure;
        return official;
      }
      try {
        const mirror = await mirroredSnapshot();
        return official && official.updated >= mirror.updated ? official : mirror;
      } catch {
        if (official) return official;
        throw failure;
      }
    },
    async entry(id, round) {
      if (config.FPL_DEMO_ONLY === '1') throw new Error('Public feed disabled');
      if (!ints(id, 1, 99999999) || !ints(round, 1, 38)) throw new TypeError('Invalid entry or round');
      const { payload } = await fpl(`entry:${id}:${round}`, picks => picks === null ? 45_000 : 600_000, `entry/${id}/event/${round}/picks/`, raw => {
        if (!raw) return null;
        if (!Array.isArray(raw.picks) || raw.picks.length > 15) throw new Error('Invalid picks');
        return { picks: raw.picks.map(p => ({ element: p.element, position: p.position, captain: !!p.is_captain, vice: !!p.is_vice_captain })),
          bank: Number.isInteger(raw.entry_history?.bank) ? raw.entry_history.bank : null };
      }, 3600_000);
      return payload;
    },
    async update() {
      // Version and SHA-256 are published by CI to the same known release as the APK.
      const { payload, stale } = await get('release', 600_000, async read => {
        const release = await read(`https://api.github.com/repos/${REPO}/releases/latest`, { github: true, allow404: true });
        if (!release || release.draft || release.prerelease) return null;
        const tag = release.tag_name;
        if (typeof tag !== 'string' || !/^v(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.test(tag)) return null;
        const version = tag.slice(1);
        const assets = Array.isArray(release.assets) ? release.assets : [];
        const base = `https://github.com/${REPO}/releases/download/${tag}/`;
        const manifest = assets.find(a => a.name === 'zolfpl-update.json' && a.browser_download_url === `${base}zolfpl-update.json` && ints(a.size, 2, 8192));
        const name = `ZolFPL-${version}.apk`;
        const apk = assets.find(a => a.name === name && a.browser_download_url === `${base}${name}` && ints(a.size, 1, 150_000_000));
        if (!apk || !manifest) return null;
        const digest = await read(manifest.browser_download_url, { redirects: 'follow' });
        if (digest?.versionName !== version || digest.versionCode !== versionCode(version) || !ints(digest.versionCode, 1, 2_100_000_000)
          || digest.applicationId !== PACKAGE || digest.apk !== name || digest.size !== apk.size
          || !/^[a-f0-9]{64}$/.test(digest.sha256) || !/^[a-f0-9]{64}$/.test(digest.signerSha256) || (apk.digest && apk.digest !== `sha256:${digest.sha256}`)) throw new Error('Invalid release manifest');
        return { version, code: digest.versionCode, size: apk.size, apk: apk.browser_download_url, sha256: digest.sha256,
          changelog: String(release.body ?? '').slice(0, 6500), page: `https://github.com/${REPO}/releases/tag/${tag}` };
      }, 3600_000);
      if (stale) throw new Error('Could not verify latest release');
      return payload;
    },
  };
}
