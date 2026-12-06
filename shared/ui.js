import { esc, fmtDuration } from '../lib/util.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function thumb(url, cls = 'thumb') {
  return url
    ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<div class="${cls} ph" aria-hidden="true">♪</div>`;
}
/** Confirmed time first; estimated time is always labelled. */
export function timeHtml(c, e) {
  if (e > 0 && c > 0) return `${fmtDuration(c)}<small class="est" title="Plus about ${fmtDuration(e)} estimated from track length for plays where no listening time was measured">+ ~${fmtDuration(e)} est.</small>`;
  if (e > 0) return `<span class="est" title="Estimated from track length – no listening time was measured for these plays">~${fmtDuration(e)} est.</span>`;
  return fmtDuration(c);
}
export const artistsText = (a) => (Array.isArray(a) ? a.join(', ') : a || '');

/** One ranking row for a track aggregate (see lib/stats.js). */
export function trackRow(item, rank, tracks, { detailed = false } = {}) {
  const t = tracks.get(item.trackId) || {};
  const meta = detailed
    ? `<div class="sub2">First played ${esc(new Date(item.firstTs).toLocaleDateString())} · Last played ${esc(new Date(item.lastTs).toLocaleDateString())}${t.releaseDate ? ` · Released ${esc(t.releaseDate)}` : ''}${t.url ? ` · <a href="${esc(t.url)}" target="_blank" rel="noopener">Open in Spotify</a>` : ''}</div>`
    : '';
  return `<div class="rank-row">
    <div class="rk">${rank}</div>${thumb(t.artworkUrl)}
    <div class="meta"><a class="title" href="#" data-track="${esc(item.trackId)}">${esc(item.name)}</a>
      <div class="sub">${esc(artistsText(item.artists))}${item.albumName ? ` · ${esc(item.albumName)}` : ''}</div>${meta}</div>
    <div class="plays">${item.plays.toLocaleString()}<small>plays</small></div>
    <div class="time">${timeHtml(item.c, item.e)}</div></div>`;
}
