import { ctx } from '../state.js';
import { esc, normKey, fmtNum, fmtDate } from '../../lib/util.js';
import { thumb, timeHtml, artistsText, $ } from '../../shared/ui.js';
import { rankingToCsv, downloadText } from '../../lib/export.js';

export const autoRefresh = false;
const st = { kind: 'tracks', q: '', shown: 100 };

function albumArtMap() {
  const m = new Map();
  for (const t of ctx.tracks.values()) {
    if (t.artworkUrl && t.albumName) m.set(`${normKey(t.albumName)}|${normKey(t.artists?.[0]?.name)}`, t.artworkUrl);
  }
  return m;
}
function currentRows() {
  const s = ctx.summary;
  const all = st.kind === 'tracks' ? s.rankedTracks : st.kind === 'artists' ? s.rankedArtists : s.rankedAlbums;
  const q = normKey(st.q);
  const ranked = all.map((r, i) => ({ r, rank: i + 1 }));
  return q ? ranked.filter(({ r }) => normKey(r.name).includes(q) || normKey(artistsText(r.artists || r.artist)).includes(q)) : ranked;
}

export function render(root) {
  const rows = currentRows();
  const art = st.kind === 'albums' ? albumArtMap() : null;
  const body = rows.slice(0, st.shown).map(({ r, rank }) => {
    let img = '', name = '', sub = '';
    if (st.kind === 'tracks') {
      img = thumb(ctx.tracks.get(r.trackId)?.artworkUrl);
      name = `<a href="#" data-track="${esc(r.trackId)}">${esc(r.name)}</a>`; sub = `${esc(artistsText(r.artists))}${r.albumName ? ` · ${esc(r.albumName)}` : ''}`;
    } else if (st.kind === 'artists') {
      img = `<div class="thumb ph">${esc((r.name || '?')[0].toUpperCase())}</div>`; name = `<a href="#" data-artist="${esc(r.name)}">${esc(r.name)}</a>`; sub = `${fmtNum(r.tracks.size)} songs`;
    } else {
      img = thumb(art.get(r.key)); name = esc(r.name); sub = esc(r.artist);
    }
    return `<tr><td style="width:44px;color:var(--muted);font-weight:700">${rank}</td><td style="width:56px">${img}</td>
      <td><div style="font-weight:600">${name}</div><div class="sub">${sub}</div></td>
      <td style="text-align:right">${fmtNum(r.plays)}</td><td style="text-align:right">${timeHtml(r.c, r.e)}</td>
      <td class="muted">${esc(fmtDate(r.firstTs))}</td><td class="muted">${esc(fmtDate(r.lastTs))}</td></tr>`;
  }).join('');
  root.innerHTML = `<h1>Full ranking</h1>
    <div class="toolbar"><div class="tabs">${['tracks', 'artists', 'albums'].map((k) => `<button data-kind="${k}" class="${st.kind === k ? 'on' : ''}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
      <input type="search" id="rq" placeholder="Search…" value="${esc(st.q)}"><span class="muted">${fmtNum(rows.length)} results</span>
      <button class="btn ghost" id="csv">Export CSV</button></div>
    <div class="card" style="padding:6px"><table><thead><tr><th>#</th><th></th><th>Name</th><th style="text-align:right">Plays</th><th style="text-align:right">Listening time</th><th>First</th><th>Last</th></tr></thead><tbody>${body}</tbody></table>
    ${rows.length > st.shown ? `<p style="text-align:center"><button class="btn ghost" id="more">Show 100 more</button></p>` : ''}</div>`;
  root.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { st.kind = b.dataset.kind; st.shown = 100; render(root); }));
  const input = $('#rq', root);
  input.addEventListener('input', () => { st.q = input.value; st.shown = 100; const pos = input.selectionStart; render(root); const n = $('#rq', root); n.focus(); n.setSelectionRange(pos, pos); });
  $('#more', root)?.addEventListener('click', () => { st.shown += 100; render(root); });
  $('#csv', root).addEventListener('click', () => downloadText(`ranking-${st.kind}.csv`, rankingToCsv(currentRows().map((x) => x.r)), 'text/csv'));
}
