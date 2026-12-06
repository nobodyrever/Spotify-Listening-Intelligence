// Pure duplicate-detection logic (unit-tested without a browser).
//
// A play's id is `${trackId}|${unix seconds}`. Two records are the same event if
//   (a) they have the same id, or
//   (b) they come from DIFFERENT sources (import vs live) for the same track
//       with timestamps within NEAR_MS of each other. Spotify's export and the
//       Recently Played API both come from the same stream log, so a live record
//       that overlaps an imported period would otherwise be counted twice.
export const NEAR_MS = 5000;

export const makePlayId = (trackId, ts) => `${trackId}|${Math.floor(ts / 1000)}`;

/**
 * @param incoming  play records to add
 * @param existingByTrack Map<trackId, Array<{id, ts, source, msPlayed}>>
 * @returns {fresh, dups, upgrades} upgrades = existing records that lack listening
 *          time but whose duplicate carries a reported one.
 */
export function partitionNew(incoming, existingByTrack = new Map()) {
  const fresh = [], dups = [], upgrades = [];
  const state = new Map(); // trackId -> {ids:Set, list:[]}
  const get = (trackId) => {
    let s = state.get(trackId);
    if (!s) {
      const list = (existingByTrack.get(trackId) || []).map((e) => ({ ...e }));
      s = { ids: new Set(list.map((e) => e.id)), list };
      state.set(trackId, s);
    }
    return s;
  };
  for (const p of incoming) {
    const s = get(p.trackId);
    let match = null;
    if (s.ids.has(p.id)) match = s.list.find((e) => e.id === p.id);
    else match = s.list.find((e) => e.source !== p.source && Math.abs(e.ts - p.ts) <= NEAR_MS) || null;
    if (match) {
      dups.push(p);
      if (match.msPlayed == null && typeof p.msPlayed === 'number') {
        upgrades.push({ id: match.id, msPlayed: p.msPlayed, msKind: p.msKind });
        match.msPlayed = p.msPlayed;
      }
    } else {
      fresh.push(p);
      s.ids.add(p.id);
      s.list.push({ id: p.id, ts: p.ts, source: p.source, msPlayed: p.msPlayed ?? null });
    }
  }
  return { fresh, dups, upgrades };
}
