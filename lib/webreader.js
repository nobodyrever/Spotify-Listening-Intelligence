// Pure, dependency-free reader for the Spotify Web Player. It is inlined into the
// content script by tools/build-content.mjs, so this file must not import anything.
const normKey = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const syntheticId = (artist, track) => `name:${normKey(artist)}|${normKey(track)}`;

export const parseClock = (s) => {
  const m = String(s || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return ((Number(m[1] || 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000;
};
const CLOCK = /^\d{1,2}:\d{2}(?::\d{2})?$/;

/** Looks at the page and returns everything it can find (fields may be null). */
export function scan(root, nav) {
  const bar = root.querySelector('[data-testid="now-playing-widget"]') || root.querySelector('[data-testid="now-playing-bar"]');
  const footer = root.querySelector('[data-testid="now-playing-bar"]') || root.querySelector('footer');
  const widget = bar || footer;
  const scope = footer || bar || root;
  const out = { bar: !!widget, name: null, artists: [], albumName: null, artworkUrl: null, hrefId: null, positionMs: null, durationMs: null, via: null, media: false };

  if (widget) {
    const link = widget.querySelector('[data-testid="context-item-link"]') || widget.querySelector('a[href*="/track/"]');
    const name = link?.textContent?.trim();
    if (name) {
      out.name = name; out.via = 'page';
      out.hrefId = ((link.getAttribute('href') || '').match(/\/track\/([A-Za-z0-9]+)/) || [])[1] || null;
      const els = widget.querySelectorAll('[data-testid="context-item-info-artist"], [data-testid="context-item-info-subtitles"] a[href*="/artist/"], a[href*="/artist/"]');
      out.artists = [...new Set([...els].map((a) => a.textContent.trim()).filter(Boolean))];
    }
    out.artworkUrl = widget.querySelector('img[data-testid="cover-art-image"], img')?.src || null;
  }
  // Fallback: the browser's media session (what Chrome shows in its media controls)
  let md = null;
  try { md = nav?.mediaSession?.metadata || null; } catch { /* not accessible */ }
  out.media = !!(md && md.title);
  if (md && md.title) {
    if (!out.name) { out.name = String(md.title); out.via = 'mediaSession'; }
    if (!out.artists.length && md.artist) out.artists = [String(md.artist)];
    if (md.album) out.albumName = String(md.album);
    if (!out.artworkUrl && md.artwork?.length) out.artworkUrl = md.artwork[md.artwork.length - 1].src || null;
  }
  // Time position / duration
  out.positionMs = parseClock(root.querySelector('[data-testid="playback-position"]')?.textContent);
  out.durationMs = parseClock(root.querySelector('[data-testid="playback-duration"]')?.textContent);
  if (out.positionMs == null) { // fallback: first two clock-looking texts in the player bar
    const clocks = [...scope.querySelectorAll('*')].filter((el) => el.children.length === 0 && CLOCK.test((el.textContent || '').trim())).map((el) => parseClock(el.textContent));
    if (clocks.length) { out.positionMs = clocks[0]; out.durationMs = out.durationMs ?? clocks[1] ?? null; }
  }
  return out;
}

export function readNowPlaying(root, nav = globalThis.navigator) {
  const s = scan(root, nav);
  if (!s.name || s.positionMs == null) return null;
  return {
    trackId: s.hrefId || syntheticId(s.artists.join(', '), s.name),
    name: s.name, artists: s.artists, albumName: s.albumName, positionMs: s.positionMs,
    durationMs: s.durationMs, artworkUrl: s.artworkUrl, via: s.via
  };
}

export function diagnose(root, nav = globalThis.navigator) {
  const s = scan(root, nav);
  return { bar: s.bar, media: s.media, name: !!s.name, pos: s.positionMs != null, dur: s.durationMs != null, via: s.via || '' };
}

/** Turns a stream of samples into finished listening events. */
export function createSessionTracker({ minMs = 30000, maxGapMs = 600000 } = {}) {
  let cur = null;
  const finish = () => {
    const s = cur; cur = null;
    if (!s) return [];
    const need = Math.min(minMs, (s.durationMs || Infinity) * 0.8);
    if (s.listenedMs < need) return [];
    return [{ trackId: s.trackId, name: s.name, artists: s.artists, albumName: s.albumName || null, artworkUrl: s.artworkUrl, durationMs: s.durationMs, msPlayed: Math.round(s.listenedMs), ts: s.lastAt }];
  };
  return {
    update(sample, now) {
      let out = [];
      if (cur && now - cur.lastAt > maxGapMs) out = out.concat(finish());
      if (!sample) return out.concat(finish());
      if (cur && (cur.trackId !== sample.trackId || (sample.positionMs + 5000 < cur.lastPos && sample.positionMs < 5000))) out = out.concat(finish());
      if (!cur) { cur = { ...sample, listenedMs: 0, lastAt: now, lastPos: sample.positionMs }; return out; }
      const delta = sample.positionMs - cur.lastPos;
      if (delta > 0 && delta <= now - cur.lastAt + 2500) cur.listenedMs += delta; // normal playback; seeks are ignored
      cur.lastAt = now; cur.lastPos = sample.positionMs;
      cur.durationMs = sample.durationMs || cur.durationMs;
      cur.artworkUrl = sample.artworkUrl || cur.artworkUrl;
      cur.albumName = sample.albumName || cur.albumName;
      return out;
    },
    flush(now) { if (cur) cur.lastAt = Math.min(now, cur.lastAt + 1000); return finish(); }
  };
}
