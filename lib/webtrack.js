// Browser-side tracking for the Spotify Web Player (open.spotify.com).
// The page reader / session timer live in webreader.js (inlined into the content
// script); this module re-exports them and validates events in the background worker.
import { spotifyTrackUrl } from './util.js';
import { makePlayId } from './dedupe.js';
export * from './webreader.js';

/** Validates an event received from a content script and builds database records. */
export function buildWebRecords(ev) {
  if (!ev || typeof ev !== 'object') return null;
  const { trackId, name, artists, artworkUrl, durationMs, msPlayed, ts } = ev;
  const album = typeof ev.albumName === 'string' && ev.albumName && ev.albumName.length <= 300 ? ev.albumName : null;
  if (typeof trackId !== 'string' || !/^([A-Za-z0-9]{10,30}|name:.{1,300})$/.test(trackId)) return null;
  if (typeof name !== 'string' || !name || name.length > 300) return null;
  if (!Array.isArray(artists) || artists.length > 20 || artists.some((a) => typeof a !== 'string' || a.length > 200)) return null;
  if (!Number.isFinite(msPlayed) || msPlayed < 1000 || msPlayed > 6 * 3600e3) return null;
  if (!Number.isFinite(ts) || ts > Date.now() + 60000 || ts < Date.UTC(2006, 0, 1)) return null;
  const art = typeof artworkUrl === 'string' && /^https:\/\/[a-z0-9.-]+\.scdn\.co\//i.test(artworkUrl) ? artworkUrl : null;
  const dur = Number.isFinite(durationMs) && durationMs > 0 && durationMs < 6 * 3600e3 ? Math.round(durationMs) : null;
  return {
    play: { id: makePlayId(trackId, ts), trackId, trackName: name, artists, albumName: album, ts: Math.round(ts), msPlayed: Math.round(msPlayed), msKind: 'observed', trackDurationMs: dur, source: 'web' },
    track: { id: trackId, name, artists: artists.map((n) => ({ id: null, name: n })), albumName: album, artworkUrl: art, durationMs: dur, url: spotifyTrackUrl(trackId), enriched: false, source: 'web' }
  };
}
