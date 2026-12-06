// Statistics engine: pure functions over arrays of play records.
// Time accounting: each play contributes either CONFIRMED time (msPlayed reported by
// Spotify's export, or observed live) or ESTIMATED time (track length) when no
// measurement exists. The two are always kept apart: {c, e}.
import { normKey, dayKey } from './util.js';

export function playTime(p, tracks) {
  if (typeof p.msPlayed === 'number') return { c: p.msPlayed, e: 0 };
  const d = p.trackDurationMs ?? tracks?.get?.(p.trackId)?.durationMs ?? 0;
  return { c: 0, e: d };
}

const rankSort = (a, b) => b.plays - a.plays || (b.c + b.e) - (a.c + a.e) || b.lastTs - a.lastTs;

function agg(plays, tracks, keyOf, init) {
  const m = new Map();
  for (const p of plays) {
    const t = playTime(p, tracks);
    for (const key of keyOf(p)) {
      if (key == null) continue;
      let a = m.get(key.k);
      if (!a) { a = { key: key.k, ...init(p, key), plays: 0, c: 0, e: 0, firstTs: p.ts, lastTs: p.ts, tracks: new Set() }; m.set(key.k, a); }
      a.plays++; a.c += t.c; a.e += t.e; a.tracks.add(p.trackId);
      if (p.ts < a.firstTs) a.firstTs = p.ts;
      if (p.ts >= a.lastTs) { a.lastTs = p.ts; a.name = key.name ?? a.name; if (a.kind === 'track') { a.artists = p.artists; a.albumName = p.albumName; } }
    }
  }
  return m;
}
export const aggTracks = (plays, tracks) =>
  agg(plays, tracks, (p) => [{ k: p.trackId, name: p.trackName }], (p, k) => ({ kind: 'track', trackId: p.trackId, name: k.name, artists: p.artists, albumName: p.albumName }));
export const aggArtists = (plays, tracks) =>
  agg(plays, tracks, (p) => (p.artists || []).map((n) => ({ k: normKey(n), name: n })), (p, k) => ({ kind: 'artist', name: k.name }));
export const aggAlbums = (plays, tracks) =>
  agg(plays, tracks, (p) => (p.albumName ? [{ k: `${normKey(p.albumName)}|${normKey(p.artists?.[0])}`, name: p.albumName }] : []),
    (p, k) => ({ kind: 'album', name: k.name, artist: p.artists?.[0] || '' }));
export const ranked = (m) => [...m.values()].sort(rankSort);

export function summarize(plays, tracks) {
  const tA = aggTracks(plays, tracks), arA = aggArtists(plays, tracks), alA = aggAlbums(plays, tracks);
  let c = 0, e = 0;
  const days = new Map();
  for (const p of plays) {
    const t = playTime(p, tracks); c += t.c; e += t.e;
    const k = dayKey(p.ts);
    const d = days.get(k) || { date: k, plays: 0, ms: 0 };
    d.plays++; d.ms += t.c + t.e; days.set(k, d);
  }
  const rt = ranked(tA);
  const longest = [...tA.values()].sort((a, b) => (b.c + b.e) - (a.c + a.e))[0] || null;
  const mostActiveDay = [...days.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms)[0] || null;
  return {
    totalPlays: plays.length, confirmedMs: c, estimatedMs: e,
    uniqueTracks: tA.size, uniqueArtists: arA.size, uniqueAlbums: alA.size,
    topArtist: ranked(arA)[0] || null, topAlbum: ranked(alA)[0] || null,
    longestListened: longest, mostActiveDay,
    firstTs: plays.length ? plays[0].ts : null, lastTs: plays.length ? plays[plays.length - 1].ts : null,
    rankedTracks: rt, rankedArtists: ranked(arA), rankedAlbums: ranked(alA)
  };
}

// ---- periods (local time, weeks start Monday) ----
export const startOfDay = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const startOfWeek = (ts) => { const d = new Date(startOfDay(ts)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
export const startOfMonth = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
export const startOfYear = (ts) => new Date(new Date(ts).getFullYear(), 0, 1).getTime();
export const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
export const addMonths = (ts, n) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth() + n, 1).getTime(); };

