import { ctx } from './state.js';
import { esc, fmtDate, fmtDateTime, fmtDuration } from '../lib/util.js';
import { aggTracks, ranked, playsOfTrack, playsOfArtist, rollingMonths, playTime } from '../lib/stats.js';
import { barChart } from '../lib/charts.js';
import { thumb, timeHtml, artistsText } from '../shared/ui.js';

const stat = (k, v) => `<div class="card stat"><div class="k">${k}</div><div class="v" style="font-size:17px">${v}</div></div>`;
const monthLabel = (ts) => new Date(ts).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

function sums(plays) {
  let c = 0, e = 0;
  for (const p of plays) { const t = playTime(p, ctx.tracks); c += t.c; e += t.e; }
  return { c, e };
}
function monthsChart(plays) {
  const series = rollingMonths(plays, ctx.tracks, 24);
  return barChart(series.map((m) => ({ label: monthLabel(m.ts), value: m.plays })), { height: 150, labelEvery: 4 });
}
function playList(plays) {
  const rows = [...plays].reverse().map((p) => `<tr><td>${esc(fmtDateTime(p.ts))}</td><td>${p.msPlayed != null ? esc(fmtDuration(p.msPlayed)) : '<span class="est">unknown</span>'}</td><td><span class="badge ${p.source}">${p.source === 'import' ? 'imported' : p.source === 'web' ? 'browser' : 'older'}</span></td></tr>`).join('');
  return `<div class="scroll"><table><thead><tr><th>Played</th><th>Listened</th><th>Source</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function openTrack(trackId) {
  const plays = playsOfTrack(ctx.plays, trackId);
  if (!plays.length) return;
  const last = plays[plays.length - 1];
  const t = ctx.tracks.get(trackId) || {};
  const { c, e } = sums(plays);
  show(`<div class="detail-head">${thumb(t.artworkUrl)}<div><h2>${esc(last.trackName)}</h2>
      <div class="muted"><a href="#" data-artist="${esc(last.artists?.[0] || '')}">${esc(artistsText(last.artists))}</a>${last.albumName ? ` · ${esc(last.albumName)}` : ''}</div>
      ${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">Open in Spotify</a>` : ''}</div></div>
    <div class="grid">${stat('Plays', plays.length.toLocaleString())}${stat('Listening time', timeHtml(c, e))}
      ${stat('First played', esc(fmtDate(plays[0].ts)))}${stat('Last played', esc(fmtDate(last.ts)))}
      ${stat('Track length', t.durationMs ? esc(fmtDuration(t.durationMs)) : '—')}${stat('Release date', esc(t.releaseDate || '—'))}
      ${t.popularity != null ? stat('Spotify popularity', t.popularity) : ''}</div>
    <h3>Plays per month (last 24 months)</h3>${monthsChart(plays)}
    <h3 style="margin-top:14px">Every time you played it</h3>${playList(plays)}`);
}

export function openArtist(name) {
  const plays = playsOfArtist(ctx.plays, name);
  if (!plays.length) return;
  const { c, e } = sums(plays);
  const top = ranked(aggTracks(plays, ctx.tracks)).slice(0, 10);
  show(`<h2>${esc(name)}</h2>
    <div class="grid">${stat('Plays', plays.length.toLocaleString())}${stat('Listening time', timeHtml(c, e))}
      ${stat('Unique songs', new Set(plays.map((p) => p.trackId)).size)}${stat('First played', esc(fmtDate(plays[0].ts)))}${stat('Last played', esc(fmtDate(plays[plays.length - 1].ts)))}</div>
    <h3>Plays per month (last 24 months)</h3>${monthsChart(plays)}
    <h3 style="margin-top:14px">Top songs</h3>
    <ul class="mini-list">${top.map((r) => `<li><span><a href="#" data-track="${esc(r.trackId)}">${esc(r.name)}</a></span><span>${r.plays} plays</span></li>`).join('')}</ul>`);
}

function show(html) {
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modal').hidden = false;
}
export function closeModal() { document.getElementById('modal').hidden = true; }
