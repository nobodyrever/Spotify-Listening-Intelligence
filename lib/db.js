// IndexedDB layer. Stores:
//   plays  – one row per listening event (keyPath id = `${trackId}|${unix seconds}`)
//   tracks – Spotify metadata per track id (artwork, release date, duration, ...)
//   meta   – small key/value records (import log, etc.)
import { partitionNew } from './dedupe.js';
import { DB_FORMAT, DB_FORMAT_VERSION } from './config.js';

let DB_NAME = 'sli-db';
const DB_VERSION = 1;
let dbPromise = null;

export function _useDatabaseName(name) { // test hook
  closeDB();
  DB_NAME = name;
}
export function closeDB() {
  if (dbPromise) dbPromise.then((db) => db.close()).catch(() => {});
  dbPromise = null;
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('plays')) {
        const s = db.createObjectStore('plays', { keyPath: 'id' });
        s.createIndex('ts', 'ts');
        s.createIndex('trackId', 'trackId');
        s.createIndex('source', 'source');
      }
      if (!db.objectStoreNames.contains('tracks')) db.createObjectStore('tracks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
    req.onblocked = () => { dbPromise = null; reject(new Error('Database upgrade blocked by another open tab.')); };
  });
  return dbPromise;
}

const wrap = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = (tx) => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error || new Error('Transaction aborted'));
});

/** Prefer enriched metadata; never overwrite good data with nulls. */
export function mergeTrack(existing, incoming) {
  if (!existing) return incoming;
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  if (incoming.enriched && !existing.enriched) return { ...existing, ...clean(incoming) };
  if (existing.enriched && !incoming.enriched) return { ...clean(incoming), ...existing };
  return { ...existing, ...clean(incoming) };
}

export async function putTracks(tracks) {
  if (!tracks.length) return 0;
  const db = await openDB();
  const tx = db.transaction('tracks', 'readwrite');
  const store = tx.objectStore('tracks');
  const done = txDone(tx);
  for (const t of tracks) {
    store.get(t.id).onsuccess = (e) => store.put(mergeTrack(e.target.result, t));
  }
  await done;
  return tracks.length;
}

/** Adds plays with duplicate protection. Returns {added, duplicates, upgraded}. */
export async function addPlays(plays) {
  if (!plays.length) return { added: 0, duplicates: 0, upgraded: 0 };
  const db = await openDB();
  const existing = new Map();
  const rtx = db.transaction('plays', 'readonly');
  const rdone = txDone(rtx);
  const idx = rtx.objectStore('plays').index('trackId');
  const trackIds = [...new Set(plays.map((p) => p.trackId))];
  await Promise.all(trackIds.map(async (id) => {
    const rows = await wrap(idx.getAll(IDBKeyRange.only(id)));
    if (rows.length) existing.set(id, rows.map((r) => ({ id: r.id, ts: r.ts, source: r.source, msPlayed: r.msPlayed ?? null })));
  }));
  await rdone;

  const { fresh, dups, upgrades } = partitionNew(plays, existing);
  if (fresh.length || upgrades.length) {
    const wtx = db.transaction('plays', 'readwrite');
    const wdone = txDone(wtx);
    const store = wtx.objectStore('plays');
    for (const p of fresh) store.put(p);
    for (const u of upgrades) {
      store.get(u.id).onsuccess = (e) => {
        const r = e.target.result;
        if (r && r.msPlayed == null) { r.msPlayed = u.msPlayed; r.msKind = u.msKind; store.put(r); }
      };
    }
    await wdone;
  }
  return { added: fresh.length, duplicates: dups.length, upgraded: upgrades.length };
}

export async function getAllPlays() {
  const db = await openDB();
  const plays = await wrap(db.transaction('plays').objectStore('plays').getAll());
  return plays.sort((a, b) => a.ts - b.ts);
}
export async function getAllTracks() {
  const db = await openDB();
  const rows = await wrap(db.transaction('tracks').objectStore('tracks').getAll());
  return new Map(rows.map((t) => [t.id, t]));
}
export async function countPlays() {
  const db = await openDB();
  return wrap(db.transaction('plays').objectStore('plays').count());
}
export async function getMeta(key, fallback = null) {
  const db = await openDB();
  const row = await wrap(db.transaction('meta').objectStore('meta').get(key));
  return row ? row.value : fallback;
}
export async function setMeta(key, value) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readwrite');
  const done = txDone(tx);
  tx.objectStore('meta').put({ key, value });
  await done;
}

export async function clearAll() {
  const db = await openDB();
  const tx = db.transaction(['plays', 'tracks', 'meta'], 'readwrite');
  const done = txDone(tx);
  for (const n of ['plays', 'tracks', 'meta']) tx.objectStore(n).clear();
  await done;
}

export async function exportAll() {
  const db = await openDB();
  const tx = db.transaction(['plays', 'tracks', 'meta']);
  const [plays, tracks, meta] = await Promise.all(['plays', 'tracks', 'meta'].map((n) => wrap(tx.objectStore(n).getAll())));
  return {
    format: DB_FORMAT, version: DB_FORMAT_VERSION, exportedAt: new Date().toISOString(),
    plays: plays.sort((a, b) => a.ts - b.ts), tracks, meta
  };
}

export function validateBackup(data) {
  if (!data || data.format !== DB_FORMAT) throw new Error('Not a Spotify Listening Intelligence backup file.');
  if (data.version > DB_FORMAT_VERSION) throw new Error('Backup was made by a newer version of this extension.');
  if (!Array.isArray(data.plays) || !Array.isArray(data.tracks)) throw new Error('Backup file is missing plays or tracks.');
}

/** mode 'replace' wipes the database first; 'merge' adds with duplicate detection. */
export async function restoreAll(data, mode = 'merge') {
  validateBackup(data);
  const plays = data.plays.filter((p) => p && p.id && p.trackId && Number.isFinite(p.ts));
  const tracks = (data.tracks || []).filter((t) => t && t.id);
  const skipped = data.plays.length - plays.length;
  if (mode === 'replace') {
    await clearAll();
    const db = await openDB();
    const tx = db.transaction(['plays', 'tracks', 'meta'], 'readwrite');
    const done = txDone(tx);
    for (const p of plays) tx.objectStore('plays').put(p);
    for (const t of tracks) tx.objectStore('tracks').put(t);
    for (const m of data.meta || []) if (m && m.key) tx.objectStore('meta').put(m);
    await done;
    return { added: plays.length, duplicates: 0, upgraded: 0, skipped };
  }
  await putTracks(tracks);
  const r = { added: 0, duplicates: 0, upgraded: 0, skipped };
  for (let i = 0; i < plays.length; i += 5000) {
    const part = await addPlays(plays.slice(i, i + 5000));
    r.added += part.added; r.duplicates += part.duplicates; r.upgraded += part.upgraded;
  }
  return r;
}