export const filterRange = (plays, start, end) => plays.filter((p) => p.ts >= start && p.ts < end);

export function periodSummary(plays, tracks, start, end, topN = 5) {
  const sub = filterRange(plays, start, end);
  let c = 0, e = 0;
  for (const p of sub) { const t = playTime(p, tracks); c += t.c; e += t.e; }
  const tA = aggTracks(sub, tracks), arA = aggArtists(sub, tracks);
  return {
    plays: sub.length, confirmedMs: c, estimatedMs: e, uniqueTracks: tA.size,
    topTracks: ranked(tA).slice(0, topN), topArtists: ranked(arA).slice(0, topN)
  };
}

// ---- chart series ----
export function dailySeries(plays, tracks, startTs, days) {
  const out = [];
  const idx = new Map();
  for (let i = 0; i < days; i++) {
    const ts = addDays(startTs, i);
    const row = { key: dayKey(ts), ts, plays: 0, ms: 0 };
    out.push(row); idx.set(row.key, row);
  }
  for (const p of plays) {
    const r = idx.get(dayKey(p.ts));
    if (r) { const t = playTime(p, tracks); r.plays++; r.ms += t.c + t.e; }
  }
  return out;
}
export function monthlySeries(plays, tracks, year) {
  const out = Array.from({ length: 12 }, (_, m) => ({ month: m, plays: 0, ms: 0 }));
  for (const p of plays) {
    const d = new Date(p.ts);
    if (d.getFullYear() !== year) continue;
    const t = playTime(p, tracks); const r = out[d.getMonth()];
    r.plays++; r.ms += t.c + t.e;
  }
  return out;
}
export function rollingMonths(plays, tracks, n, endTs = Date.now()) {
  const first = addMonths(startOfMonth(endTs), -(n - 1));
  const out = Array.from({ length: n }, (_, i) => ({ ts: addMonths(first, i), plays: 0, ms: 0 }));
  for (const p of plays) {
    if (p.ts < first) continue;
    const d = new Date(p.ts);
    const i = (d.getFullYear() - new Date(first).getFullYear()) * 12 + d.getMonth() - new Date(first).getMonth();
    if (i >= 0 && i < n) { const t = playTime(p, tracks); out[i].plays++; out[i].ms += t.c + t.e; }
  }
  return out;
}
export function hourHistogram(plays) {
  const out = Array(24).fill(0);
  for (const p of plays) out[new Date(p.ts).getHours()]++;
  return out;
}
export function weekdayHistogram(plays) {
  const out = Array(7).fill(0);
  for (const p of plays) out[(new Date(p.ts).getDay() + 6) % 7]++;
  return out;
}
export const yearsWithData = (plays) => [...new Set(plays.map((p) => new Date(p.ts).getFullYear()))].sort((a, b) => b - a);

// ---- search / detail ----
export function searchHistory(plays, tracks, { q = '', from = null, to = null, album = '' } = {}) {
  const nq = normKey(q), na = normKey(album);
  return plays.filter((p) => {
    if (from != null && p.ts < from) return false;
    if (to != null && p.ts >= to) return false;
    if (na && !normKey(p.albumName).includes(na)) return false;
    if (nq && !(normKey(p.trackName).includes(nq) || (p.artists || []).some((a) => normKey(a).includes(nq)))) return false;
    return true;
  });
}
export const playsOfTrack = (plays, trackId) => plays.filter((p) => p.trackId === trackId);
export const playsOfArtist = (plays, artistName) => { const k = normKey(artistName); return plays.filter((p) => (p.artists || []).some((a) => normKey(a) === k)); };

export function dataQuality(plays) {
  const q = { total: plays.length, live: 0, web: 0, import: 0, reported: 0, observed: 0, unknown: 0 };
  for (const p of plays) {
    q[p.source === 'import' ? 'import' : p.source === 'web' ? 'web' : 'live']++;
    q[p.msKind || (typeof p.msPlayed === 'number' ? 'reported' : 'unknown')]++;
  }
  return q;
}
