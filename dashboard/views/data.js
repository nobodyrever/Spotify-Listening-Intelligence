import { ctx, refresh } from '../state.js';
import { esc, fmtDateTime, fmtNum } from '../../lib/util.js';
import { $ } from '../../shared/ui.js';
import { importFiles } from '../../lib/importer.js';
import { exportAll, restoreAll, clearAll, getMeta } from '../../lib/db.js';
import { playsToCsv, downloadText } from '../../lib/export.js';
import { MIN_PLAY_MS } from '../../lib/config.js';

export const autoRefresh = false;
const stamp = () => new Date().toISOString().slice(0, 10);

export async function render(root) {
  const log = await getMeta('importLog', []);
  root.innerHTML = `<h1>Import &amp; Backup</h1>
  <section class="card section"><h2>Import Spotify history</h2>
    <p class="note">Request <b>Extended streaming history</b> at spotify.com/account/privacy (it can take up to 30 days to arrive). Select every <code>Streaming_History_Audio_*.json</code> (or <code>endsong_*.json</code>) file – the basic <code>StreamingHistory*.json</code> also works but has no track IDs. Re-importing is safe: duplicates are detected.</p>
    <div class="toolbar"><input type="file" id="files" accept=".json,application/json" multiple>
      <label>Count a stream only if played ≥ <input type="number" id="minms" value="${MIN_PLAY_MS / 1000}" min="0" max="600" style="width:70px"> s</label></div>
    <label style="display:flex;gap:8px"><input type="checkbox" id="beforeLive"> <span class="note" style="margin:0">Skip imported plays newer than my first browser-tracked play (extra protection against overlap)</span></label>
    <p><button class="btn" id="doImport">Import</button></p><div id="impOut" class="note"></div>
    ${log.length ? `<details><summary class="note">Import history (${log.length})</summary><ul class="mini-list">${log.slice().reverse().map((l) => `<li><span>${esc(fmtDateTime(l.at))} · ${l.files.length} file(s)</span><span>+${fmtNum(l.added)} / ${fmtNum(l.duplicates)} dup</span></li>`).join('')}</ul></details>` : ''}</section>
  <section class="card section"><h2>Export</h2><div class="toolbar">
    <button class="btn ghost" id="expCsv">Export all plays (CSV)</button><button class="btn ghost" id="expJson">Export all plays (JSON)</button></div>
    <p class="note">CSV columns include the source (import/live) and whether time was reported, observed or unknown.</p></section>
  <section class="card section"><h2>Backup &amp; restore</h2><div class="toolbar">
    <button class="btn" id="backup">Download full database backup</button>
    <input type="file" id="restoreFile" accept=".json,application/json"><select id="restoreMode"><option value="merge">Merge (skip duplicates)</option><option value="replace">Replace everything</option></select>
    <button class="btn ghost" id="restore">Restore</button></div><div id="bkOut" class="note"></div></section>
  <section class="card section"><h2>What this tracker can and cannot see</h2><ul class="note">
    <li><b>Browser tracking</b> records songs you listen to for 30 s+ in the Spotify Web Player (open.spotify.com) in this Chrome, with second-accurate listening time. It uses no Spotify API.</li>
    <li>Spotify’s phone/desktop apps are not visible live. Their history comes in through the <b>data export</b> import above.</li>
    <li>The player bar shows no album name, so browser-tracked plays have no album; imported plays do.</li>
    <li>Listening while no Spotify tab is open is missed – import a fresh export now and then to fill gaps. Duplicates are skipped automatically.</li></ul></section>
  <section class="card section"><h2>Danger zone</h2><button class="btn danger" id="wipe">Delete all local listening data</button></section>`;

  $('#doImport', root).addEventListener('click', async () => {
    const files = [...$('#files', root).files];
    if (!files.length) { $('#impOut', root).textContent = 'Choose one or more JSON files first.'; return; }
    $('#doImport', root).disabled = true;
    const out = $('#impOut', root);
    const r = await importFiles(files, { minMs: Math.max(0, Number($('#minms', root).value) || 0) * 1000, onlyBeforeFirstLive: $('#beforeLive', root).checked },
      (p) => { out.textContent = p.phase === 'reading' ? `Reading ${p.file} (${p.index}/${p.count})…` : `Writing ${p.file}: ${fmtNum(p.done)} / ${fmtNum(p.of)}`; });
    out.innerHTML = `Done. <b>${fmtNum(r.added)}</b> new plays added, <b>${fmtNum(r.duplicates)}</b> duplicates skipped (${fmtNum(r.upgraded)} existing plays gained a measured time). Skipped: ${fmtNum(r.belowThreshold)} short streams, ${fmtNum(r.podcasts)} podcast/audiobook rows, ${fmtNum(r.invalid)} unreadable rows${r.afterLiveSkipped ? `, ${fmtNum(r.afterLiveSkipped)} newer than first live play` : ''}. ${r.noUri ? `${fmtNum(r.noUri)} rows had no track ID and are matched by artist+title only.` : ''}${r.errors.length ? `<br><span style="color:#ff7b86">${r.errors.map(esc).join('<br>')}</span>` : ''}`;
    $('#doImport', root).disabled = false;
    await refresh();
  });

  $('#expCsv', root).addEventListener('click', () => downloadText(`spotify-plays-${stamp()}.csv`, playsToCsv(ctx.plays, ctx.tracks), 'text/csv'));
  $('#expJson', root).addEventListener('click', () => downloadText(`spotify-plays-${stamp()}.json`, JSON.stringify(ctx.plays.map((p) => ({ ...p, track: ctx.tracks.get(p.trackId) || null })), null, 1), 'application/json'));
  $('#backup', root).addEventListener('click', async () => downloadText(`sli-backup-${stamp()}.json`, JSON.stringify(await exportAll()), 'application/json'));
  $('#restore', root).addEventListener('click', async () => {
    const f = $('#restoreFile', root).files[0]; const out = $('#bkOut', root);
    if (!f) { out.textContent = 'Choose a backup file first.'; return; }
    const mode = $('#restoreMode', root).value;
    if (mode === 'replace' && !confirm('This erases ALL current local data and replaces it with the backup. Continue?')) return;
    try {
      const r = await restoreAll(JSON.parse(await f.text()), mode);
      out.textContent = `Restored: ${fmtNum(r.added)} plays added, ${fmtNum(r.duplicates)} duplicates skipped${r.skipped ? `, ${r.skipped} invalid rows ignored` : ''}.`;
      await refresh();
    } catch (e) { out.innerHTML = `<span style="color:#ff7b86">${esc(e.message)}</span>`; }
  });
  $('#wipe', root).addEventListener('click', async () => {
    if (!confirm('Permanently delete all locally stored listening data? Make a backup first if unsure.')) return;
    await clearAll(); await chrome.storage.local.remove('tracker'); await refresh(); render(root);
  });
}
