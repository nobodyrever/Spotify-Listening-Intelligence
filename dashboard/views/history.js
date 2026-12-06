import { ctx } from '../state.js';
import { esc, fmtDateTime, fmtDuration, fmtNum } from '../../lib/util.js';
import { $, artistsText } from '../../shared/ui.js';
import { searchHistory } from '../../lib/stats.js';
import { playsToCsv, downloadText } from '../../lib/export.js';

export const autoRefresh = false;
const st = { q: '', from: '', to: '', album: '', shown: 100 };

function filtered() {
  const from = st.from ? new Date(`${st.from}T00:00:00`).getTime() : null;
  const to = st.to ? new Date(`${st.to}T00:00:00`).getTime() + 86400000 : null;
  return searchHistory(ctx.plays, ctx.tracks, { q: st.q, from, to, album: st.album }).reverse();
}

export function render(root, keepFocus) {
  const rows = filtered();
  const albums = [...new Set(ctx.plays.map((p) => p.albumName).filter(Boolean))].sort().slice(0, 3000);
  const kind = (p) => (p.msKind === 'reported' || (!p.msKind && typeof p.msPlayed === 'number')) ? 'reported' : p.msKind || 'unknown';
  root.innerHTML = `<h1>Listening history</h1>
  <div class="toolbar"><input type="search" id="q" placeholder="Search songs or artists…" value="${esc(st.q)}">
    <label>From <input type="date" id="from" value="${st.from}"></label><label>To <input type="date" id="to" value="${st.to}"></label>
    <input type="text" id="album" list="albums" placeholder="Album filter" value="${esc(st.album)}"><datalist id="albums">${albums.map((a) => `<option value="${esc(a)}">`).join('')}</datalist>
    <span class="muted">${fmtNum(rows.length)} plays</span><button class="btn ghost" id="csv">Export these as CSV</button></div>
  <div class="card" style="padding:6px"><table><thead><tr><th>Played at</th><th>Song</th><th>Artist</th><th>Album</th><th style="text-align:right">Listened</th><th>Source</th></tr></thead><tbody>
  ${rows.slice(0, st.shown).map((p) => `<tr><td class="muted" style="white-space:nowrap">${esc(fmtDateTime(p.ts))}</td>
    <td><a href="#" data-track="${esc(p.trackId)}">${esc(p.trackName)}</a></td>
    <td>${(p.artists || []).map((a) => `<a href="#" data-artist="${esc(a)}">${esc(a)}</a>`).join(', ')}</td><td class="muted">${esc(p.albumName || '')}</td>
    <td style="text-align:right">${typeof p.msPlayed === 'number' ? esc(fmtDuration(p.msPlayed)) + (kind(p) === 'observed' ? ' <span class="badge">observed</span>' : '') : '<span class="badge est" title="No listening time was measured for this play">unknown</span>'}</td>
    <td><span class="badge ${p.source}">${p.source === 'import' ? 'imported' : p.source === 'web' ? 'browser' : 'older'}</span></td></tr>`).join('')}
  </tbody></table>${rows.length > st.shown ? '<p style="text-align:center"><button class="btn ghost" id="more">Show 100 more</button></p>' : ''}
  ${rows.length === 0 ? '<p class="muted" style="padding:14px">No plays match.</p>' : ''}</div>`;
  const bind = (id, key, ev = 'input') => $(`#${id}`, root).addEventListener(ev, (e) => { st[key] = e.target.value; st.shown = 100; render(root, id); });
  bind('q', 'q'); bind('from', 'from', 'change'); bind('to', 'to', 'change'); bind('album', 'album');
  if (keepFocus && ['q', 'album'].includes(keepFocus)) { const el = $(`#${keepFocus}`, root); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  $('#more', root)?.addEventListener('click', () => { st.shown += 100; render(root); });
  $('#csv', root).addEventListener('click', () => downloadText('listening-history-filtered.csv', playsToCsv([...rows].reverse(), ctx.tracks), 'text/csv'));
}
