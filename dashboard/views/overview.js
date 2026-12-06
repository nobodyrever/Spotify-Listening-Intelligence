import { ctx } from '../state.js';
import { esc, fmtDuration, fmtNum, fmtDate } from '../../lib/util.js';
import { trackRow, timeHtml } from '../../shared/ui.js';
import { rollingMonths, dataQuality } from '../../lib/stats.js';
import { barChart } from '../../lib/charts.js';

export const autoRefresh = true;

export function emptyState() {
  return `<div class="empty-state"><h1>No listening data yet</h1>
    <p class="muted">Nothing here is sample data – this dashboard only shows plays that were really recorded.</p>
    <div class="card"><h2>Two ways to fill it</h2>
      <ol><li><b>Live tracking:</b> just play music at <a href="https://open.spotify.com" target="_blank" rel="noopener">open.spotify.com</a> in this Chrome. Each song you listen to for 30 s+ is recorded automatically (reload an already-open Spotify tab once).</li>
      <li><b>Your past:</b> request “Extended streaming history” at <a href="https://www.spotify.com/account/privacy/" target="_blank" rel="noopener">spotify.com/account/privacy</a>, then import the JSON files under <a href="#data">Import &amp; Backup</a>.</li></ol>
      <p class="note">Nothing can read your earlier listening from Spotify directly – the data-export import is the only way to get it.</p></div></div>`;
}

const card = (k, v, s = '') => `<div class="card stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

export function render(root) {
  const { summary: s, plays, tracks } = ctx;
  if (!plays.length) { root.innerHTML = emptyState(); return; }
  const top = s.rankedTracks.slice(0, 5);
  const q = dataQuality(plays);
  const months = rollingMonths(plays, tracks, 24);
  root.innerHTML = `
  <section class="hero"><h1>All-time top 5 songs</h1>
    <p class="muted">Ranked by plays you actually recorded (live + imported). Ties break by listening time.</p>
    <div class="rank-head"><div>#</div><div></div><div>Song · Artist</div><div>Plays</div><div>Listening time</div></div>
    ${top.map((r, i) => trackRow(r, i + 1, tracks, { detailed: true })).join('')}
    <p style="text-align:right;margin:8px 10px"><a href="#rankings">See the full ranking of ${fmtNum(s.uniqueTracks)} songs →</a></p>
  </section>
  <div class="grid">
    ${card('Total detected plays', fmtNum(s.totalPlays), `${esc(fmtDate(s.firstTs))} → ${esc(fmtDate(s.lastTs))}`)}
    ${card('Listening time', timeHtml(s.confirmedMs, s.estimatedMs), `${(s.confirmedMs / 3600000).toFixed(1)} h confirmed${s.estimatedMs ? ` + ~${(s.estimatedMs / 3600000).toFixed(1)} h est.` : ''}`)}
    ${card('Unique songs', fmtNum(s.uniqueTracks), `${fmtNum(s.uniqueAlbums)} albums`)}
    ${card('Unique artists', fmtNum(s.uniqueArtists))}
    ${card('Most-played artist', s.topArtist ? `<a href="#" data-artist="${esc(s.topArtist.name)}">${esc(s.topArtist.name)}</a>` : '—', s.topArtist ? `${fmtNum(s.topArtist.plays)} plays` : '')}
    ${card('Most-played album', s.topAlbum ? esc(s.topAlbum.name) : '—', s.topAlbum ? `${esc(s.topAlbum.artist)} · ${fmtNum(s.topAlbum.plays)} plays` : '')}
    ${card('Longest-listened song', s.longestListened ? `<a href="#" data-track="${esc(s.longestListened.trackId)}">${esc(s.longestListened.name)}</a>` : '—', s.longestListened ? esc(fmtDuration(s.longestListened.c + s.longestListened.e)) + (s.longestListened.e ? ' (incl. est.)' : '') : '')}
    ${card('Most active day', s.mostActiveDay ? esc(s.mostActiveDay.date) : '—', s.mostActiveDay ? `${fmtNum(s.mostActiveDay.plays)} plays · ${esc(fmtDuration(s.mostActiveDay.ms))}` : '')}
  </div>
  <section class="card"><h2>Plays per month</h2>${barChart(months.map((m) => ({ label: new Date(m.ts).toLocaleDateString(undefined, { month: 'short', year: '2-digit' }), value: m.plays })), { labelEvery: 3 })}</section>
  <section class="card section"><h2>How reliable are these numbers?</h2>
    <p class="note"><b>${fmtNum(q.import)}</b> records imported from Spotify’s own data export and <b>${fmtNum(q.web)}</b> plays recorded live in this browser’s web player. Listening time: <b>${fmtNum(q.reported)}</b> reported by Spotify’s export and <b>${fmtNum(q.observed)}</b> measured live (second-accurate). Play <i>counts</i> are never estimated.</p></section>`;
}
